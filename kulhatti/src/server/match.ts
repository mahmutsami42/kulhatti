// Yetkili (authoritative) maç simülasyonu. İstemci yalnızca girdi/niyet gönderir; sonuçları sunucu belirler.
import {
  B_ADS, B_FIRE, B_FIREPRESS, B_RELOAD, B_SPRINT, B_USE, BUY, DIFFICULTY, ECON, F_ADS, F_ALIVE, F_BOT, F_CARRY, F_CROUCH, F_GROUND, F_OFFLINE, F_PROT, F_RELOAD,
  LIMITS, MODES, PHASE, PLAYER, TICK_MS, WEAPONS, WEAPON_LIST, WID, ZOMBIE_TYPES, type ModeId, type RoomSettings, type WeaponDef,
} from '../shared/config';
import { getWorld, mulberry32, type Box, type Spot, type World } from '../shared/world';
import { dirFromAngles, hasLOS, newPhys, rayCylinder, raySphere, raycastWorld, stepPlayer, wrapAngle } from '../shared/sim';
import type { BoardRow, Cmd, EntSnap, GEvent, MeSnap, PhysState, Results, Snapshot, ZSnap } from '../shared/types';
import type { Seat } from './rooms';
import { makeRules, type Rules } from './modes';
import { botThink, type BotState } from './bots';
import { getNav, type Nav } from './nav';

const HN = 12;
export class Hist {
  x = new Float32Array(HN); y = new Float32Array(HN); z = new Float32Array(HN); c = new Uint8Array(HN); n = 0;
  push(x: number, y: number, z: number, c: boolean) { const i = this.n % HN; this.x[i] = x; this.y[i] = y; this.z[i] = z; this.c[i] = c ? 1 : 0; this.n++; }
  at(k: number): { x: number; y: number; z: number; c: boolean } | null {
    if (k < 1 || k >= HN || k > this.n) return null;
    const i = (this.n - k) % HN;
    return { x: this.x[i], y: this.y[i], z: this.z[i], c: this.c[i] === 1 };
  }
}

export interface Inv { wid: string; mag: number; res: number }
export interface Combatant {
  pid: number; name: string; team: number; bot: boolean; memberId: string | null; connected: boolean;
  ph: PhysState; yaw: number; pitch: number; hp: number; armor: number; alive: boolean; respawnAt: number; protUntil: number;
  inv: (Inv | null)[]; slot: number; reloadEnd: number; nextFire: number; lastShot: number; burst: number; equipEnd: number; ads: boolean; prevUse: boolean;
  credits: number; earned: number; k: number; d: number; a: number; caps: number; obj: number;
  queue: Cmd[]; lastSeq: number; budget: number; ack: number; lastCmd: Cmd | null;
  dmgFrom: Map<number, { t: number; dmg: number }>; carrying: number; hist: Hist; ai: BotState | null; repairAt: number; escortMs: number; emptyAt: number; spd: number;
}
export interface Zombie {
  id: number; ty: number; ph: PhysState; yaw: number; hp: number; maxHp: number; atkAt: number; role: number; path: [number, number][]; pi: number; pathAt: number;
  sx: number; sz: number; stuckAt: number; strafeUntil: number; strafeDir: number; hist: Hist; atkAnim: number;
}
interface QEvent { ev: GEvent; to?: number; team?: number }

const r2 = (v: number) => Math.round(v * 100) / 100;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export class Match {
  world: World;
  nav: Nav;
  rng: () => number;
  mode: ModeId;
  settings: RoomSettings;
  rules: Rules;
  players: Combatant[] = [];
  byPid = new Map<number, Combatant>();
  zombies: Zombie[] = [];
  zid = 1000;
  tickN = 0;
  now = 0;
  phase: 'wait' | 'prep' | 'live' | 'over' = 'wait';
  phaseEnd = 0;
  phaseLen = 0;
  overtime = false;
  barrierActive = false;
  scores: [number, number] = [0, 0];
  results: Results | null = null;
  events: QEvent[] = [];
  startedAt = 0;
  diff = DIFFICULTY.orta;

  constructor(mode: ModeId, settings: RoomSettings, seats: Seat[], seed = 1) {
    this.world = getWorld();
    this.nav = getNav(this.world);
    this.rng = mulberry32(seed * 7919 + 13);
    this.mode = mode;
    this.settings = settings;
    this.diff = DIFFICULTY[settings.difficulty] ?? DIFFICULTY.orta;
    seats.forEach((s, i) => this.addCombatant(s, i + 1));
    this.rules = makeRules(mode, this);
  }

  // ---------------------------------------------------------------- kurulum
  private addCombatant(s: Seat, pid: number) {
    const c: Combatant = {
      pid, name: s.name, team: s.team, bot: s.bot, memberId: s.memberId, connected: !s.bot,
      ph: newPhys(0, 0, 0), yaw: 0, pitch: 0, hp: PLAYER.maxHp, armor: 0, alive: false, respawnAt: 0, protUntil: 0,
      inv: [null, null, null], slot: 1, reloadEnd: 0, nextFire: 0, lastShot: -9999, burst: 0, equipEnd: 0, ads: false, prevUse: false,
      credits: this.settings.startCredits, earned: 0, k: 0, d: 0, a: 0, caps: 0, obj: 0,
      queue: [], lastSeq: 0, budget: 4, ack: 0, lastCmd: null, dmgFrom: new Map(), carrying: -1, hist: new Hist(), ai: null, repairAt: 0, escortMs: 0, emptyAt: 0, spd: 0,
    };
    this.resetLoadout(c);
    this.players.push(c); this.byPid.set(pid, c);
    return c;
  }
  resetLoadout(c: Combatant) {
    const side = c.team === 1 ? 'glock' : 'usp';
    const mk = (id: string): Inv => ({ wid: id, mag: WEAPONS[id].mag, res: WEAPONS[id].reserve });
    c.inv = [null, mk(side), mk('knife')]; c.slot = 1;
  }
  refillAmmo(c: Combatant) { for (const i of c.inv) if (i) { i.mag = WEAPONS[i.wid].mag; i.res = WEAPONS[i.wid].reserve; } }
  wd(c: Combatant): WeaponDef { return WEAPONS[(c.inv[c.slot] ?? c.inv[2]!).wid]; }

  begin() {
    if (this.phase !== 'wait') return;
    this.rules.init();
    this.startedAt = this.now;
    for (const c of this.players) this.spawn(c, true);
    this.startPrep(this.rules.prepMs);
  }
  startPrep(ms: number) {
    this.phase = 'prep'; this.phaseLen = ms; this.phaseEnd = this.now + ms; this.barrierActive = true;
    this.emit({ k: 'barrier', open: false });
  }
  goLive(ms: number) {
    this.phase = 'live'; this.phaseLen = ms; this.phaseEnd = this.now + ms; this.barrierActive = false;
    this.emit({ k: 'barrier', open: true });
    this.emit({ k: 'sfx', id: 'barrier' });
    this.rules.onLive();
  }
  barrierBoxes(): Box[] | null {
    if (!this.barrierActive) return null;
    return this.mode === 'zombie' ? this.world.zombie.gates : this.mode === 'raid' ? this.world.raidBarrier : this.world.pvpBarrier;
  }

  // ---------------------------------------------------------------- olaylar
  emit(ev: GEvent, to?: number, team?: number) { this.events.push({ ev, to, team }); }
  say(text: string, kind: 'info' | 'good' | 'bad' | 'obj' = 'info', team?: number) { this.emit({ k: 'msg', text, kind }, undefined, team); }
  radio(text: string, team?: number) { this.emit({ k: 'radio', text }, undefined, team); }
  sfx(id: string, x?: number, y?: number, z?: number, team?: number) { this.emit({ k: 'sfx', id, x, y, z }, undefined, team); }
  /** Oyunculara özel olay listeleri */
  flushEvents(): Map<number, GEvent[]> {
    const out = new Map<number, GEvent[]>();
    if (!this.events.length) return out;
    for (const c of this.players) {
      if (c.bot || !c.connected) continue;
      const arr: GEvent[] = [];
      for (const q of this.events) {
        if (q.to !== undefined && q.to !== c.pid) continue;
        if (q.team !== undefined && q.team !== c.team) continue;
        arr.push(q.ev);
      }
      if (arr.length) out.set(c.pid, arr);
    }
    this.events = [];
    return out;
  }

  // ---------------------------------------------------------------- girdi
  pushCmds(pid: number, cmds: Cmd[]) {
    const c = this.byPid.get(pid);
    if (!c || c.bot) return;
    for (const cmd of cmds) {
      if (cmd.s <= c.lastSeq) continue;
      c.lastSeq = cmd.s;
      c.queue.push(cmd);
    }
    if (c.queue.length > 8) c.queue.splice(0, c.queue.length - 8);
  }
  setConnected(pid: number, on: boolean) {
    const c = this.byPid.get(pid); if (!c) return;
    c.connected = on;
    if (!on) { c.queue = []; if (!c.ai) c.ai = null; }
  }
  /** İnsan oyuncu kalıcı ayrıldı: koltuk bota devredilir (bot doldurma açıksa) ya da boşaltılır. */
  humanGone(pid: number) {
    const c = this.byPid.get(pid); if (!c) return;
    c.bot = true; c.memberId = null; c.connected = false; c.ai = null;
    c.name = 'Bot ' + c.name.slice(0, 10);
    if (!this.settings.botFill) { this.killSilently(c); this.players = this.players.filter((p) => p !== c); this.byPid.delete(pid); }
  }
  killSilently(c: Combatant) { if (c.carrying >= 0) this.rules.onDeath(c); c.alive = false; c.respawnAt = Infinity; }

  // ---------------------------------------------------------------- ana döngü
  tick() {
    if (this.phase === 'wait') return;
    this.tickN++; this.now = this.tickN * TICK_MS;
    if (this.phase === 'prep' && this.now >= this.phaseEnd) this.goLive(this.rules.liveMs());
    if (this.phase !== 'over') {
      for (const c of this.players) {
        if (c.alive) {
          if (c.bot || !c.connected) {
            const cmd = botThink(this, c);
            c.queue.push(cmd);
          }
          c.budget = Math.min(c.budget + 1, 4);
          let guard = 0;
          while (c.queue.length && c.budget >= 1 && guard++ < 3) { c.budget--; this.processCmd(c, c.queue.shift()!); }
        } else c.queue.length = 0;
        if (c.alive) this.updateWeapon(c);
        if (!c.alive && this.now >= c.respawnAt) this.spawn(c, false);
      }
      this.rules.tick();
      if (this.tickN % 5 === 0) this.updateVis();
      if (this.phase === 'live' && this.now >= this.phaseEnd) this.rules.onTimeUp();
    }
    for (const c of this.players) c.hist.push(c.ph.x, c.ph.y, c.ph.z, c.ph.c);
    for (const z of this.zombies) z.hist.push(z.ph.x, z.ph.y, z.ph.z, false);
  }

  private moveMul(c: Combatant) {
    const w = this.wd(c);
    let m = w.moveMul * (c.ads ? w.adsMove : 1);
    if (c.carrying >= 0) m *= this.settings.carrierSlow;
    return m;
  }

  private processCmd(c: Combatant, cmd: Cmd) {
    c.lastCmd = cmd; c.ack = cmd.s;
    c.yaw = wrapAngle(cmd.y); c.pitch = clamp(cmd.p, -1.5, 1.5);
    const prevX = c.ph.x, prevZ = c.ph.z;
    stepPlayer(this.world, c.ph, cmd, { speedMul: this.moveMul(c), barriers: this.barrierBoxes() });
    c.spd = Math.hypot(c.ph.x - prevX, c.ph.z - prevZ) / (TICK_MS / 1000);
    // silah seçimi
    if (cmd.w >= 1 && cmd.w <= 3 && cmd.w - 1 !== c.slot && c.inv[cmd.w - 1]) {
      c.slot = cmd.w - 1; c.reloadEnd = 0; c.burst = 0;
      c.equipEnd = this.now + this.wd(c).equip; c.nextFire = Math.max(c.nextFire, c.equipEnd);
    }
    const w = this.wd(c);
    c.ads = !!(cmd.b & B_ADS) && !(cmd.b & B_SPRINT) && c.reloadEnd === 0 && w.cls !== 'knife';
    if (cmd.b & B_RELOAD) this.startReload(c);
    const use = !!(cmd.b & B_USE);
    if (use && !c.prevUse) this.rules.onInteract(c);
    c.prevUse = use;
    // atış
    const inv = c.inv[c.slot]!;
    const want = w.auto ? !!(cmd.b & B_FIRE) : !!(cmd.b & B_FIREPRESS);
    if (!want || this.now < c.equipEnd) return;
    const interval = 60000 / w.rpm;
    let fired = 0;
    while (this.now >= c.nextFire && fired < 3) {
      if (c.reloadEnd > 0) { if (w.shell && inv.mag > 0) c.reloadEnd = 0; else break; }
      if (w.cls !== 'knife' && inv.mag <= 0) {
        if (this.now - c.emptyAt > 400) { c.emptyAt = this.now; this.emit({ k: 'sfx', id: 'empty' }, c.pid); }
        this.startReload(c); break;
      }
      if (w.cls !== 'knife') inv.mag--;
      c.nextFire = Math.max(c.nextFire, this.now - TICK_MS) + interval;
      c.protUntil = Math.min(c.protUntil, this.now);
      this.fire(c, w, cmd);
      fired++;
      if (!w.auto) break;
    }
  }

  startReload(c: Combatant) {
    const inv = c.inv[c.slot]; if (!inv) return;
    const w = WEAPONS[inv.wid];
    if (w.cls === 'knife' || c.reloadEnd > 0 || inv.mag >= w.mag || inv.res <= 0 || this.now < c.equipEnd) return;
    c.reloadEnd = this.now + w.reload; c.ads = false;
    this.emit({ k: 'reload', p: c.pid });
  }
  private updateWeapon(c: Combatant) {
    if (c.reloadEnd > 0 && this.now >= c.reloadEnd) {
      const inv = c.inv[c.slot]!, w = WEAPONS[inv.wid];
      if (w.shell) {
        inv.mag++; inv.res--;
        c.reloadEnd = inv.mag < w.mag && inv.res > 0 ? this.now + w.reload : 0;
        if (c.reloadEnd > 0) this.emit({ k: 'reload', p: c.pid });
      } else { const need = Math.min(w.mag - inv.mag, inv.res); inv.mag += need; inv.res -= need; c.reloadEnd = 0; }
    }
  }

  // ---------------------------------------------------------------- silah ateşi
  private eyeY(c: { ph: PhysState }) { return c.ph.y + (c.ph.c ? PLAYER.crouchEye : PLAYER.eye); }
  private fire(c: Combatant, w: WeaponDef, cmd: Cmd) {
    const eyeX = c.ph.x, eyeY = this.eyeY(c), eyeZ = c.ph.z;
    if (w.cls === 'knife') { this.melee(c, w, eyeX, eyeY, eyeZ); return; }
    const sinceLast = this.now - c.lastShot;
    if (sinceLast > 350) c.burst = 0;
    const moveFrac = clamp(Math.hypot(c.ph.vx, c.ph.vz) / PLAYER.sprint, 0, 1);
    let sp = w.spBase * (c.ph.c ? w.crouchMul : 1) * (c.ads ? w.adsMul : 1) + w.spMove * moveFrac * (c.ads ? 0.5 : 1) + (c.ph.g ? 0 : w.spAir) + w.spShot * c.burst;
    sp = Math.min(sp, w.spMax * (c.ads ? 0.7 : 1) + (c.ph.g ? 0 : w.spAir));
    if (c.burst === 0) sp *= w.first;
    c.burst++; c.lastShot = this.now;
    const rew = c.bot || !c.connected ? 0 : clamp(Math.round((this.now - cmd.rt) / TICK_MS), 0, 8);
    const ends: number[] = [];
    let totalDmg = 0, head = false, killed = false, fleshHits = 0;
    const victims = new Map<number, { dmg: number; head: boolean; z: Zombie | null; c: Combatant | null }>();
    const bar = this.barrierBoxes();
    for (let p = 0; p < w.pellets; p++) {
      const ang = (sp * Math.PI / 180) * Math.sqrt(this.rng()), th = this.rng() * Math.PI * 2;
      const yaw = c.yaw + (Math.cos(th) * ang) / Math.max(0.3, Math.cos(c.pitch)), pitch = c.pitch + Math.sin(th) * ang;
      const [dx, dy, dz] = dirFromAngles(yaw, pitch);
      const wr = raycastWorld(this.world, eyeX, eyeY, eyeZ, dx, dy, dz, w.range * 1.6, bar, w.pen);
      let bestT = wr.dist, hitKind = wr.kind === 'none' ? 0 : 1;
      let bestC: Combatant | null = null, bestZ: Zombie | null = null, bestHead = false;
      for (const t of this.players) {
        if (t === c || !t.alive || t.team === c.team) continue;
        const pos = rew ? t.hist.at(rew) ?? { x: t.ph.x, y: t.ph.y, z: t.ph.z, c: t.ph.c } : { x: t.ph.x, y: t.ph.y, z: t.ph.z, c: t.ph.c };
        const cr = pos.c;
        const hr = this.hitTest(eyeX, eyeY, eyeZ, dx, dy, dz, pos.x, pos.y, pos.z, cr ? 1.3 : 1.8, 0.4, bestT);
        if (hr) { bestT = hr.t; bestC = t; bestZ = null; bestHead = hr.zone === 0; (t as unknown as { _zone: number })._zone = hr.zone; hitKind = 2; }
      }
      for (const z of this.zombies) {
        const ty = ZOMBIE_TYPES[z.ty];
        const pos = rew ? z.hist.at(rew) ?? { x: z.ph.x, y: z.ph.y, z: z.ph.z } : { x: z.ph.x, y: z.ph.y, z: z.ph.z };
        const hr = this.hitTest(eyeX, eyeY, eyeZ, dx, dy, dz, pos.x, pos.y, pos.z, ty.h, ty.radius, bestT);
        if (hr) { bestT = hr.t; bestC = null; bestZ = z; bestHead = hr.zone === 0; (z as unknown as { _zone: number })._zone = hr.zone; hitKind = 2; }
      }
      ends.push(r2(eyeX + dx * bestT), r2(eyeY + dy * bestT), r2(eyeZ + dz * bestT), hitKind);
      if (hitKind === 2) {
        const nPens = wr.pens.filter((q) => q < bestT).length;
        const zone = bestC ? (bestC as unknown as { _zone: number })._zone : (bestZ as unknown as { _zone: number })._zone;
        const zm = zone === 0 ? w.head : zone === 1 ? w.body : w.limb;
        const fall = bestT <= w.range * 0.35 ? 1 : 1 - (1 - w.minMul) * clamp((bestT - w.range * 0.35) / (w.range * 0.65), 0, 1);
        const dmg = w.dmg * fall * zm * Math.pow(0.6, nPens);
        const key = bestC ? bestC.pid : bestZ!.id;
        const e = victims.get(key) ?? { dmg: 0, head: false, z: bestZ, c: bestC };
        e.dmg += dmg; e.head = e.head || bestHead; victims.set(key, e);
      }
    }
    this.emit({ k: 'shot', p: c.pid, w: WID[w.id], o: [r2(eyeX), r2(eyeY), r2(eyeZ)], e: ends, hit: 0 });
    for (const v of victims.values()) {
      fleshHits++;
      let died = false, dealt = 0;
      if (v.c) { dealt = this.applyDamage(v.c, v.dmg, c, w.id, v.head, c.ph.x, c.ph.z); died = !v.c.alive; }
      else if (v.z) { dealt = this.damageZombie(v.z, v.dmg, c); died = v.z.hp <= 0; }
      totalDmg += dealt; head = head || v.head; killed = killed || died;
    }
    if (fleshHits && !c.bot) this.emit({ k: 'hit', head, kill: killed, dmg: Math.round(totalDmg) }, c.pid);
  }

  private hitTest(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, px: number, py: number, pz: number, h: number, r: number, maxT: number): { t: number; zone: number } | null {
    const headR = Math.max(0.2, h * 0.115), headY = py + h - headR - 0.02;
    const th = raySphere(ox, oy, oz, dx, dy, dz, px, headY, pz, headR);
    const tb = rayCylinder(ox, oy, oz, dx, dy, dz, px, pz, py, py + h - headR * 2 - 0.02, r);
    let best: { t: number; zone: number } | null = null;
    if (th >= 0 && th < maxT) best = { t: th, zone: 0 };
    if (tb >= 0 && tb < maxT && (!best || tb < best.t)) {
      const hy = oy + dy * tb - py;
      best = { t: tb, zone: hy < h * 0.42 ? 2 : 1 };
    }
    return best;
  }

  private melee(c: Combatant, w: WeaponDef, ex: number, ey: number, ez: number) {
    const [dx, dy, dz] = dirFromAngles(c.yaw, c.pitch);
    let best: Combatant | null = null, bz: Zombie | null = null, bt = w.range;
    for (const t of this.players) {
      if (t === c || !t.alive || t.team === c.team) continue;
      const hr = this.hitTest(ex, ey, ez, dx, dy, dz, t.ph.x, t.ph.y, t.ph.z, t.ph.c ? 1.3 : 1.8, 0.45, bt);
      if (hr) { bt = hr.t; best = t; bz = null; }
    }
    for (const z of this.zombies) {
      const ty = ZOMBIE_TYPES[z.ty];
      const hr = this.hitTest(ex, ey, ez, dx, dy, dz, z.ph.x, z.ph.y, z.ph.z, ty.h, ty.radius + 0.1, bt);
      if (hr) { bt = hr.t; bz = z; best = null; }
    }
    const wr = raycastWorld(this.world, ex, ey, ez, dx, dy, dz, bt, this.barrierBoxes(), 0);
    if (wr.kind !== 'none') { this.emit({ k: 'shot', p: c.pid, w: WID.knife, o: [r2(ex), r2(ey), r2(ez)], e: [r2(ex + dx * wr.dist), r2(ey + dy * wr.dist), r2(ez + dz * wr.dist), 1], hit: 0 }); return; }
    if (best) {
      const back = Math.cos(wrapAngle(best.yaw - c.yaw)) > 0.4; // arkadan bıçak
      const dmg = back ? 100 : w.dmg;
      const dealt = this.applyDamage(best, dmg, c, 'knife', false, c.ph.x, c.ph.z);
      this.emit({ k: 'shot', p: c.pid, w: WID.knife, o: [0, 0, 0], e: [best.ph.x, best.ph.y + 1.2, best.ph.z, 2], hit: 1 });
      if (!c.bot) this.emit({ k: 'hit', head: false, kill: !best.alive, dmg: Math.round(dealt) }, c.pid);
    } else if (bz) {
      const dealt = this.damageZombie(bz, w.dmg * 1.5, c);
      if (!c.bot) this.emit({ k: 'hit', head: false, kill: bz.hp <= 0, dmg: Math.round(dealt) }, c.pid);
    } else this.emit({ k: 'shot', p: c.pid, w: WID.knife, o: [0, 0, 0], e: [], hit: 0 });
  }

  // ---------------------------------------------------------------- hasar / ölüm
  applyDamage(t: Combatant, amount: number, att: Combatant | null, wid: string, head: boolean, sx: number, sz: number, label?: string): number {
    if (!t.alive || this.phase === 'over') return 0;
    if (this.now < t.protUntil) return 0;
    if (att && att.team === t.team && att !== t) return 0; // dost ateşi kapalı
    let dmg = amount;
    if (t.armor > 0) { const ab = Math.min(t.armor, dmg * 0.5); t.armor -= ab; dmg -= ab * 0.8; }
    dmg = Math.min(dmg, t.hp);
    t.hp -= dmg;
    if (att) { const e = t.dmgFrom.get(att.pid) ?? { t: 0, dmg: 0 }; e.t = this.now; e.dmg += dmg; t.dmgFrom.set(att.pid, e); }
    if (!t.bot) this.emit({ k: 'hurt', dmg: Math.round(dmg), fx: r2(sx), fz: r2(sz) }, t.pid);
    if (t.hp <= 0.001) this.kill(t, att, wid, head, label);
    return dmg;
  }
  kill(v: Combatant, killer: Combatant | null, wid: string, head: boolean, label?: string) {
    v.alive = false; v.hp = 0; v.d++; v.ads = false; v.reloadEnd = 0;
    v.respawnAt = this.now + this.rules.respawnDelay(v);
    this.rules.onDeath(v);
    const valid = killer && killer !== v && killer.team !== v.team;
    if (valid) {
      killer!.k++;
      if (this.mode !== 'zombie') this.award(killer!, ECON.kill, 'Saf dışı bırakma');
    }
    for (const [pid, e] of v.dmgFrom) {
      const a = this.byPid.get(pid);
      if (a && a !== killer && a.team !== v.team && this.now - e.t < 8000 && e.dmg >= 20) { a.a++; this.award(a, ECON.assist, 'Yardım'); }
    }
    v.dmgFrom.clear();
    this.emit({ k: 'kill', killer: killer ? killer.name : label ?? 'Çevre', victim: v.name, kt: killer ? killer.team : 2, vt: v.team, w: WID[wid] ?? 0, head });
    if (valid) this.rules.onKill(killer!, v, wid, head);
  }
  award(c: Combatant, n: number, why: string) {
    const before = c.credits;
    c.credits = Math.min(ECON.max, c.credits + n);
    c.earned += c.credits - before;
    if (!c.bot) this.emit({ k: 'credit', n, why }, c.pid);
  }
  damageZombie(z: Zombie, dmg: number, by: Combatant | null): number {
    const d = Math.min(dmg, z.hp); z.hp -= d;
    if (z.hp <= 0.001) {
      const ty = ZOMBIE_TYPES[z.ty];
      this.emit({ k: 'zdie', id: z.id, x: r2(z.ph.x), y: r2(z.ph.y), z: r2(z.ph.z), ty: z.ty });
      this.zombies = this.zombies.filter((q) => q !== z);
      if (by) { by.k++; this.award(by, ty.reward, ty.name); this.rules.onZombieKilled(z, by); }
    }
    return d;
  }

  // ---------------------------------------------------------------- doğuş
  spawn(c: Combatant, initial: boolean) {
    const sp = this.rules.spawnPoint(c, initial);
    c.ph = newPhys(sp.x, sp.y, sp.z); c.yaw = sp.yaw; c.pitch = 0;
    c.hp = PLAYER.maxHp; c.alive = true; c.carrying = -1; c.queue = []; c.reloadEnd = 0; c.burst = 0; c.ads = false; c.dmgFrom.clear();
    c.protUntil = this.now + PHASE.protectMs + (initial ? 3000 : 0);
    if (!initial) { c.armor = 0; if (!this.settings.keepLoadout) this.resetLoadout(c); }
    this.refillAmmo(c);
    if (!c.inv[c.slot]) c.slot = 1;
    c.slot = c.inv[0] ? 0 : 1; c.equipEnd = this.now + 300; c.nextFire = this.now + 300;
    c.hist = new Hist();
    c.ai = null;
    this.emit({ k: 'spawn', p: c.pid });
    if (c.bot || !c.connected) this.botBuy(c);
  }
  /** Düşmana uzak, görüş hattı dışında bir doğuş noktası seç. */
  pickSpawn(c: Combatant, spots: Spot[]): Spot {
    if (!spots.length) return { x: 0, z: 0, y: 3, yaw: 0 };
    const foes = this.players.filter((p) => p.alive && p.team !== c.team);
    let best = spots[0], bs = -1e9;
    for (const s of spots) {
      let sc = this.rng() * 25;
      let near = 160;
      for (const f of foes) {
        const d = Math.hypot(f.ph.x - s.x, f.ph.z - s.z);
        near = Math.min(near, d);
        if (d < 70 && hasLOS(this.world, s.x, s.y + 1.6, s.z, f.ph.x, f.ph.y + 1.5, f.ph.z, null)) sc -= 120;
      }
      sc += near;
      for (const p of this.players) if (p !== c && p.alive && Math.hypot(p.ph.x - s.x, p.ph.z - s.z) < 2.2) sc -= 200;
      if (sc > bs) { bs = sc; best = s; }
    }
    return best;
  }

  // ---------------------------------------------------------------- mağaza
  shopNear(c: Combatant) {
    for (const s of this.world.shops) {
      if (!s.modes.includes(this.mode)) continue;
      if (s.team >= 0 && s.team !== c.team) continue;
      if (Math.hypot(c.ph.x - s.x, c.ph.z - s.z) <= 6 && Math.abs(c.ph.y - s.y) < 5) return true;
    }
    return false;
  }
  canBuy(c: Combatant) { return c.alive && this.phase !== 'over' && this.shopNear(c) && this.rules.shopOpen(c); }
  buy(pid: number, item: string): { ok: boolean; msg: string } {
    const c = this.byPid.get(pid);
    const fail = (msg: string) => { return { ok: false, msg }; };
    if (!c || !c.alive) return fail('Şu an satın alma yapamazsınız.');
    if (!this.shopNear(c)) return fail('Mağaza alanında değilsiniz.');
    if (!this.rules.shopOpen(c)) return fail('Mağaza şu an kapalı (düşmanlar yakında).');
    if (typeof item !== 'string') return fail('Geçersiz ürün.');
    let price = 0;
    if (item.startsWith('w:')) {
      const w = WEAPONS[item.slice(2)];
      if (!w || w.cls === 'knife') return fail('Geçersiz silah.');
      if (c.inv[w.slot - 1]?.wid === w.id) return fail('Bu silaha zaten sahipsiniz.');
      price = w.price === 0 ? 100 : w.price;
      if (c.credits < price) return fail('Yeterli krediniz yok.');
      c.credits -= price;
      c.inv[w.slot - 1] = { wid: w.id, mag: w.mag, res: w.reserve };
      c.slot = w.slot - 1; c.reloadEnd = 0; c.equipEnd = this.now + w.equip; c.nextFire = Math.max(c.nextFire, c.equipEnd);
      return { ok: true, msg: `${w.name} satın alındı.` };
    }
    if (item === 'ammo') {
      price = BUY.ammo.price;
      if (!c.inv.some((i) => i && i.wid !== 'knife' && i.res < WEAPONS[i.wid].reserve)) return fail('Cephaneniz zaten dolu.');
      if (c.credits < price) return fail('Yeterli krediniz yok.');
      c.credits -= price; for (const i of c.inv) if (i) i.res = WEAPONS[i.wid].reserve;
      return { ok: true, msg: 'Cephane yenilendi.' };
    }
    if (item === 'armor') {
      price = BUY.armor.price;
      if (c.armor >= PLAYER.maxArmor) return fail('Zırhınız zaten dolu.');
      if (c.credits < price) return fail('Yeterli krediniz yok.');
      c.credits -= price; c.armor = PLAYER.maxArmor; return { ok: true, msg: 'Zırh yeleği giyildi.' };
    }
    if (item === 'medkit') {
      price = BUY.medkit.price;
      if (c.hp >= PLAYER.maxHp) return fail('Canınız zaten dolu.');
      if (c.credits < price) return fail('Yeterli krediniz yok.');
      c.credits -= price; c.hp = Math.min(PLAYER.maxHp, c.hp + 50); return { ok: true, msg: 'İlk yardım uygulandı (+50 can).' };
    }
    if (item === 'repair') {
      price = BUY.repair.price;
      const r = this.rules.repairFlag(400);
      if (r === null) return fail('Bu modda bayrak onarımı yok.');
      if (!r) return fail('Bayrak zaten tam can.');
      if (c.credits < price) return fail('Yeterli krediniz yok.');
      this.rules.repairFlag(400, true); c.credits -= price; c.obj++;
      return { ok: true, msg: 'Bayrak onarıldı (+400).' };
    }
    return fail('Bilinmeyen ürün.');
  }
  botBuy(c: Combatant) {
    if (!this.canBuy(c)) return;
    const prefs = ['m4a1', 'akm', 'aug', 'scar', 'mp5', 'ump', 'pump', 'p250'];
    if (!c.inv[0]) for (const id of prefs) { const w = WEAPONS[id]; if (c.credits >= w.price + (this.mode === 'zombie' ? 0 : 0)) { this.buy(c.pid, 'w:' + id); break; } }
    if (c.armor < 50 && c.credits >= BUY.armor.price + 200) this.buy(c.pid, 'armor');
  }

  // ---------------------------------------------------------------- yardımcılar
  alive(team?: number) { return this.players.filter((p) => p.alive && (team === undefined || p.team === team)); }
  humansAlive() { return this.players.filter((p) => !p.bot && p.connected && p.alive); }
  finish(winner: 0 | 1 | null, headline: string, detail: string) {
    if (this.phase === 'over') return;
    this.phase = 'over';
    this.results = {
      mode: this.mode, winner, coop: !MODES[this.mode].pvp, headline, detail, scores: [this.scores[0], this.scores[1]], durationMs: this.now - this.startedAt,
      rows: this.players.map((p) => ({ pid: p.pid, name: p.name, team: p.team, bot: p.bot, k: p.k, d: p.d, a: p.a, caps: p.caps, obj: p.obj, cr: p.earned })),
    };
    this.emit({ k: 'sfx', id: 'end' });
  }

  // ---------------------------------------------------------------- anlık görüntü
  /** Düşman görünürlüğü: yalnızca takımdan biri görüş hattına sahipse düşman konumu istemciye gönderilir. */
  vis: [Map<number, number>, Map<number, number>] = [new Map(), new Map()];
  private updateVis() {
    if (!MODES[this.mode].pvp) return;
    for (const e of this.players) {
      if (!e.alive) continue;
      const t = 1 - e.team;
      for (const p of this.players) {
        if (!p.alive || p.team !== t) continue;
        if (Math.hypot(p.ph.x - e.ph.x, p.ph.z - e.ph.z) > 140) continue;
        if (hasLOS(this.world, p.ph.x, p.ph.y + 1.6, p.ph.z, e.ph.x, e.ph.y + 1.2, e.ph.z, this.barrierBoxes())) { this.vis[t].set(e.pid, this.now + 800); break; }
      }
    }
  }
  entSnaps(team = -1): EntSnap[] {
    const pvp = MODES[this.mode].pvp;
    return this.players.filter((p) => !pvp || team < 0 || p.team === team || (this.vis[team].get(p.pid) ?? 0) > this.now).map((p) => {
      const w = this.wd(p);
      let fl = 0;
      if (p.alive) fl |= F_ALIVE; if (p.ph.c) fl |= F_CROUCH; if (p.reloadEnd > 0) fl |= F_RELOAD; if (p.carrying >= 0) fl |= F_CARRY;
      if (this.now < p.protUntil) fl |= F_PROT; if (p.bot) fl |= F_BOT; if (p.ads) fl |= F_ADS; if (p.ph.g) fl |= F_GROUND; if (!p.bot && !p.connected) fl |= F_OFFLINE;
      return { id: p.pid, tm: p.team, x: r2(p.ph.x), y: r2(p.ph.y), z: r2(p.ph.z), yw: Math.round(p.yaw * 1000) / 1000, pt: Math.round(p.pitch * 1000) / 1000, hp: Math.ceil(p.hp), fl, w: WID[w.id], sp: r2(p.spd) };
    });
  }
  zSnaps(): ZSnap[] {
    return this.zombies.map((z) => ({ id: z.id, ty: z.ty, x: r2(z.ph.x), y: r2(z.ph.y), z: r2(z.ph.z), yw: Math.round(z.yaw * 100) / 100, hp: Math.ceil(z.hp), at: this.now < z.atkAnim ? 1 : 0 }));
  }
  private cache: { tick: number; ents: [EntSnap[], EntSnap[]]; zs: ZSnap[]; obj: Record<string, unknown> } | null = null;
  snapshot(pid: number): Snapshot | null {
    const c = this.byPid.get(pid); if (!c) return null;
    if (!this.cache || this.cache.tick !== this.tickN) this.cache = { tick: this.tickN, ents: [this.entSnaps(0), this.entSnaps(1)], zs: this.zSnaps(), obj: this.rules.obj() };
    const inv = c.inv.map((i) => (i ? ([WID[i.wid], i.mag, i.res] as [number, number, number]) : null));
    const me: MeSnap = {
      x: r2(c.ph.x), y: r2(c.ph.y), z: r2(c.ph.z), vx: r2(c.ph.vx), vy: r2(c.ph.vy), vz: r2(c.ph.vz), g: c.ph.g, c: c.ph.c,
      hp: Math.ceil(c.hp), ar: Math.ceil(c.armor), cr: c.credits, slot: c.slot, alive: c.alive, resp: c.alive ? 0 : Math.max(0, c.respawnAt - this.now),
      rl: c.reloadEnd > 0 ? c.reloadEnd - this.now : 0, inv, buy: this.canBuy(c), shop: this.shopNear(c) ? 1 : 0, prot: this.now < c.protUntil, spd: r2(c.spd),
    };
    const tl = this.rules.timeLeft();
    return { t: this.now, ack: c.ack, ph: this.phase, tl, pl: this.phaseLen, ents: this.cache.ents[c.team === 1 ? 1 : 0], zs: this.cache.zs, me, sc: this.scores, obj: this.cache.obj, bar: this.barrierActive, ot: this.overtime };
  }
  board(): BoardRow[] {
    return this.players.map((p) => ({ id: p.pid, name: p.name, tm: p.team, bot: p.bot, k: p.k, d: p.d, a: p.a, caps: p.caps, obj: p.obj, cr: p.earned, off: !p.bot && !p.connected }));
  }
  humanCount() { return this.players.filter((p) => !p.bot).length; }
}

export { LIMITS };
