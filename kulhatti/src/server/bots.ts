// Sunucu taraflı bot yapay zekâsı. Botlar insanlarla aynı komut paketini üretir (aynı hareket/silah/hasar kuralları).
import { B_ADS, B_FIRE, B_FIREPRESS, B_RELOAD, B_SPRINT, B_USE, TICK_MS, WEAPONS, ZOMBIE_TYPES } from '../shared/config';
import { hasLOS, wrapAngle } from '../shared/sim';
import type { Cmd } from '../shared/types';
import type { Combatant, Match } from './match';

export interface BotState {
  path: [number, number][]; pi: number; pathAt: number; gx: number; gz: number; goalAt: number; goal: { x: number; z: number; r: number; use?: boolean; hold?: boolean; aggressive?: boolean } | null;
  tKind: 0 | 1 | 2; tId: number; seenAt: number; reactAt: number; lastX: number; lastZ: number;
  burstUntil: number; pauseUntil: number; strafeDir: number; strafeUntil: number; advance: boolean; advAt: number;
  px: number; pz: number; stuckAt: number; jumpUntil: number; routeI: number; routeDir: number;
  yaw: number; pitch: number; errY: number; errP: number; errAt: number; seq: number; senseAt: number; useToggle: boolean; wanderAt: number; wx: number; wz: number; headAim: boolean;
}

function newState(c: Combatant): BotState {
  return {
    path: [], pi: 0, pathAt: 0, gx: 0, gz: 0, goalAt: 0, goal: null, tKind: 0, tId: 0, seenAt: -9999, reactAt: 0, lastX: 0, lastZ: 0, burstUntil: 0, pauseUntil: 0,
    strafeDir: 1, strafeUntil: 0, advance: true, advAt: 0, px: c.ph.x, pz: c.ph.z, stuckAt: 0, jumpUntil: 0, routeI: 0, routeDir: 1, yaw: c.yaw, pitch: 0,
    errY: 0, errP: 0, errAt: 0, seq: 0, senseAt: 0, useToggle: false, wanderAt: 0, wx: c.ph.x, wz: c.ph.z, headAim: false,
  };
}

const DT = TICK_MS / 1000;
const rad = Math.PI / 180;
const gauss = (m: Match) => (m.rng() + m.rng() + m.rng() - 1.5) / 0.75;

export function botThink(m: Match, c: Combatant): Cmd {
  const ai = (c.ai ??= newState(c));
  const now = m.now, diff = m.diff;
  const w = m.wd(c);
  const eyeY = c.ph.y + (c.ph.c ? 1.2 : 1.62);
  let b = 0, wsel = 0;

  // ---- hazırlık evresi: yerinde bekle
  if (m.phase === 'prep') {
    return { s: ++ai.seq, f: 0, r: 0, y: c.yaw, p: 0, b: 0, w: 0, rt: now };
  }

  // ---- algı (200 ms'de bir)
  if (now >= ai.senseAt) {
    ai.senseAt = now + 200;
    let best = 0, bk: 0 | 1 | 2 = 0, bid = 0, bx = 0, bz = 0;
    const fx = -Math.sin(ai.yaw), fz = -Math.cos(ai.yaw);
    const view = diff.view;
    const consider = (kind: 1 | 2, id: number, x: number, y: number, z: number, h: number) => {
      const dx = x - c.ph.x, dz = z - c.ph.z, d = Math.hypot(dx, dz);
      if (d > view * (kind === 2 ? 0.8 : 1) || d < 0.01) return;
      const dot = (dx * fx + dz * fz) / d;
      if (d > 7 && dot < 0.35) return; // görüş açısı
      if (!hasLOS(m.world, c.ph.x, eyeY, c.ph.z, x, y + h * 0.6, z, m.barrierBoxes())) return;
      const score = 1 / (d + 1) + (kind === 1 && id === ai.tId && ai.tKind === 1 ? 0.02 : 0);
      if (score > best) { best = score; bk = kind; bid = id; bx = x; bz = z; }
    };
    for (const p of m.players) if (p.alive && p.team !== c.team && now >= p.protUntil) consider(1, p.pid, p.ph.x, p.ph.y, p.ph.z, p.ph.c ? 1.3 : 1.8);
    for (const z of m.zombies) consider(2, z.id, z.ph.x, z.ph.y, z.ph.z, ZOMBIE_TYPES[z.ty].h);
    if (bk) {
      if (ai.tKind !== bk || ai.tId !== bid) { ai.reactAt = now + diff.reactMs * (0.7 + m.rng() * 0.6); ai.errAt = 0; ai.headAim = m.rng() < 0.18 * diff.accuracy; }
      ai.tKind = bk; ai.tId = bid; ai.seenAt = now; ai.lastX = bx; ai.lastZ = bz;
    } else if (now - ai.seenAt > 1800) { ai.tKind = 0; }
  }
  // ---- hedef çözümü
  let tx = 0, ty = 0, tz = 0, tvis = false, tvx = 0, tvz = 0;
  if (ai.tKind === 1) { const t = m.byPid.get(ai.tId); if (t && t.alive) { tx = t.ph.x; ty = t.ph.y + (ai.headAim ? 1.55 : 1.15); tz = t.ph.z; tvx = t.ph.vx; tvz = t.ph.vz; tvis = now - ai.seenAt < 400; } else ai.tKind = 0; }
  else if (ai.tKind === 2) { const t = m.zombies.find((z) => z.id === ai.tId); if (t) { tx = t.ph.x; ty = t.ph.y + ZOMBIE_TYPES[t.ty].h * (ai.headAim ? 0.9 : 0.6); tz = t.ph.z; tvx = t.ph.vx; tvz = t.ph.vz; tvis = now - ai.seenAt < 400; } else ai.tKind = 0; }
  const engaged = ai.tKind !== 0 && tvis;
  const tdist = engaged ? Math.hypot(tx - c.ph.x, tz - c.ph.z) : 999;

  // ---- hedef (görev) belirle
  if (now >= ai.goalAt) { ai.goalAt = now + 400; ai.goal = m.rules.botGoal(c); }
  const goal = ai.goal ?? { x: c.ph.x, z: c.ph.z, r: 4 };
  let gx = goal.x, gz = goal.z;
  const hpLow = c.hp < 30 && engaged && diff.aggression < 0.8 && !goal.aggressive;
  if (hpLow) { const dx = c.ph.x - tx, dz = c.ph.z - tz, l = Math.hypot(dx, dz) || 1; gx = c.ph.x + (dx / l) * 25; gz = c.ph.z + (dz / l) * 25; }
  const gd = Math.hypot(gx - c.ph.x, gz - c.ph.z);
  const arrived = gd <= goal.r && !hpLow;

  // hold: varış noktasının çevresinde küçük gezintiler
  if (arrived && goal.hold) {
    if (now >= ai.wanderAt) { ai.wanderAt = now + 2500 + m.rng() * 3500; const a = m.rng() * 6.28, d = m.rng() * goal.r * 0.9; ai.wx = goal.x + Math.cos(a) * d; ai.wz = goal.z + Math.sin(a) * d; }
    gx = ai.wx; gz = ai.wz;
  }

  // ---- yol
  const moveGoalChanged = Math.hypot(gx - ai.gx, gz - ai.gz) > 12;
  if ((now >= ai.pathAt || moveGoalChanged) && gd > 3 && !(arrived && !goal.hold)) {
    ai.path = m.nav.path(c.ph.x, c.ph.z, gx, gz); ai.pi = 0; ai.gx = gx; ai.gz = gz; ai.pathAt = now + 2500 + (c.pid % 5) * 120;
  }
  let wx = gx, wz = gz;
  if (ai.path.length) {
    while (ai.pi < ai.path.length - 1 && Math.hypot(ai.path[ai.pi][0] - c.ph.x, ai.path[ai.pi][1] - c.ph.z) < 2.2) ai.pi++;
    [wx, wz] = ai.path[ai.pi];
  }
  const wantMove = !(arrived && !goal.hold) && Math.hypot(gx - c.ph.x, gz - c.ph.z) > (arrived ? 1.5 : 1.0);

  // ---- ilerle / siperden çatış karar
  if (now >= ai.advAt) { ai.advAt = now + 1200 + m.rng() * 1200; ai.advance = m.rng() < diff.aggression * (tdist < 12 ? 0.5 : 1); ai.strafeDir = m.rng() < 0.5 ? -1 : 1; }

  // ---- bakış açısı hedefi
  let wantYaw = ai.yaw, wantPitch = 0;
  if (engaged) {
    if (now >= ai.errAt) { ai.errAt = now + 350; const spd = Math.min(1.5, Math.hypot(tvx, tvz) / 5); ai.errY = gauss(m) * diff.aimErr * rad * (1 + spd * 0.7); ai.errP = gauss(m) * diff.aimErr * 0.6 * rad; }
    const dx = tx - c.ph.x, dz = tz - c.ph.z, dy = ty - eyeY;
    wantYaw = Math.atan2(-dx, -dz) + ai.errY;
    wantPitch = Math.atan2(dy, Math.hypot(dx, dz)) + ai.errP;
  } else if (wantMove) {
    const dx = wx - c.ph.x, dz = wz - c.ph.z;
    wantYaw = Math.atan2(-dx, -dz);
  } else if (ai.tKind === 0 && now - ai.seenAt < 2500 && ai.lastX) {
    wantYaw = Math.atan2(-(ai.lastX - c.ph.x), -(ai.lastZ - c.ph.z));
  }
  const turn = diff.turn * rad * DT;
  const dyaw = wrapAngle(wantYaw - ai.yaw);
  ai.yaw = wrapAngle(ai.yaw + Math.max(-turn, Math.min(turn, dyaw)));
  ai.pitch += Math.max(-turn, Math.min(turn, wantPitch - ai.pitch));
  ai.pitch = Math.max(-1.2, Math.min(1.2, ai.pitch));

  // ---- hareket komutu
  let mx = 0, mz = 0;
  if (wantMove || (engaged && ai.advance && !arrived)) { const dx = wx - c.ph.x, dz = wz - c.ph.z, l = Math.hypot(dx, dz) || 1; mx = dx / l; mz = dz / l; }
  if (engaged) {
    // hedefe dik yönde yan adım
    if (!ai.advance || arrived || tdist < 20) {
      const dx = tx - c.ph.x, dz = tz - c.ph.z, l = Math.hypot(dx, dz) || 1;
      const sx = (-dz / l) * ai.strafeDir, sz = (dx / l) * ai.strafeDir;
      if (!ai.advance && !arrived) { mx = mx * 0.2 + sx * 0.8; mz = mz * 0.2 + sz * 0.8; }
      else if (arrived || !wantMove) { mx = sx; mz = sz; }
      if (w.cls === 'sniper') { mx = 0; mz = 0; }
    }
    if (hpLow) { mx = (c.ph.x - tx); mz = (c.ph.z - tz); const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l; }
  }
  if (now < ai.strafeUntil) { const l = Math.hypot(mx, mz) || 1; const nx = (-mz / l) * ai.strafeDir, nz = (mx / l) * ai.strafeDir; mx = nx; mz = nz; }
  const fx = -Math.sin(ai.yaw), fz = -Math.cos(ai.yaw), rx = Math.cos(ai.yaw), rz = -Math.sin(ai.yaw);
  let f = mx * fx + mz * fz, r = mx * rx + mz * rz;
  const sp = Math.hypot(f, r); if (sp > 1) { f /= sp; r /= sp; }
  if (!engaged && wantMove && gd > 18) b |= B_SPRINT;

  // ---- sıkışma
  if (now >= ai.stuckAt) {
    ai.stuckAt = now + 1000;
    if ((Math.abs(f) + Math.abs(r)) > 0.3 && Math.hypot(c.ph.x - ai.px, c.ph.z - ai.pz) < 0.6) { ai.jumpUntil = now + 400; ai.strafeUntil = now + 700; ai.strafeDir = m.rng() < 0.5 ? -1 : 1; ai.pathAt = 0; }
    ai.px = c.ph.x; ai.pz = c.ph.z;
  }
  if (now < ai.jumpUntil) b |= 8;

  // ---- silah ve atış
  const inv = c.inv[c.slot]!;
  if (c.inv[0] && c.slot !== 0 && (inv.mag > 0 || inv.res > 0)) wsel = 1;
  else if (inv.mag === 0 && inv.res === 0 && c.slot !== 1) wsel = 2;
  if (w.cls !== 'knife' && (inv.mag === 0 || (inv.mag < w.mag * 0.3 && !engaged)) && inv.res > 0) b |= B_RELOAD;
  if (engaged && now >= ai.reactAt && w.cls !== 'knife') {
    const aimErr = Math.abs(wrapAngle(wantYaw - ai.yaw)) + Math.abs(wantPitch - ai.pitch);
    const maxRange = Math.min(w.range * 1.1, diff.view);
    if (tdist < maxRange && aimErr < (3 + 40 / Math.max(8, tdist)) * rad && inv.mag > 0 && c.reloadEnd === 0) {
      if (w.cls === 'sniper' || w.cls === 'pistol' || w.cls === 'shotgun') {
        if (now >= ai.pauseUntil) { b |= B_FIRE | B_FIREPRESS; ai.pauseUntil = now + 60000 / w.rpm + 150 + m.rng() * 350 / diff.accuracy; }
        if (w.cls === 'sniper') b |= B_ADS;
      } else {
        if (now >= ai.burstUntil && now >= ai.pauseUntil) { ai.burstUntil = now + 250 + m.rng() * 450 * diff.accuracy; ai.pauseUntil = ai.burstUntil + 160 + m.rng() * 300; b |= B_FIREPRESS; }
        if (now < ai.burstUntil) b |= B_FIRE;
        if (tdist > 25 && w.cls !== 'smg') b |= B_ADS;
      }
    }
  } else if (engaged && w.cls === 'knife' && tdist < 2.2) { b |= B_FIRE | B_FIREPRESS; }

  // ---- etkileşim (bayrak al/ver)
  if (goal.use && arrived || (goal.use && gd < goal.r + 1.2)) { ai.useToggle = !ai.useToggle; if (ai.useToggle) b |= B_USE; }

  return { s: ++ai.seq, f, r, y: ai.yaw, p: ai.pitch, b, w: wsel, rt: now };
}

void WEAPONS;
