// Paylaşılan hareket ve ışın simülasyonu. Sunucu kesin sonucu verir, istemci aynı kodla tahmin yapar.
import { B_CROUCH, B_JUMP, B_SPRINT, MAP_LIMIT, PLAYER, TICK_MS, WATER_LEVEL } from './config';
import type { Box, World } from './world';
import type { PhysState } from './types';

export const DT = TICK_MS / 1000;
export const wrapAngle = (a: number) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
export const dist2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);
export function dirFromAngles(yaw: number, pitch: number): [number, number, number] {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}
export const newPhys = (x: number, y: number, z: number): PhysState => ({ x, y, z, vx: 0, vy: 0, vz: 0, g: true, c: false });

export interface StepOpts { speedMul: number; speed?: number; barriers: Box[] | null }
const tmp: Box[] = [];

function blockedAt(w: World, x: number, y: number, z: number, h: number, barriers: Box[] | null, r = PLAYER.radius): boolean {
  w.nearBoxes(x, z, r, tmp);
  for (const b of tmp) {
    if (b.y1 <= y + PLAYER.step || b.y0 >= y + h) continue;
    const dx = Math.max(b.x0 - x, 0, x - b.x1), dz = Math.max(b.z0 - z, 0, z - b.z1);
    if (dx * dx + dz * dz < r * r) return true;
  }
  if (barriers) for (const b of barriers) {
    const dx = Math.max(b.x0 - x, 0, x - b.x1), dz = Math.max(b.z0 - z, 0, z - b.z1);
    if (dx * dx + dz * dz < r * r && y < b.y1 && y + h > b.y0) return true;
  }
  return false;
}

export function groundAt(w: World, x: number, y: number, z: number): number {
  let g = w.heightAt(x, z);
  w.nearBoxes(x, z, 0.4, tmp);
  for (const b of tmp) {
    if (b.y1 > y + PLAYER.step + 0.001) continue;
    const dx = Math.max(b.x0 - x, 0, x - b.x1), dz = Math.max(b.z0 - z, 0, z - b.z1);
    if (dx * dx + dz * dz < 0.28 * 0.28 && b.y1 > g) g = b.y1;
  }
  return g;
}

export function stepPlayer(w: World, s: PhysState, cmd: { f: number; r: number; y: number; b: number }, o: StepOpts): void {
  const wantCrouch = (cmd.b & B_CROUCH) !== 0;
  if (s.c && !wantCrouch) { if (!blockedAt(w, s.x, s.y, s.z, PLAYER.height, o.barriers)) s.c = false; } else s.c = wantCrouch;
  const h = s.c ? PLAYER.crouchHeight : PLAYER.height;
  const inWater = s.g && w.heightAt(s.x, s.z) < WATER_LEVEL - 0.25 && s.y < WATER_LEVEL + 0.1;

  let f = cmd.f, r = cmd.r;
  const l = Math.hypot(f, r);
  if (l > 1) { f /= l; r /= l; }
  let speed = o.speed ?? (s.c ? PLAYER.crouch : (cmd.b & B_SPRINT) && f > 0 ? PLAYER.sprint : PLAYER.walk);
  speed *= o.speedMul * (inWater ? 0.6 : 1);
  const sn = Math.sin(cmd.y), cs = Math.cos(cmd.y);
  const wx = (-sn * f + cs * r) * speed, wz = (-cs * f - sn * r) * speed;
  const k = Math.min(1, (s.g ? 14 : 2.4) * DT);
  s.vx += (wx - s.vx) * k; s.vz += (wz - s.vz) * k;

  // yatay hareket (eksen ayrımlı, kayarak)
  const mv = (dx: number, dz: number) => {
    const nx = s.x + dx, nz = s.z + dz;
    if (Math.abs(nx) > MAP_LIMIT || Math.abs(nz) > MAP_LIMIT) return false;
    if (blockedAt(w, nx, s.y, nz, h, o.barriers)) return false;
    if (groundAt(w, nx, s.y, nz) > s.y + PLAYER.step + 0.001) return false;
    s.x = nx; s.z = nz; return true;
  };
  if (!mv(s.vx * DT, 0)) s.vx = 0;
  if (!mv(0, s.vz * DT)) s.vz = 0;

  // dikey hareket
  if ((cmd.b & B_JUMP) && s.g && !s.c) { s.vy = PLAYER.jump * (inWater ? 0.6 : 1); s.g = false; }
  s.vy -= PLAYER.gravity * DT;
  let ny = s.y + s.vy * DT;
  const ground = groundAt(w, s.x, s.y, s.z);
  if (s.vy > 0) {
    w.nearBoxes(s.x, s.z, PLAYER.radius, tmp);
    for (const b of tmp) {
      if (b.y0 < s.y + h - 0.01) continue;
      const dx = Math.max(b.x0 - s.x, 0, s.x - b.x1), dz = Math.max(b.z0 - s.z, 0, s.z - b.z1);
      if (dx * dx + dz * dz < PLAYER.radius * PLAYER.radius && b.y0 < ny + h) { ny = b.y0 - h; s.vy = 0; }
    }
  }
  if (s.vy <= 0 && ny <= ground) { s.y = ground; s.vy = 0; s.g = true; }
  else if (s.g && s.vy <= 0 && s.y - ground <= 0.4 && s.y + s.vy * DT <= ground + 0.4) { s.y = ground; s.vy = 0; s.g = true; }
  else { s.y = ny; s.g = false; }
}

// ---------- ışın / çizgi testleri ----------
export interface RayResult { dist: number; kind: 'none' | 'box' | 'terrain' | 'barrier'; mat?: string; pens: number[] }

export function raycastWorld(w: World, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxD: number, barriers: Box[] | null, pen: number): RayResult {
  const stamp = ++w.stampCounter.v;
  const cand: Box[] = [];
  const hz = Math.hypot(dx, dz);
  for (let t = 0; t <= maxD + 6; t += 6) {
    const px = ox + dx * Math.min(t, maxD), pz = oz + dz * Math.min(t, maxD);
    const cx = Math.floor((px + 400) / 16), cz = Math.floor((pz + 400) / 16);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      if (hz < 0.001 && (i || j)) continue;
      for (const b of w.gridBoxes(cx + i, cz + j)) if (b.stamp !== stamp) { b.stamp = stamp; cand.push(b); }
    }
  }
  const hits: { t: number; b: Box; bar: boolean }[] = [];
  const test = (b: Box, bar: boolean) => {
    let t0 = 0, t1 = maxD;
    const o = [ox, oy, oz], d = [dx, dy, dz], lo = [b.x0, b.y0, b.z0], hi = [b.x1, b.y1, b.z1];
    for (let a = 0; a < 3; a++) {
      if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo[a] || o[a] > hi[a]) return; }
      else {
        let ta = (lo[a] - o[a]) / d[a], tb = (hi[a] - o[a]) / d[a];
        if (ta > tb) { const q = ta; ta = tb; tb = q; }
        if (ta > t0) t0 = ta; if (tb < t1) t1 = tb;
        if (t0 > t1) return;
      }
    }
    hits.push({ t: t0, b, bar });
  };
  for (const b of cand) test(b, false);
  if (barriers) for (const b of barriers) test(b, true);
  hits.sort((a, b) => a.t - b.t);
  const pens: number[] = [];
  let left = pen, block = maxD, kind: RayResult['kind'] = 'none', mat: string | undefined;
  for (const h of hits) {
    if (!h.bar && h.b.thin && left > 0) { left--; pens.push(h.t); continue; }
    block = h.t; kind = h.bar ? 'barrier' : 'box'; mat = h.b.mat; break;
  }
  // arazi
  let lastT = 0;
  for (let t = 0.5; t <= block + 2; t += 2) {
    const tt = Math.min(t, block);
    if (oy + dy * tt < w.heightAt(ox + dx * tt, oz + dz * tt)) {
      let a = lastT, b = tt;
      for (let i = 0; i < 6; i++) { const m = (a + b) / 2; if (oy + dy * m < w.heightAt(ox + dx * m, oz + dz * m)) b = m; else a = m; }
      block = b; kind = 'terrain'; mat = 'dirt'; break;
    }
    lastT = tt;
    if (tt >= block) break;
  }
  return { dist: block, kind, mat, pens: pens.filter((p) => p < block) };
}

export function hasLOS(w: World, ax: number, ay: number, az: number, bx: number, by: number, bz: number, barriers: Box[] | null): boolean {
  const dx = bx - ax, dy = by - ay, dz = bz - az, d = Math.hypot(dx, dy, dz);
  if (d < 0.01) return true;
  return raycastWorld(w, ax, ay, az, dx / d, dy / d, dz / d, d - 0.05, barriers, 0).kind === 'none';
}

/** Işın - dikey silindir (gövde). Döner: mesafe veya -1 */
export function rayCylinder(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, cx: number, cz: number, y0: number, y1: number, r: number): number {
  const ex = ox - cx, ez = oz - cz;
  const a = dx * dx + dz * dz;
  let tEnter = 0, tExit = 1e9;
  if (a < 1e-9) { if (ex * ex + ez * ez > r * r) return -1; }
  else {
    const b = ex * dx + ez * dz, c = ex * ex + ez * ez - r * r, disc = b * b - a * c;
    if (disc < 0) return -1;
    const sq = Math.sqrt(disc);
    tEnter = (-b - sq) / a; tExit = (-b + sq) / a;
  }
  if (Math.abs(dy) < 1e-9) { if (oy < y0 || oy > y1) return -1; }
  else {
    let t0 = (y0 - oy) / dy, t1 = (y1 - oy) / dy;
    if (t0 > t1) { const q = t0; t0 = t1; t1 = q; }
    tEnter = Math.max(tEnter, t0); tExit = Math.min(tExit, t1);
  }
  if (tEnter > tExit || tExit < 0) return -1;
  return Math.max(tEnter, 0);
}
export function raySphere(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, cx: number, cy: number, cz: number, r: number): number {
  const ex = ox - cx, ey = oy - cy, ez = oz - cz;
  const b = ex * dx + ey * dy + ez * dz, c = ex * ex + ey * ey + ez * ez - r * r;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : c < 0 ? 0 : -1;
}
