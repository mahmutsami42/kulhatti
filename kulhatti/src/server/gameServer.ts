// Socket.IO katmanı: oda yönetimi, doğrulama, hız sınırı, maç döngüsü ve anlık görüntü yayını.
import type { Server, Socket } from 'socket.io';
import { LIMITS, TICK_MS, type RoomSettings } from '../shared/config';
import type { ChatMsg, Cmd, MatchInit } from '../shared/types';
import { Match } from './match';
import { RoomManager, Room, normalizeCode, sanitizeChat, sanitizeName, randToken, type Member } from './rooms';

type Ack = (r: unknown) => void;
interface Entry { room: Room; match: Match; loadUntil: number; begun: boolean; resultsSent: boolean }

class RateLimiter {
  private b = new Map<string, { t: number; at: number }>();
  allow(key: string, perSec: number, burst: number): boolean {
    const now = Date.now();
    const e = this.b.get(key) ?? { t: burst, at: now };
    e.t = Math.min(burst, e.t + ((now - e.at) / 1000) * perSec); e.at = now;
    this.b.set(key, e);
    if (e.t < 1) return false;
    e.t -= 1; return true;
  }
  drop(prefix: string) { for (const k of this.b.keys()) if (k.startsWith(prefix)) this.b.delete(k); }
}

export class GameServer {
  rooms = new RoomManager();
  entries = new Map<string, Entry>();
  refs = new Map<string, { code: string; memberId: string }>();
  limiter = new RateLimiter();
  worldSeed = 20440; // paylaşılan harita tohumu (istemci aynı üreticiyi kullanır)
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = Date.now();
  private acc = 0;

  constructor(public io: Server) {
    io.on('connection', (s) => this.onConnection(s));
  }
  start() {
    if (this.timer) return;
    this.last = Date.now();
    this.timer = setInterval(() => this.loop(), 10);
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }

  // ---------------------------------------------------------------- bağlantı
  private onConnection(s: Socket) {
    const on = (ev: string, perSec: number, burst: number, fn: (p: any, ack: Ack) => void) => {
      s.on(ev, (payload: unknown, ack?: unknown) => {
        const a: Ack = typeof ack === 'function' ? (ack as Ack) : () => {};
        if (!this.limiter.allow(s.id + ev, perSec, burst)) { a({ ok: false, err: 'Çok hızlı istek gönderiyorsunuz.' }); return; }
        try { fn(payload && typeof payload === 'object' ? payload : {}, a); } catch (e) { console.error('[kul-hatti] handler hatası', ev, e); a({ ok: false, err: 'Sunucu hatası.' }); }
      });
    };
    on('net:ping', 5, 10, (_p, a) => a({ ok: true, t: Date.now() }));
    on('room:create', 0.5, 3, (p, a) => {
      const name = sanitizeName(p.name);
      if (!name) return a({ ok: false, err: 'Takma ad 2–16 karakter olmalı (harf, rakam, boşluk, _ . -).' });
      this.detach(s);
      const { room, member } = this.rooms.create(name, s.id);
      this.attach(s, room, member);
      a({ ok: true, data: { code: room.code, memberId: member.id, token: member.token } });
      this.pushLobby(room);
    });
    on('room:join', 1, 4, (p, a) => {
      const name = sanitizeName(p.name);
      if (!name) return a({ ok: false, err: 'Takma ad 2–16 karakter olmalı (harf, rakam, boşluk, _ . -).' });
      this.detach(s);
      const r = this.rooms.join(p.code, name, s.id);
      if (!r.ok) return a({ ok: false, err: r.err });
      this.attach(s, r.room, r.member);
      a({ ok: true, data: { code: r.room.code, memberId: r.member.id, token: r.member.token } });
      this.sys(r.room, `${r.member.name} odaya katıldı.`);
      this.pushLobby(r.room);
    });
    on('room:resume', 1, 3, (p, a) => {
      const code = normalizeCode(p.code);
      const room = code ? this.rooms.get(code) : undefined;
      const mem = room && typeof p.token === 'string' ? [...room.members.values()].find((m) => m.token === p.token) : undefined;
      if (!room || !mem) return a({ ok: false, err: 'Oturum bulunamadı.' });
      this.detach(s);
      mem.socketId = s.id; mem.offlineAt = null;
      this.attach(s, room, mem);
      const en = this.entries.get(room.code);
      if (en && (room.phase === 'match' || room.phase === 'loading')) { en.match.setConnected(mem.pid, true); this.sendInit(s, en, mem); }
      a({ ok: true, data: { code: room.code, memberId: mem.id, token: mem.token, phase: room.phase } });
      this.pushLobby(room);
    });
    on('room:leave', 2, 4, (_p, a) => { this.leave(s, true); a({ ok: true }); });
    on('lobby:ready', 4, 8, (p, a) => { const c = this.ctx(s); if (!c) return a({ ok: false }); c.room.setReady(c.m.id, !!p.ready); this.pushLobby(c.room); a({ ok: true }); });
    on('lobby:swap', 2, 4, (_p, a) => { const c = this.ctx(s); if (!c) return a({ ok: false }); const ok = c.room.swapTeam(c.m.id); this.pushLobby(c.room); a({ ok, err: ok ? undefined : 'Takım değiştirilemedi (takımlar dolu ya da dengesiz olur).' }); });
    on('lobby:settings', 4, 8, (p, a) => {
      const c = this.ctx(s); if (!c) return a({ ok: false });
      const err = c.room.applySettings(c.m.id, (p.patch ?? {}) as Partial<RoomSettings>);
      this.pushLobby(c.room); a({ ok: !err, err: err ?? undefined });
    });
    on('lobby:start', 1, 3, (_p, a) => {
      const c = this.ctx(s); if (!c) return a({ ok: false });
      if (c.m.id !== c.room.hostId) return a({ ok: false, err: 'Maçı yalnızca oda sahibi başlatabilir.' });
      const cs = c.room.canStart();
      if (!cs.ok) return a({ ok: false, err: cs.reason });
      this.startMatch(c.room); a({ ok: true });
    });
    on('lobby:toLobby', 1, 3, (_p, a) => {
      const c = this.ctx(s); if (!c) return a({ ok: false });
      if (c.m.id !== c.room.hostId) return a({ ok: false, err: 'Yalnızca oda sahibi lobiye döndürebilir.' });
      this.toLobby(c.room); a({ ok: true });
    });
    on('chat', 1.5, 4, (p, a) => {
      const c = this.ctx(s); if (!c) return a({ ok: false });
      const text = sanitizeChat(p.text); if (!text) return a({ ok: false });
      const inMatch = c.room.phase === 'match' || c.room.phase === 'loading';
      const team = c.room.pvp ? c.m.team : 0;
      const msg: ChatMsg = { from: c.m.name, text, team, scope: inMatch ? 'team' : 'all', t: Date.now() };
      for (const m of c.room.members.values()) {
        if (!m.socketId) continue;
        if (inMatch && (c.room.pvp ? m.team : 0) !== team) continue;
        this.io.to(m.socketId).emit('chat', msg);
      }
      a({ ok: true });
    });
    on('match:loaded', 2, 4, (_p, a) => { const c = this.ctx(s); if (c) c.m.loaded = true; a({ ok: true }); });
    on('match:cmds', 70, 90, (p, _a) => {
      const c = this.ctx(s); if (!c) return;
      const en = this.entries.get(c.room.code); if (!en || c.room.phase !== 'match') return;
      const raw = Array.isArray(p.cmds) ? p.cmds.slice(0, 6) : [];
      const cmds: Cmd[] = [];
      for (const q of raw) {
        if (!q || typeof q !== 'object') continue;
        const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
        const cmd: Cmd = { s: Math.floor(n(q.s)), f: Math.sign(n(q.f)) || 0, r: Math.sign(n(q.r)) || 0, y: n(q.y), p: n(q.p), b: Math.floor(n(q.b)) & 255, w: Math.floor(n(q.w)) || 0, rt: n(q.rt) };
        if (!Number.isFinite(cmd.s) || cmd.s < 1 || !Number.isFinite(cmd.y) || !Number.isFinite(cmd.p) || !Number.isFinite(cmd.rt)) continue;
        if (cmd.w < 0 || cmd.w > 3) cmd.w = 0;
        cmds.push(cmd);
      }
      en.match.pushCmds(c.m.pid, cmds);
    });
    on('match:buy', 6, 12, (p, a) => {
      const c = this.ctx(s); if (!c) return a({ ok: false });
      const en = this.entries.get(c.room.code); if (!en || c.room.phase !== 'match') return a({ ok: false, msg: 'Maç yok.' });
      const r = en.match.buy(c.m.pid, typeof p.item === 'string' ? p.item.slice(0, 24) : '');
      a(r);
    });
    s.on('disconnect', () => this.leave(s, false));
  }

  private ctx(s: Socket) {
    const ref = this.refs.get(s.id); if (!ref) return null;
    const room = this.rooms.get(ref.code); const m = room?.members.get(ref.memberId);
    return room && m ? { room, m } : null;
  }
  private attach(s: Socket, room: Room, m: Member) { this.refs.set(s.id, { code: room.code, memberId: m.id }); void s.join(room.code); }
  private detach(s: Socket) { if (this.refs.has(s.id)) this.leave(s, true); }
  private pushLobby(room: Room) { this.io.to(room.code).emit('lobby', room.lobbyState()); }
  private sys(room: Room, text: string) { this.io.to(room.code).emit('chat', { from: 'Sistem', text, team: 0, scope: 'sys', t: Date.now() } satisfies ChatMsg); }

  /** Ayrılma (kasıtlı: oturum silinir; kopma: lobide silinir, maçta 30 sn bekletilir) */
  private leave(s: Socket, voluntary: boolean) {
    const ref = this.refs.get(s.id); if (!ref) return;
    this.refs.delete(s.id); this.limiter.drop(s.id);
    void s.leave(ref.code);
    const room = this.rooms.get(ref.code); const m = room?.members.get(ref.memberId);
    if (!room || !m) return;
    const en = this.entries.get(room.code);
    const live = en && (room.phase === 'match' || room.phase === 'loading');
    if (live && !voluntary) {
      m.socketId = null; m.offlineAt = Date.now();
      en!.match.setConnected(m.pid, false);
      this.sys(room, `${m.name} bağlantısı koptu (30 sn içinde dönebilir).`);
    } else {
      if (live) en!.match.humanGone(m.pid);
      room.removeMember(m.id);
      if (room.members.size) this.sys(room, `${m.name} odadan ayrıldı.`);
    }
    this.afterMembershipChange(room);
  }
  private afterMembershipChange(room: Room) {
    if (!room.members.size) { this.entries.delete(room.code); this.rooms.remove(room.code); return; }
    this.pushLobby(room);
  }

  // ---------------------------------------------------------------- maç yaşam döngüsü
  private sendInit(s: Socket, en: Entry, m: Member) {
    const c = en.match.byPid.get(m.pid); if (!c) return;
    const init: MatchInit = { pid: m.pid, mode: en.match.mode, team: c.team, seed: this.worldSeed, name: m.name, settings: en.room.settings, prepMs: en.match.rules.prepMs };
    s.emit('match:init', init);
  }
  startMatch(room: Room) {
    const seats = room.buildSeats();
    const match = new Match(room.settings.mode, { ...room.settings }, seats, (Date.now() & 0xffff) + 1);
    seats.forEach((seat, i) => { if (seat.memberId) { const m = room.members.get(seat.memberId); if (m) { m.pid = i + 1; m.loaded = false; m.ready = false; } } });
    room.phase = 'loading';
    const en: Entry = { room, match, loadUntil: Date.now() + 15000, begun: false, resultsSent: false };
    this.entries.set(room.code, en);
    for (const m of room.connectedHumans()) { const sock = this.io.sockets.sockets.get(m.socketId!); if (sock) this.sendInit(sock, en, m); }
    this.pushLobby(room);
  }
  private toLobby(room: Room) {
    this.entries.delete(room.code);
    room.phase = 'lobby';
    for (const m of [...room.members.values()]) { m.ready = false; m.loaded = false; if (!m.socketId) room.removeMember(m.id); }
    this.pushLobby(room);
    this.io.to(room.code).emit('match:toLobby', {});
  }

  private loop() {
    const now = Date.now();
    this.acc += Math.min(200, now - this.last); this.last = now;
    let n = 0;
    while (this.acc >= TICK_MS && n < 4) { this.acc -= TICK_MS; n++; this.tickAll(now); }
  }
  private tickAll(now: number) {
    for (const en of [...this.entries.values()]) {
      const { room, match } = en;
      // bağlantısı kopanlar için süre
      for (const m of [...room.members.values()]) {
        if (m.offlineAt && now - m.offlineAt > LIMITS.reconnectMs) {
          match.humanGone(m.pid); room.removeMember(m.id); this.sys(room, `${m.name} geri dönmedi; yuvası bota devredildi.`);
          if (!room.connectedHumans().length) { this.entries.delete(room.code); this.rooms.remove(room.code); break; }
          this.pushLobby(room);
        }
      }
      if (!this.entries.has(room.code)) continue;
      if (room.phase === 'loading') {
        const online = room.connectedHumans();
        if (online.every((m) => m.loaded) || now > en.loadUntil) {
          en.begun = true; match.begin(); room.phase = 'match'; this.pushLobby(room);
          this.sys(room, 'Maç başlıyor. Hazırlık geri sayımı başladı.');
        }
        continue;
      }
      if (room.phase !== 'match') continue;
      match.tick();
      const evs = match.flushEvents();
      for (const m of room.members.values()) {
        if (!m.socketId) continue;
        const sock = this.io.sockets.sockets.get(m.socketId); if (!sock) continue;
        const snap = match.snapshot(m.pid);
        if (snap) sock.volatile.emit('snap', snap);
        const e = evs.get(m.pid); if (e) sock.emit('ev', e);
        if (match.tickN % 25 === 0) sock.emit('board', match.board());
      }
      if (match.phase === 'over' && !en.resultsSent) {
        en.resultsSent = true; room.phase = 'results';
        for (const m of room.members.values()) m.ready = false;
        this.io.to(room.code).emit('match:end', match.results);
        this.pushLobby(room);
      }
    }
  }

  /** Yardımcı: test ve izleme */
  stats() { return { rooms: this.rooms.rooms.size, matches: this.entries.size }; }
}
export { randToken };
