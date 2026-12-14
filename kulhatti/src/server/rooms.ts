// Oda, lobi, takım dengeleme ve bot doldurma mantığı (soket bağımsız, test edilebilir).
import { DIFFICULTY, LIMITS, MODES, MODE_IDS, SETTINGS_DEFAULT, type ModeId, type RoomSettings } from '../shared/config';
import type { LobbyState, Slot } from '../shared/types';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;

export function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const s = raw.normalize('NFC').replace(/[^\p{L}\p{N} _.\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  return s.length >= 2 ? s : '';
}
export function sanitizeChat(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f<>`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
}
export function normalizeCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const c = raw.toUpperCase().replace(/\s+/g, '');
  return CODE_RE.test(c) ? c : null;
}
export function genCode(rand: () => number, taken: (c: string) => boolean): string {
  for (let i = 0; i < 200; i++) {
    let c = '';
    for (let j = 0; j < 6; j++) c += ALPHABET[Math.floor(rand() * ALPHABET.length)];
    if (!taken(c)) return c;
  }
  throw new Error('Oda kodu üretilemedi');
}
export function randToken(rand: () => number, n = 20): string {
  let s = '';
  for (let i = 0; i < n; i++) s += ALPHABET[Math.floor(rand() * ALPHABET.length)];
  return s;
}

export interface Member {
  id: string; token: string; name: string; socketId: string | null; ready: boolean; team: 0 | 1;
  joinedAt: number; pid: number; loaded: boolean; offlineAt: number | null;
}
export interface Seat { memberId: string | null; name: string; team: number; bot: boolean }

const BOT_NAMES = ['Kartal', 'Yıldırım', 'Çınar', 'Boran', 'Poyraz', 'Tufan', 'Kuzgun', 'Fırtına', 'Doruk', 'Aslan', 'Bora', 'Şahin'];

export type Phase = 'lobby' | 'loading' | 'match' | 'results';

/** Takım dengeleme: her takımda en fazla 3, fark en fazla 1. Mevcut takımlar mümkün olduğunca korunur. */
export function balanceTeams(members: { team: 0 | 1; joinedAt: number }[], pvp: boolean): void {
  if (!pvp) { for (const m of members) m.team = 0; return; }
  const cnt = (t: number) => members.filter((m) => m.team === t).length;
  for (let guard = 0; guard < 20; guard++) {
    const a = cnt(0), b = cnt(1);
    if (a > LIMITS.teamSlots || (a - b > 1)) {
      const mv = members.filter((m) => m.team === 0).sort((x, y) => y.joinedAt - x.joinedAt)[0]; if (mv) mv.team = 1;
    } else if (b > LIMITS.teamSlots || (b - a > 1)) {
      const mv = members.filter((m) => m.team === 1).sort((x, y) => y.joinedAt - x.joinedAt)[0]; if (mv) mv.team = 0;
    } else break;
  }
}

/** Her takım için bot sayısı: boş savaşçı yuvaları (3'e tamamlanır) ya da zombi modunda 6'ya. */
export function botCounts(humansPerTeam: [number, number], mode: ModeId, botFill: boolean): [number, number] {
  if (!botFill) return [0, 0];
  if (!MODES[mode].pvp) return [Math.max(0, LIMITS.zombieSlots - humansPerTeam[0] - humansPerTeam[1]), 0];
  return [Math.max(0, LIMITS.teamSlots - humansPerTeam[0]), Math.max(0, LIMITS.teamSlots - humansPerTeam[1])];
}

export class Room {
  code: string;
  hostId = '';
  members = new Map<string, Member>();
  settings: RoomSettings;
  phase: Phase = 'lobby';
  private seq = 0;
  constructor(code: string, private rand: () => number = Math.random) {
    this.code = code;
    this.settings = { ...SETTINGS_DEFAULT, mode: 'tdm' };
  }
  get pvp() { return MODES[this.settings.mode].pvp; }
  humans() { return [...this.members.values()]; }
  connectedHumans() { return this.humans().filter((m) => m.socketId); }

  addMember(name: string, socketId: string | null, now = Date.now()): { ok: true; member: Member } | { ok: false; err: string } {
    if (this.phase !== 'lobby' && this.phase !== 'results') return { ok: false, err: 'Maç sürüyor; şu an odaya katılamazsınız.' };
    if (this.members.size >= LIMITS.maxHumans) return { ok: false, err: 'Oda dolu (en fazla 6 gerçek oyuncu).' };
    let nm = name, n = 2;
    while (this.humans().some((m) => m.name.toLowerCase() === nm.toLowerCase())) nm = `${name.slice(0, 13)} ${n++}`;
    const m: Member = { id: 'm' + (++this.seq) + randToken(this.rand, 5), token: randToken(this.rand, 24), name: nm, socketId, ready: false, team: 0, joinedAt: now + this.seq, pid: 0, loaded: false, offlineAt: null };
    const t0 = this.humans().filter((x) => x.team === 0).length, t1 = this.humans().filter((x) => x.team === 1).length;
    m.team = t0 <= t1 ? 0 : 1;
    this.members.set(m.id, m);
    if (!this.hostId) this.hostId = m.id;
    this.rebalance();
    return { ok: true, member: m };
  }
  removeMember(id: string) {
    this.members.delete(id);
    if (this.hostId === id) {
      const next = this.connectedHumans().sort((a, b) => a.joinedAt - b.joinedAt)[0] ?? this.humans().sort((a, b) => a.joinedAt - b.joinedAt)[0];
      this.hostId = next ? next.id : '';
    }
    this.rebalance();
  }
  rebalance() { balanceTeams(this.humans(), this.pvp); }

  swapTeam(id: string): boolean {
    const m = this.members.get(id);
    if (!m || !this.pvp || this.phase !== 'lobby') return false;
    const to = m.team === 0 ? 1 : 0;
    const cnt = this.humans().filter((x) => x.team === to).length;
    const from = this.humans().filter((x) => x.team === m.team).length;
    if (cnt >= LIMITS.teamSlots || Math.abs(cnt + 1 - (from - 1)) > 1) return false;
    m.team = to; m.ready = false;
    return true;
  }
  setReady(id: string, ready: boolean) { const m = this.members.get(id); if (m && this.phase === 'lobby') m.ready = !!ready; }

  applySettings(by: string, patch: Partial<RoomSettings>): string | null {
    if (by !== this.hostId) return 'Yalnızca oda sahibi ayarları değiştirebilir.';
    if (this.phase !== 'lobby') return 'Ayarlar yalnızca lobide değiştirilebilir.';
    const s = this.settings;
    if (patch.mode !== undefined) { if (!MODE_IDS.includes(patch.mode)) return 'Geçersiz mod.'; s.mode = patch.mode; }
    if (patch.botFill !== undefined) s.botFill = !!patch.botFill;
    if (patch.difficulty !== undefined && patch.difficulty in DIFFICULTY) s.difficulty = patch.difficulty;
    if (patch.keepLoadout !== undefined) s.keepLoadout = !!patch.keepLoadout;
    if (patch.ctfTarget !== undefined) s.ctfTarget = Math.max(1, Math.min(5, Math.floor(Number(patch.ctfTarget)) || 3));
    if (patch.carrierSlow !== undefined) s.carrierSlow = Math.max(0.7, Math.min(1, Number(patch.carrierSlow) || 0.9));
    this.rebalance();
    for (const m of this.members.values()) m.ready = false;
    return null;
  }

  canStart(): { ok: boolean; reason: string } {
    if (this.phase !== 'lobby' && this.phase !== 'results') return { ok: false, reason: 'Maç zaten sürüyor.' };
    const online = this.connectedHumans();
    if (online.length < LIMITS.minHumans) return { ok: false, reason: 'Maçı başlatmak için en az 2 gerçek oyuncu gerekli.' };
    if (online.some((m) => m.id !== this.hostId && !m.ready && this.phase === 'lobby')) return { ok: false, reason: 'Tüm oyuncuların “Hazırım” demesi gerekiyor.' };
    return { ok: true, reason: '' };
  }

  humansPerTeam(): [number, number] {
    if (!this.pvp) return [this.humans().length, 0];
    return [this.humans().filter((m) => m.team === 0).length, this.humans().filter((m) => m.team === 1).length];
  }

  lobbyState(): LobbyState {
    const hp = this.humansPerTeam();
    const bc = botCounts(hp, this.settings.mode, this.settings.botFill);
    const hslot = (m: Member): Slot => ({ kind: 'human', id: m.id, name: m.name, ready: m.id === this.hostId ? true : m.ready, host: m.id === this.hostId, connected: !!m.socketId });
    let teams: Slot[][];
    if (this.pvp) {
      teams = [0, 1].map((t) => {
        const arr: Slot[] = this.humans().filter((m) => m.team === t).sort((a, b) => a.joinedAt - b.joinedAt).map(hslot);
        for (let i = 0; i < bc[t]; i++) arr.push({ kind: 'bot', name: `Bot ${BOT_NAMES[(t * 3 + i) % BOT_NAMES.length]}` });
        while (arr.length < LIMITS.teamSlots) arr.push({ kind: 'empty', name: 'Boş yuva' });
        return arr;
      });
    } else {
      const arr: Slot[] = this.humans().sort((a, b) => a.joinedAt - b.joinedAt).map(hslot);
      for (let i = 0; i < bc[0]; i++) arr.push({ kind: 'bot', name: `Bot ${BOT_NAMES[i % BOT_NAMES.length]}` });
      while (arr.length < LIMITS.zombieSlots) arr.push({ kind: 'empty', name: 'Boş yuva' });
      teams = [arr];
    }
    const cs = this.canStart();
    return { code: this.code, hostId: this.hostId, phase: this.phase, settings: { ...this.settings }, teams, humans: this.members.size, maxHumans: LIMITS.maxHumans, canStart: cs.ok, reason: cs.reason };
  }

  /** Maç koltukları: önce gerçek oyuncular, sonra botlar. */
  buildSeats(): Seat[] {
    const seats: Seat[] = [];
    const online = this.connectedHumans();
    const pvp = this.pvp;
    const per: [number, number] = [0, 0];
    for (const m of online) { const t = pvp ? m.team : 0; seats.push({ memberId: m.id, name: m.name, team: t, bot: false }); per[t]++; }
    const bc = botCounts(per, this.settings.mode, this.settings.botFill);
    for (let t = 0; t < 2; t++) for (let i = 0; i < bc[t]; i++) seats.push({ memberId: null, name: `Bot ${BOT_NAMES[(t * 4 + i + seats.length) % BOT_NAMES.length]}`, team: t, bot: true });
    return seats;
  }
}

export class RoomManager {
  rooms = new Map<string, Room>();
  constructor(private rand: () => number = Math.random) {}
  create(hostName: string, socketId: string | null): { room: Room; member: Member } {
    const code = genCode(this.rand, (c) => this.rooms.has(c));
    const room = new Room(code, this.rand);
    this.rooms.set(code, room);
    const r = room.addMember(hostName, socketId);
    if (!r.ok) throw new Error(r.err);
    return { room, member: r.member };
  }
  join(codeRaw: unknown, name: string, socketId: string | null): { ok: true; room: Room; member: Member } | { ok: false; err: string } {
    const code = normalizeCode(codeRaw);
    if (!code) return { ok: false, err: 'Geçersiz oda kodu. Kod 6 karakterden oluşur.' };
    const room = this.rooms.get(code);
    if (!room) return { ok: false, err: 'Bu koda sahip bir oda bulunamadı.' };
    const r = room.addMember(name, socketId);
    if (!r.ok) return r;
    return { ok: true, room, member: r.member };
  }
  get(code: string) { return this.rooms.get(code); }
  remove(code: string) { this.rooms.delete(code); }
}
