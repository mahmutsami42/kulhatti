// Oyun modları: her mod kendi sunucu kurallarına, puanlamasına ve bot hedeflerine sahiptir.
import { ECON, MODES, PHASE, PLAYER, TICK_MS, ZOMBIE_CFG, ZOMBIE_TYPES, type ModeId } from '../shared/config';
import { END_LINES, TEAM_NAMES, TEAM_SHORT } from '../shared/story';
import { hasLOS, stepPlayer, newPhys } from '../shared/sim';
import type { Spot } from '../shared/world';
import type { Combatant, Match, Zombie } from './match';
import { Hist } from './match';

export interface BotGoal { x: number; z: number; r: number; use?: boolean; hold?: boolean; aggressive?: boolean }
export interface Rules {
  prepMs: number;
  liveMs(): number;
  init(): void; onLive(): void; tick(): void; onTimeUp(): void;
  onKill(k: Combatant, v: Combatant, wid: string, head: boolean): void;
  onDeath(v: Combatant): void; onInteract(c: Combatant): void; onZombieKilled(z: Zombie, by: Combatant): void;
  spawnPoint(c: Combatant, initial: boolean): Spot;
  respawnDelay(c: Combatant): number;
  shopOpen(c: Combatant): boolean;
  repairFlag(n: number, apply?: boolean): boolean | null;
  obj(): Record<string, unknown>;
  timeLeft(): number;
  botGoal(c: Combatant): BotGoal;
}

const d2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

// takım 0 bakış açısıyla devriye rotaları (z, takım 1 için aynalanır)
const ROUTES: [number, number][][] = [
  [[0, 150], [0, 60], [0, 8], [30, -30], [0, 8]],
  [[-120, 170], [-160, 100], [-170, 30], [-170, 0], [-120, -15], [-50, 0]],
  [[80, 150], [190, 100], [190, 30], [180, 0], [130, 12], [60, 8]],
];

class Base implements Rules {
  prepMs = PHASE.pvpPrepMs;
  protected spawnIdx = [0, 0];
  constructor(protected m: Match) {}
  liveMs() { return MODES[this.m.mode].minutes * 60000; }
  init() { this.spawnIdx = [0, 0]; }
  onLive() { this.m.radio('Bariyer kalktı! Çatışma başladı.'); }
  tick() {}
  onTimeUp() { this.endByScore(); }
  onKill(k: Combatant, v: Combatant, wid?: string, head?: boolean) { void k; void v; void wid; void head; }
  onDeath(v: Combatant) { void v; }
  onInteract(c: Combatant) { void c; }
  onZombieKilled() {}
  spawnPoint(c: Combatant, initial: boolean): Spot {
    const w = this.m.world;
    if (initial) { const list = w.baseSpawns[c.team]; return list[this.spawnIdx[c.team]++ % list.length]; }
    return this.m.pickSpawn(c, w.fwdSpawns[c.team]);
  }
  respawnDelay(c: Combatant) { void c; return PHASE.respawnMs; }
  shopOpen(c: Combatant) { void c; return true; }
  repairFlag(n?: number, apply?: boolean): boolean | null { void n; void apply; return null; }
  obj(): Record<string, unknown> { return {}; }
  timeLeft() { return this.m.phase === 'over' ? 0 : Math.max(0, this.m.phaseEnd - this.m.now); }
  botGoal(c: Combatant): BotGoal { return this.patrol(c); }
  protected patrol(c: Combatant): BotGoal {
    const ai = c.ai!;
    const route = ROUTES[(c.pid + (this.m.mode === 'tdm' ? 0 : 1)) % ROUTES.length];
    const sgn = c.team === 0 ? 1 : -1;
    const idx = Math.max(0, Math.min(route.length - 1, ai.routeI));
    const [rx, rz] = route[idx];
    if (d2(c.ph.x, c.ph.z, rx, rz * sgn) < 12) { ai.routeI += ai.routeDir; if (ai.routeI >= route.length) { ai.routeI = route.length - 2; ai.routeDir = -1; } if (ai.routeI < 0) { ai.routeI = 1; ai.routeDir = 1; } }
    return { x: rx, z: rz * sgn, r: 8 };
  }
  protected endByScore() {
    const [a, b] = this.m.scores;
    if (a === b) this.m.finish(null, 'BERABERLİK', END_LINES.draw);
    else { const w = a > b ? 0 : 1; this.m.finish(w, `${TEAM_SHORT[w]} KAZANDI`, END_LINES.winTeam(TEAM_NAMES[w])); }
  }
  protected zonePresence(x: number, z: number, r: number): [Combatant[], Combatant[]] {
    const t: [Combatant[], Combatant[]] = [[], []];
    for (const p of this.m.players) if (p.alive && d2(p.ph.x, p.ph.z, x, z) <= r && Math.abs(p.ph.y - this.m.world.heightAt(x, z)) < 8) t[p.team].push(p);
    return t;
  }
}

// ------------------------------------------------------------------ Teneffüs
class Tdm extends Base {
  onKill(k: Combatant) {
    this.m.scores[k.team]++;
    if (this.m.overtime) this.m.finish(k.team as 0 | 1, `${TEAM_SHORT[k.team]} KAZANDI`, 'Ani ölüm uzatmasında ilk saf dışı bırakma kararı verdi. ' + END_LINES.winTeam(TEAM_NAMES[k.team]));
  }
  onTimeUp() {
    const m = this.m;
    if (m.scores[0] !== m.scores[1]) return this.endByScore();
    if (!m.overtime) {
      m.overtime = true; m.phaseEnd = m.now + PHASE.overtimeMs;
      m.say('Süre doldu, skor eşit! ANİ ÖLÜM: ilk öldüren kazanır.', 'obj'); m.radio('Beraberlik! Ani ölüm başlıyor, ilk kan kazanır.');
    } else this.endByScore();
  }
  obj() { return { ot: this.m.overtime }; }
}

// ------------------------------------------------------------------ Bayrak Kapmaca
interface Flag { st: 0 | 1 | 2; x: number; y: number; z: number; carrier: number; retAt: number }
class Ctf extends Base {
  flags: Flag[] = [];
  lastWarn = new Map<number, number>();
  wasCarrier = -1;
  spawnPoint(c: Combatant, initial: boolean): Spot { // üs avlusu
    const list = this.m.world.baseSpawns[c.team];
    return initial ? list[this.spawnIdx[c.team]++ % list.length] : this.m.pickSpawn(c, list);
  }
  init() {
    super.init();
    this.flags = this.m.world.flags.map((f) => ({ st: 0 as const, x: f.x, y: f.y, z: f.z, carrier: 0, retAt: 0 }));
  }
  private home(t: number) { const f = this.m.world.flags[t]; const fl = this.flags[t]; fl.st = 0; fl.x = f.x; fl.y = f.y; fl.z = f.z; fl.carrier = 0; fl.retAt = 0; }
  onDeath(v: Combatant) {
    if (v.carrying < 0) return;
    const fl = this.flags[v.carrying];
    fl.st = 2; fl.x = v.ph.x; fl.z = v.ph.z; fl.y = this.m.world.heightAt(v.ph.x, v.ph.z); fl.carrier = 0; fl.retAt = this.m.now + PHASE.flagReturnMs;
    this.wasCarrier = v.pid;
    this.m.say(`${v.name} bayrağı düşürdü! 5 saniye içinde alınmazsa üssüne dönecek.`, 'obj');
    this.m.radio(`${TEAM_SHORT[v.carrying]} bayrağı yere düştü!`);
    v.carrying = -1;
  }
  onKill(k: Combatant, v: Combatant) {
    if (this.wasCarrier === v.pid) { this.m.award(k, ECON.carrierKill, 'Bayrak taşıyıcısını durdurma'); k.obj++; this.wasCarrier = -1; }
  }
  onInteract(c: Combatant) {
    if (this.m.phase !== 'live') return;
    for (let t = 0; t < 2; t++) {
      const fl = this.flags[t];
      if (fl.st === 1) continue;
      if (d2(c.ph.x, c.ph.z, fl.x, fl.z) > 3 || Math.abs(c.ph.y - fl.y) > 3) continue;
      if (t !== c.team) {
        if (c.carrying >= 0) continue;
        fl.st = 1; fl.carrier = c.pid; fl.retAt = 0; c.carrying = t;
        this.m.say(`${c.name}, ${TEAM_SHORT[t]} bayrağını aldı!`, 'obj');
        this.m.radio(`${TEAM_SHORT[t]} bayrağı kaçırıldı!`);
        this.m.sfx('flag');
        return;
      } else if (fl.st === 2) {
        this.home(t);
        this.m.award(c, ECON.flagReturn, 'Bayrak iadesi'); c.obj++;
        this.m.say(`${c.name} bayrağı üssüne geri gönderdi.`, 'good', t);
        this.m.sfx('flag');
        return;
      }
    }
  }
  tick() {
    const m = this.m;
    if (m.phase !== 'live') return;
    for (let t = 0; t < 2; t++) {
      const fl = this.flags[t];
      if (fl.st === 2 && m.now >= fl.retAt) { this.home(t); m.say(`${TEAM_SHORT[t]} bayrağı süre dolduğu için üssüne döndü.`, 'info'); m.radio('Bayrak üssüne geri döndü.'); }
      if (fl.st === 1) {
        const c = m.byPid.get(fl.carrier);
        if (!c || !c.alive) { if (c) this.onDeath(c); else this.home(t); continue; }
        fl.x = c.ph.x; fl.y = c.ph.y; fl.z = c.ph.z;
        // eskort sayacı
        for (const p of m.players) if (p !== c && p.alive && p.team === c.team && d2(p.ph.x, p.ph.z, c.ph.x, c.ph.z) < 14) p.escortMs += TICK_MS;
        // yakalama
        const own = this.flags[c.team], hf = m.world.flags[c.team];
        if (d2(c.ph.x, c.ph.z, hf.x, hf.z) < 3.5) {
          if (own.st === 0) this.capture(c, t);
          else if (m.now - (this.lastWarn.get(c.pid) ?? 0) > 4000) { this.lastWarn.set(c.pid, m.now); m.emit({ k: 'msg', text: 'Kendi bayrağınız üssünüzde değil! Önce onu geri getirin.', kind: 'bad' }, c.pid); }
        }
      }
    }
    if (this.flags.some((f, t) => f.st === 1 && !m.byPid.get(f.carrier)?.alive && t >= 0)) { /* korunma */ }
  }
  private capture(c: Combatant, enemyFlag: number) {
    const m = this.m;
    m.scores[c.team]++; c.caps++; c.obj++;
    m.award(c, ECON.capture, 'Bayrak yakalama');
    for (const p of m.players) if (p !== c && p.team === c.team && p.escortMs >= 3000) { m.award(p, ECON.escort, 'Taşıyıcıya eşlik'); p.obj++; }
    for (const p of m.players) p.escortMs = 0;
    c.carrying = -1; this.home(enemyFlag);
    m.say(`${c.name} bayrağı yakaladı! ${TEAM_SHORT[0]} ${m.scores[0]} - ${m.scores[1]} ${TEAM_SHORT[1]}`, 'obj');
    m.radio(`${TEAM_SHORT[c.team]} bayrak yakaladı!`);
    m.sfx('capture');
    if (m.scores[c.team] >= m.settings.ctfTarget) m.finish(c.team as 0 | 1, `${TEAM_SHORT[c.team]} KAZANDI`, `${m.settings.ctfTarget} yakalamaya ilk ulaşan taraf oldu. ` + END_LINES.winTeam(TEAM_NAMES[c.team]));
  }
  obj() {
    const m = this.m;
    return { fl: this.flags.map((f) => ({ st: f.st, x: f.x, y: f.y, z: f.z, c: f.carrier, ret: f.st === 2 ? Math.max(0, f.retAt - m.now) : 0 })), target: m.settings.ctfTarget };
  }
  botGoal(c: Combatant): BotGoal {
    const m = this.m, own = this.flags[c.team], en = this.flags[1 - c.team], hf = m.world.flags[c.team];
    if (c.carrying >= 0) return own.st === 0 ? { x: hf.x, z: hf.z, r: 2.5 } : { x: hf.x, z: hf.z + (c.team === 0 ? -12 : 12), r: 6, hold: true };
    if (own.st === 2 && d2(c.ph.x, c.ph.z, own.x, own.z) < 140) return { x: own.x, z: own.z, r: 1.8, use: true, aggressive: true };
    if (own.st === 1) { const cr = m.byPid.get(own.carrier); if (cr) return { x: cr.ph.x, z: cr.ph.z, r: 3, aggressive: true }; }
    if (c.pid % 2 === 0) {
      if (en.st === 1) { const cr = m.byPid.get(en.carrier); if (cr && cr.team === c.team) return { x: cr.ph.x, z: cr.ph.z, r: 6, hold: true }; }
      // saldırganlar önce kendi rotalarını (merkez / orman / nehir hattı) izler, sonra bayrağa yönelir
      if (c.ai && c.ai.routeDir === 1 && en.st === 0 && d2(c.ph.x, c.ph.z, en.x, en.z) > 150) return this.patrol(c);
      return { x: en.x, z: en.z, r: 1.8, use: en.st !== 1 };
    }
    return { x: hf.x, z: hf.z + (c.team === 0 ? -14 : 14), r: 14, hold: true };
  }
}

// ------------------------------------------------------------------ Hakimiyet
class Dom extends Base {
  z: { prog: number; owner: number; cont: boolean; n: [number, number] }[] = [];
  acc = 0;
  init() { super.init(); this.z = this.m.world.domZones.map(() => ({ prog: 0, owner: -1, cont: false, n: [0, 0] as [number, number] })); }
  tick() {
    const m = this.m;
    if (m.phase !== 'live') return;
    m.world.domZones.forEach((zone, i) => {
      const st = this.z[i];
      const [a, b] = this.zonePresence(zone.x, zone.z, zone.r);
      st.n = [a.length, b.length]; st.cont = a.length > 0 && b.length > 0;
      const rate = 100 / (8 * 25);
      if (a.length && !b.length) st.prog = Math.min(100, st.prog + rate * (1 + 0.4 * (a.length - 1)));
      else if (b.length && !a.length) st.prog = Math.max(-100, st.prog - rate * (1 + 0.4 * (b.length - 1)));
      let newOwner = st.owner;
      if (st.prog >= 100) newOwner = 0; else if (st.prog <= -100) newOwner = 1;
      else if (st.owner === 0 && st.prog <= 0) newOwner = -1; else if (st.owner === 1 && st.prog >= 0) newOwner = -1;
      if (newOwner !== st.owner) {
        st.owner = newOwner;
        if (newOwner >= 0) {
          m.say(`${TEAM_SHORT[newOwner]} “${zone.name}” bölgesini ele geçirdi.`, 'obj'); m.radio(`${zone.name} ele geçirildi.`); m.sfx('zone');
          for (const p of newOwner === 0 ? a : b) { m.award(p, ECON.zoneCapture, 'Bölge ele geçirme'); p.obj++; }
        } else m.say(`“${zone.name}” bölgesi tarafsız hale geldi.`, 'info');
      }
    });
    if (++this.acc >= 50) {
      this.acc = 0;
      for (const st of this.z) if (st.owner >= 0) m.scores[st.owner]++;
      if (m.scores[0] >= 400 || m.scores[1] >= 400) this.endByScore();
    }
  }
  obj() { return { z: this.m.world.domZones.map((zn, i) => ({ id: zn.id, name: zn.name, x: zn.x, zz: zn.z, r: zn.r, own: this.z[i].owner, p: Math.round(this.z[i].prog), c: this.z[i].cont, n: this.z[i].n })), limit: 400 }; }
  botGoal(c: Combatant): BotGoal {
    const zs = this.m.world.domZones, order = [0, 1, 2].map((i) => (i + c.pid) % 3);
    const need = order.find((i) => this.z[i].owner !== c.team);
    const i = need !== undefined ? need : order[0];
    return { x: zs[i].x, z: zs[i].z, r: zs[i].r * 0.55, hold: need === undefined || this.z[i].n[c.team] > 0 };
  }
}

// ------------------------------------------------------------------ Merkez Hattı
class Koth extends Base {
  order: number[] = [];
  idx = 0;
  switchAt = 0;
  own = -1;
  contested = false;
  acc = 0;
  warned = false;
  init() {
    super.init();
    const rest = [1, 2, 3, 4];
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(this.m.rng() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    this.order = [0, ...rest];
  }
  onLive() { super.onLive(); this.switchAt = this.m.now + 90000; this.announce(); }
  private zone() { return this.m.world.kothZones[this.order[this.idx % this.order.length]]; }
  private next() { return this.m.world.kothZones[this.order[(this.idx + 1) % this.order.length]]; }
  private announce() { this.m.say(`Aktif bölge: ${this.zone().name}. Sonraki: ${this.next().name}.`, 'obj'); this.m.radio(`Merkez hattı ${this.zone().name} bölgesine taşındı.`); this.m.sfx('zone'); }
  tick() {
    const m = this.m;
    if (m.phase !== 'live') return;
    if (!this.warned && this.switchAt - m.now <= 10000) { this.warned = true; m.radio(`Hat 10 saniye içinde ${this.next().name} bölgesine kayacak.`); }
    if (m.now >= this.switchAt) { this.idx++; this.switchAt = m.now + 90000; this.warned = false; this.own = -1; this.announce(); }
    const z = this.zone();
    const [a, b] = this.zonePresence(z.x, z.z, z.r);
    this.contested = a.length > 0 && b.length > 0;
    this.own = this.contested ? -1 : a.length ? 0 : b.length ? 1 : -1;
    if (++this.acc >= 25) { this.acc = 0; if (this.own >= 0) { m.scores[this.own]++; for (const p of this.own === 0 ? a : b) if (m.tickN % 250 === 0) { m.award(p, ECON.zoneTick, 'Bölge kontrolü'); } } }
  }
  obj() { const z = this.zone(), n = this.next(); return { z: { name: z.name, x: z.x, zz: z.z, r: z.r }, nx: { name: n.name, x: n.x, zz: n.z }, nextIn: Math.max(0, this.switchAt - this.m.now), own: this.own, cont: this.contested }; }
  botGoal(c: Combatant): BotGoal { const z = this.zone(); return { x: z.x, z: z.z, r: z.r * 0.6, hold: true, aggressive: true }; }
}

// ------------------------------------------------------------------ Röle Baskını
class Raid extends Base {
  round = 1; att = 0; prog = 0; stage = false; rounds: [number, number] = [0, 0]; upl: [number, number] = [0, 0];
  roundStart = 0; waveAt = 0; inz: [number, number] = [0, 0];
  liveMs() { return PHASE.raidRoundMs; }
  init() { super.init(); this.round = 1; this.att = 0; }
  onLive() {
    const m = this.m;
    this.roundStart = m.now; this.waveAt = m.now + PHASE.raidWaveMs; this.prog = 0; this.stage = false;
    m.say(`${TEAM_SHORT[this.att]} SALDIRIYOR — röle odasına veri yüklenecek. ${TEAM_SHORT[1 - this.att]} SAVUNUYOR.`, 'obj');
    m.radio(this.att === 0 ? 'Varda saldırıda: HELIX rölesine ulaşın ve veriyi yükleyin.' : 'HELIX rölesi geri alınmalı: saldırıdasınız, odaya ulaşın.');
  }
  spawnPoint(c: Combatant, initial: boolean): Spot {
    const w = this.m.world;
    const list = c.team === this.att ? w.raid.staging[c.team] : w.raid.defend;
    return initial ? list[this.spawnIdx[c.team]++ % list.length] : this.m.pickSpawn(c, list);
  }
  respawnDelay() { const m = this.m; while (this.waveAt <= m.now) this.waveAt += PHASE.raidWaveMs; return Math.max(1000, this.waveAt - m.now); }
  tick() {
    const m = this.m;
    if (m.phase !== 'live') return;
    if (m.now >= this.waveAt) { this.waveAt += PHASE.raidWaveMs; m.sfx('wave'); }
    const rl = m.world.raid.relay;
    const [p0, p1] = this.zonePresence(rl.x, rl.z, rl.r);
    const A = this.att === 0 ? p0 : p1, D = this.att === 0 ? p1 : p0;
    this.inz = [A.length, D.length];
    const floor = this.stage ? 50 : 0;
    if (A.length && !D.length) this.prog = Math.min(100, this.prog + 100 / (20 * 25) * (1 + 0.3 * (A.length - 1)));
    else if (D.length && !A.length) this.prog = Math.max(floor, this.prog - 100 / (8 * 25));
    if (!this.stage && this.prog >= 50) {
      this.stage = true; m.say('Yükleme %50 — kontrol noktası kaydedildi!', 'obj'); m.radio('Yükleme yarıya geldi. Savunma, röleyi geri alın!');
      for (const p of A) { m.award(p, ECON.relayProgress, 'Yükleme ilerlemesi'); p.obj++; }
    }
    if (this.prog >= 100) this.endRound(this.att, true);
  }
  onKill(k: Combatant, v: Combatant) {
    const rl = this.m.world.raid.relay;
    if (k.team !== this.att && v.team === this.att && d2(v.ph.x, v.ph.z, rl.x, rl.z) < 22) { this.m.award(k, ECON.relayDefend, 'Röle savunması'); k.obj++; }
  }
  onTimeUp() { this.endRound(1 - this.att, false); }
  private endRound(winner: number, uploaded: boolean) {
    const m = this.m;
    this.rounds[winner]++; m.scores = [this.rounds[0], this.rounds[1]];
    if (uploaded) this.upl[this.att] = m.now - this.roundStart;
    m.say(uploaded ? `Yükleme tamamlandı! ${TEAM_SHORT[winner]} raundu aldı.` : `Süre doldu! ${TEAM_SHORT[winner]} savunmayı başardı.`, 'obj');
    m.radio(uploaded ? 'Veri yüklendi. Röle ele geçirildi.' : 'Saldırı püskürtüldü.');
    if (this.round === 1) {
      this.round = 2; this.att = 1 - this.att; this.prog = 0; this.stage = false;
      for (const p of m.players) { p.protUntil = 0; m.spawn(p, true); }
      this.spawnIdx = [0, 0];
      m.startPrep(12000);
      m.say('Roller değişti! İkinci raunt başlıyor.', 'obj');
      return;
    }
    const [a, b] = this.rounds;
    if (a !== b) { const w = a > b ? 0 : 1; m.finish(w, `${TEAM_SHORT[w]} KAZANDI`, `Raundlar ${a}-${b}. ` + END_LINES.winTeam(TEAM_NAMES[w])); return; }
    const [u0, u1] = this.upl;
    if (u0 && u1 && u0 !== u1) { const w = u0 < u1 ? 0 : 1; m.finish(w, `${TEAM_SHORT[w]} KAZANDI`, 'Raundlar eşit; yüklemeyi daha hızlı tamamlayan taraf kazandı. ' + END_LINES.winTeam(TEAM_NAMES[w])); return; }
    if (u0 && !u1) { m.finish(0, `${TEAM_SHORT[0]} KAZANDI`, 'Raundlar eşit; yalnızca Varda yüklemeyi tamamlayabildi.'); return; }
    if (u1 && !u0) { m.finish(1, `${TEAM_SHORT[1]} KAZANDI`, 'Raundlar eşit; yalnızca HELIX yüklemeyi tamamlayabildi.'); return; }
    m.finish(null, 'BERABERLİK', END_LINES.draw);
  }
  obj() {
    const rl = this.m.world.raid.relay;
    return { round: this.round, att: this.att, prog: Math.round(this.prog * 10) / 10, stage: this.stage, rounds: this.rounds, relay: { x: rl.x, z: rl.z, r: rl.r }, wave: Math.max(0, this.waveAt - this.m.now), inz: this.inz };
  }
  botGoal(c: Combatant): BotGoal {
    const rl = this.m.world.raid.relay;
    if (c.team === this.att) return { x: rl.x, z: rl.z + 2, r: 3.5, hold: true, aggressive: true };
    const k = c.pid % 3;
    return k === 0 ? { x: rl.x - 12, z: rl.z, r: 6, hold: true } : k === 1 ? { x: rl.x - 25, z: rl.z + 8, r: 8, hold: true } : { x: rl.x - 25, z: rl.z - 8, r: 8, hold: true };
  }
}

// ------------------------------------------------------------------ Zombi Bayrak Savunması
class Zomb extends Base {
  prepMs = PHASE.zombiePrepMs;
  flagHp = ZOMBIE_CFG.flagHp; flagMax = ZOMBIE_CFG.flagHp;
  waveI = -1; queue: number[] = []; nextSpawn = 0; waveActive = false; liveStart = 0; boss = false;
  liveMs() { return ZOMBIE_CFG.liveMs; }
  init() { super.init(); this.flagHp = this.flagMax = ZOMBIE_CFG.flagHp; }
  onLive() { this.liveStart = this.m.now; this.m.say('Kapılar açıldı! Beş dakika dayanın — bayrağı koruyun.', 'obj'); this.m.radio('Savunma başladı. Enfekteler yaklaşıyor, bayrağın başında kalın.'); }
  spawnPoint(c: Combatant): Spot { return this.m.pickSpawn(c, this.m.world.zombie.spawns); }
  respawnDelay() { return PHASE.zombieRespawnMs; }
  shopOpen() {
    const m = this.m;
    if (m.phase === 'prep') return true;
    if (!this.zomb0()) return true;
    const nxt = ZOMBIE_CFG.waveStarts[this.waveI + 1];
    return nxt !== undefined && this.liveStart + nxt - m.now <= ZOMBIE_CFG.shopLullMs && this.queue.length === 0 && this.m.zombies.length < 3;
  }
  private zomb0() { return this.m.zombies.length > 0 || this.queue.length > 0; }
  repairFlag(n: number, apply?: boolean): boolean | null {
    if (this.flagHp >= this.flagMax) return false;
    if (apply) this.flagHp = Math.min(this.flagMax, this.flagHp + n);
    return true;
  }
  onInteract(c: Combatant) {
    const m = this.m, f = m.world.zombie.flag;
    if (d2(c.ph.x, c.ph.z, f.x, f.z) > 4.5 || m.now < c.repairAt || this.flagHp >= this.flagMax) return;
    c.repairAt = m.now + ZOMBIE_CFG.repairCd;
    this.flagHp = Math.min(this.flagMax, this.flagHp + ZOMBIE_CFG.repairHp);
    m.award(c, ECON.flagRepair, 'Bayrak onarımı'); c.obj++;
    m.emit({ k: 'msg', text: 'Bayrak onarıldı (+150).', kind: 'good' }, c.pid);
  }
  private startWave(i: number) {
    const m = this.m, last = i === ZOMBIE_CFG.waveStarts.length - 1;
    this.waveI = i; this.waveActive = true;
    const count = 6 + 3 * i + (last ? 8 : 0);
    for (let n = 0; n < count; n++) {
      const r = m.rng();
      let ty = 0;
      if (i >= 3 && r > 1 - (0.06 + 0.03 * i)) ty = 2; else if (i >= 1 && r < 0.14 + 0.03 * i) ty = 1;
      this.queue.push(ty);
    }
    if (last) { this.queue.unshift(3); this.boss = true; }
    m.say(last ? `SON DALGA! Dev enfekte geliyor!` : `Dalga ${i + 1} başlıyor — ${count} enfekte.`, 'obj');
    m.radio(last ? 'Son dalga! Devasa bir enfekte yaklaşıyor, ne pahasına olursa olsun tutun.' : `Dalga ${i + 1}: yeni enfekteler yaklaşıyor.`);
    m.sfx(last ? 'boss' : 'wave');
    this.nextSpawn = m.now;
  }
  private spawnZombie(ty: number) {
    const m = this.m, ring = m.world.zombie.ring;
    let best = ring[Math.floor(m.rng() * ring.length)];
    for (let t = 0; t < 4; t++) {
      const s = ring[Math.floor(m.rng() * ring.length)];
      if (m.players.every((p) => !p.alive || d2(p.ph.x, p.ph.z, s.x, s.z) > 45)) { best = s; break; }
    }
    const T = ZOMBIE_TYPES[ty];
    const jitter = () => (m.rng() - 0.5) * 6;
    const z: Zombie = {
      id: m.zid++, ty, ph: newPhys(best.x + jitter(), best.y, best.z + jitter()), yaw: 0, hp: T.hp, maxHp: T.hp, atkAt: 0, role: m.rng() < 0.55 ? 0 : 1, path: [], pi: 0, pathAt: 0,
      sx: best.x, sz: best.z, stuckAt: m.now + 1000, strafeUntil: 0, strafeDir: 1, hist: new Hist(), atkAnim: 0,
    };
    if (ty === 3) z.role = 0;
    z.ph.y = m.world.heightAt(z.ph.x, z.ph.z);
    m.zombies.push(z);
  }
  tick() {
    const m = this.m;
    if (m.phase !== 'live') return;
    const el = m.now - this.liveStart;
    const nxt = ZOMBIE_CFG.waveStarts[this.waveI + 1];
    if (nxt !== undefined && el >= nxt) this.startWave(this.waveI + 1);
    if (this.queue.length && m.now >= this.nextSpawn && m.zombies.length < ZOMBIE_CFG.maxAlive) {
      this.spawnZombie(this.queue.shift()!);
      this.nextSpawn = m.now + Math.max(220, 9000 / (6 + 3 * this.waveI));
    }
    for (const z of m.zombies) this.think(z);
    if (this.waveActive && !this.queue.length && !m.zombies.length) {
      this.waveActive = false;
      for (const p of m.players) if (!p.bot && p.connected) { m.award(p, ECON.waveClear, 'Dalga temizlendi'); p.obj++; }
      m.say(`Dalga ${this.waveI + 1} temizlendi! Mağaza açık.`, 'good'); m.radio('Dalga temizlendi. Nefes alın, mağaza açık.');
    }
    if (this.flagHp <= 0) { this.flagHp = 0; m.finish(null, 'GÖREV BAŞARISIZ', END_LINES.zombieLose); }
  }
  onTimeUp() { this.m.finish(0, 'GÖREV TAMAMLANDI', END_LINES.zombieWin); for (const p of this.m.players) if (!p.bot) p.obj++; }
  private think(z: Zombie) {
    const m = this.m, T = ZOMBIE_TYPES[z.ty], f = m.world.zombie.flag;
    // hedef seçimi: sınırlı algı (görüş hattı), bayrak her zaman tehdit
    let tx = f.x, tz = f.z, tp: Combatant | null = null, best = z.role === 1 ? 26 : 7;
    for (const p of m.players) {
      if (!p.alive) continue;
      const d = d2(p.ph.x, p.ph.z, z.ph.x, z.ph.z);
      if (d < best && (d < 6 || hasLOS(m.world, z.ph.x, z.ph.y + 1.5, z.ph.z, p.ph.x, p.ph.y + 1.4, p.ph.z, null))) { best = d; tp = p; }
    }
    if (tp) { tx = tp.ph.x; tz = tp.ph.z; }
    const dd = d2(z.ph.x, z.ph.z, tx, tz);
    const reach = tp ? T.radius + 1.0 : T.radius + 2.4;
    if (dd <= reach) {
      z.yaw = Math.atan2(-(tx - z.ph.x), -(tz - z.ph.z));
      if (m.now >= z.atkAt) {
        z.atkAt = m.now + T.atkMs; z.atkAnim = m.now + 450;
        if (tp) m.applyDamage(tp, T.dmg, null, 'zombie', false, z.ph.x, z.ph.z, T.name);
        else { this.flagHp -= T.dmg * (z.ty === 3 ? 1.2 : 0.8); m.sfx('flaghit', f.x, f.y, f.z); }
      }
      return;
    }
    // yol takibi
    let wx = tx, wz = tz;
    if (dd > 10 && (m.now >= z.pathAt || !z.path.length)) { z.path = m.nav.path(z.ph.x, z.ph.z, tx, tz); z.pi = 0; z.pathAt = m.now + 1500 + (z.id % 7) * 100; }
    if (dd > 10 && z.path.length) {
      while (z.pi < z.path.length - 1 && d2(z.ph.x, z.ph.z, z.path[z.pi][0], z.path[z.pi][1]) < 2.2) z.pi++;
      [wx, wz] = z.path[z.pi];
    }
    let yaw = Math.atan2(-(wx - z.ph.x), -(wz - z.ph.z));
    let jump = 0, r = 0;
    if (m.now < z.strafeUntil) { r = z.strafeDir; jump = 8; }
    if (m.now >= z.stuckAt) {
      if (d2(z.ph.x, z.ph.z, z.sx, z.sz) < 0.7) { z.strafeUntil = m.now + 700; z.strafeDir = m.rng() < 0.5 ? -1 : 1; z.pathAt = 0; }
      z.sx = z.ph.x; z.sz = z.ph.z; z.stuckAt = m.now + 1000;
    }
    z.yaw = yaw; yaw = z.yaw;
    stepPlayer(m.world, z.ph, { f: 1, r, y: yaw, b: jump }, { speedMul: 1, speed: T.speed, barriers: m.barrierBoxes() });
  }
  obj() {
    const m = this.m;
    const nxt = ZOMBIE_CFG.waveStarts[this.waveI + 1];
    const f = m.world.zombie.flag;
    return { fh: Math.max(0, Math.round(this.flagHp)), fm: this.flagMax, wave: this.waveI + 1, waves: ZOMBIE_CFG.waveStarts.length, next: nxt === undefined || m.phase !== 'live' ? -1 : Math.max(0, this.liveStart + nxt - m.now), left: m.zombies.length + this.queue.length, boss: this.boss, fx: f.x, fz: f.z, shop: this.shopOpen() };
  }
  botGoal(c: Combatant): BotGoal {
    const m = this.m, f = m.world.zombie.flag;
    const threat = m.zombies.some((z) => d2(z.ph.x, z.ph.z, f.x, f.z) < 20);
    if (threat && (c.pid % 2 === 0 || this.flagHp < this.flagMax * 0.5)) return { x: f.x, z: f.z, r: 9, hold: true, aggressive: true };
    let near: Combatant | null = null, nd = 1e9;
    for (const p of m.players) if (!p.bot && p.connected && p.alive) { const d = d2(p.ph.x, p.ph.z, c.ph.x, c.ph.z); if (d < nd) { nd = d; near = p; } }
    if (near) { const a = (c.pid * 1.7) % 6.28; return { x: near.ph.x + Math.cos(a) * 5, z: near.ph.z + Math.sin(a) * 5, r: 3.5, hold: true }; }
    return { x: f.x + Math.cos(c.pid) * 6, z: f.z + Math.sin(c.pid) * 6, r: 4, hold: true };
  }
}

export function makeRules(mode: ModeId, m: Match): Rules {
  switch (mode) {
    case 'tdm': return new Tdm(m);
    case 'ctf': return new Ctf(m);
    case 'dom': return new Dom(m);
    case 'koth': return new Koth(m);
    case 'raid': return new Raid(m);
    case 'zombie': return new Zomb(m);
  }
}
void PLAYER;
