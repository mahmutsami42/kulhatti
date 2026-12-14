// Kül Hattı — Varda Bölgesi: deterministik, paylaşılan 800 m x 800 m harita.
// Hem sunucu (çarpışma / mermi engelleme) hem istemci (görsel) aynı üreticiyi kullanır.
import { MAP_HALF, WATER_LEVEL } from './config';

export type Mat = 'concrete' | 'brick' | 'wood' | 'metal' | 'roof' | 'plaster' | 'asphalt' | 'cRed' | 'cBlue' | 'cGreen' | 'cYellow' | 'sand' | 'rust' | 'glass';
export interface Box { hide?: boolean; id: number; x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; mat: Mat; thin: boolean; stamp: number }
export interface Spot { x: number; z: number; y: number; yaw: number }
export interface Tree { x: number; y: number; z: number; s: number; k: number }
export interface Rock { x: number; y: number; z: number; sx: number; sy: number; sz: number; r: number }
export interface Prop { t: string; x: number; y: number; z: number; s: number; r: number }
export interface Sign { x: number; y: number; z: number; r: number; text: string; w: number; h: number }
export interface Place { id: string; name: string; x: number; z: number; r: number }
export interface Zone { id: string; name: string; x: number; z: number; r: number }
export interface Shop { id: string; x: number; z: number; y: number; team: number; modes: string[] }

export interface World {
  seed: number;
  N: number;
  cell: number;
  heights: Float32Array;
  heightAt(x: number, z: number): number;
  boxes: Box[];
  decor: Box[];
  trees: Tree[];
  rocks: Rock[];
  props: Prop[];
  signs: Sign[];
  logs: { id: number; x: number; y: number; z: number }[];
  roads: { pts: [number, number][]; w: number }[];
  roadDist(x: number, z: number): number;
  riverX(z: number): number;
  places: Place[];
  baseSpawns: [Spot[], Spot[]];
  fwdSpawns: [Spot[], Spot[]];
  flags: [Spot, Spot];
  shops: Shop[];
  domZones: Zone[];
  kothZones: Zone[];
  raid: { relay: Zone; staging: [Spot[], Spot[]]; defend: Spot[] };
  zombie: { flag: Spot; spawns: Spot[]; ring: Spot[]; gates: Box[]; shop: Spot };
  pvpBarrier: Box[];
  raidBarrier: Box[];
  gridBoxes(cx: number, cz: number): Box[];
  nearBoxes(x: number, z: number, r: number, out: Box[]): Box[];
  isFree(x: number, z: number, r: number, y?: number): boolean;
  stampCounter: { v: number };
}

export function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function hash2(ix: number, iz: number, seed: number) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, z: number, seed: number) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sz);
}
const fbm = (x: number, z: number, s: number) => vnoise(x, z, s) * 0.55 + vnoise(x * 2, z * 2, s + 7) * 0.28 + vnoise(x * 4, z * 4, s + 13) * 0.17;

export const riverX = (z: number) => 95 + 14 * Math.sin(z * 0.02) + 6 * Math.sin(z * 0.047 + 1);

interface Plateau { x: number; z: number; r: number; h: number }
const PLATEAUS: Plateau[] = [
  { x: 0, z: 300, r: 80, h: 3 }, { x: 0, z: -300, r: 80, h: 3 },
  { x: -170, z: 0, r: 100, h: 3 }, { x: 0, z: 0, r: 55, h: 3 },
  { x: 180, z: 0, r: 90, h: 3 }, { x: 325, z: 0, r: 75, h: 4.5 },
  { x: -230, z: 270, r: 40, h: 3 },
];
const HILL = { x: -315, z: 0 };
interface Strip { x0: number; x1: number; z0: number; z1: number; h: number }
const STRIPS: Strip[] = [
  { x0: -250, x1: 300, z0: -7, z1: 7, h: 3 },
  { x0: 55, x1: 150, z0: 9, z1: 25, h: 3 }, { x0: 55, x1: 150, z0: -25, z1: -9, h: 3 },
  { x0: 55, x1: 135, z0: 134, z1: 146, h: 3 }, { x0: 55, x1: 135, z0: -146, z1: -134, h: 3 },
];

function rawHeight(x: number, z: number, seed: number) {
  const zz = Math.sqrt(z * z + 900) - 30;
  let h = 3.5 + (fbm(x * 0.007, zz * 0.007, seed) - 0.5) * 9;
  const hd = Math.hypot(x - HILL.x, z - HILL.z);
  h += 44 * Math.exp(-((hd / 82) * (hd / 82)));
  h = lerp(h, 47, 1 - smooth(12, 26, hd));
  for (const p of PLATEAUS) {
    const d = Math.hypot(x - p.x, z - p.z);
    h = lerp(h, p.h, 1 - smooth(p.r, p.r * 1.5, d));
  }
  for (const s of STRIPS) {
    const dx = Math.max(s.x0 - x, 0, x - s.x1), dz = Math.max(s.z0 - z, 0, z - s.z1);
    h = lerp(h, s.h, 1 - smooth(0, 14, Math.hypot(dx, dz)));
  }
  const dx = Math.abs(x - riverX(z));
  h = lerp(h, -1.6, 1 - smooth(4.5, 12.5, dx));
  return h;
}

type Op = { c: number; w: number; b: number; t: number };
type Side = 'N' | 'S' | 'E' | 'W';

export function buildWorld(seed = 20440): World {
  const rng = mulberry32(seed);
  const N = 201, cell = 4;
  const heights = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) heights[j * N + i] = rawHeight(-MAP_HALF + i * cell, -MAP_HALF + j * cell, seed);
  const heightAt = (x: number, z: number) => {
    const fx = clamp((x + MAP_HALF) / cell, 0, N - 1.001), fz = clamp((z + MAP_HALF) / cell, 0, N - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const a = heights[j * N + i], b = heights[j * N + i + 1], c = heights[(j + 1) * N + i], d = heights[(j + 1) * N + i + 1];
    return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
  };

  // ----- çarpışma ızgarası
  const GC = 16, GN = Math.ceil((MAP_HALF * 2) / GC);
  const grid: Box[][] = Array.from({ length: GN * GN }, () => []);
  const boxes: Box[] = [];
  const decor: Box[] = [];
  const cellOf = (v: number) => clamp(Math.floor((v + MAP_HALF) / GC), 0, GN - 1);
  const add = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: Mat, thin?: boolean) => {
    const b: Box = { id: boxes.length, x0: Math.min(x0, x1), y0: Math.min(y0, y1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), y1: Math.max(y0, y1), z1: Math.max(z0, z1), mat, thin: thin ?? (mat === 'wood' || mat === 'glass'), stamp: 0 };
    boxes.push(b);
    for (let cz = cellOf(b.z0); cz <= cellOf(b.z1); cz++) for (let cx = cellOf(b.x0); cx <= cellOf(b.x1); cx++) grid[cz * GN + cx].push(b);
    return b;
  };
  const dec = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: Mat) => {
    decor.push({ id: -1, x0: Math.min(x0, x1), y0: Math.min(y0, y1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), y1: Math.max(y0, y1), z1: Math.max(z0, z1), mat, thin: false, stamp: 0 });
  };
  const gridBoxes = (cx: number, cz: number) => grid[clamp(cz, 0, GN - 1) * GN + clamp(cx, 0, GN - 1)];
  const nearBoxes = (x: number, z: number, r: number, out: Box[]) => {
    out.length = 0;
    const c0x = cellOf(x - r), c1x = cellOf(x + r), c0z = cellOf(z - r), c1z = cellOf(z + r);
    for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) {
      const l = grid[cz * GN + cx];
      for (let i = 0; i < l.length; i++) if (out.indexOf(l[i]) < 0) out.push(l[i]);
    }
    return out;
  };
  const tmp: Box[] = [];
  const isFree = (x: number, z: number, r: number, y = heightAt(x, z)) => {
    if (Math.abs(x) > MAP_HALF - 6 || Math.abs(z) > MAP_HALF - 6) return false;
    nearBoxes(x, z, r + 1, tmp);
    for (const b of tmp) {
      if (b.y1 < y + 0.5 || b.y0 > y + 1.8) continue;
      const dx = Math.max(b.x0 - x, 0, x - b.x1), dz = Math.max(b.z0 - z, 0, z - b.z1);
      if (dx * dx + dz * dz < r * r) return false;
    }
    return true;
  };

  // ----- yardımcılar
  const props: Prop[] = [], trees: Tree[] = [], rocks: Rock[] = [], signs: Sign[] = [];
  const logs: { id: number; x: number; y: number; z: number }[] = [];
  const prop = (t: string, x: number, z: number, s = 1, r = 0, y?: number) => {
    const yy = y ?? heightAt(x, z);
    props.push({ t, x, y: yy, z, s, r });
    if (t === 'tent') add(x - 2.4, yy, z - 2.4, x + 2.4, yy + 2.0, z + 2.4, 'plaster', false).hide = true;
    else if (t === 'barrel') add(x - 0.3, yy, z - 0.3, x + 0.3, yy + 0.9, z + 0.3, 'metal', false).hide = true;
    else if (t === 'lamp') add(x - 0.1, yy, z - 0.1, x + 0.1, yy + 5, z + 0.1, 'metal', false).hide = true;
    else if (t === 'crateshop') add(x - 1.1, yy, z - 0.55, x + 1.1, yy + 0.95, z + 0.55, 'wood').hide = true;
  };

  const wall = (ax: 'x' | 'z', fixed: number, a0: number, a1: number, y0: number, h: number, th: number, mat: Mat, ops: Op[] = []) => {
    if (a0 > a1) [a0, a1] = [a1, a0];
    const sorted = [...ops].sort((p, q) => p.c - q.c);
    let cur = a0;
    const seg = (s: number, e: number, b: number, t: number) => {
      if (e - s < 0.05 || t - b < 0.05) return;
      if (ax === 'x') add(s, y0 + b, fixed - th / 2, e, y0 + t, fixed + th / 2, mat);
      else add(fixed - th / 2, y0 + b, s, fixed + th / 2, y0 + t, e, mat);
    };
    for (const o of sorted) {
      const s = Math.max(cur, o.c - o.w / 2), e = o.c + o.w / 2;
      seg(cur, s, 0, h); if (o.b > 0) seg(s, e, 0, o.b); if (o.t < h) seg(s, e, o.t, h);
      cur = Math.max(cur, e);
    }
    seg(cur, a1, 0, h);
  };

  interface BOpts { y: number; mat?: Mat; doors?: { s: Side; c?: number; w?: number }[]; ruin?: number; roof?: 'full' | 'half' | 'none'; levels?: 1 | 2; win?: boolean }
  const building = (x: number, z: number, w: number, d: number, h: number, o: BOpts) => {
    const mat = o.mat ?? 'brick';
    const H = o.levels === 2 ? h * 2 : h;
    const th = 0.4;
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    const sides: { s: Side; ax: 'x' | 'z'; fixed: number; a0: number; a1: number }[] = [
      { s: 'N', ax: 'x', fixed: z0, a0: x0 - th / 2, a1: x1 + th / 2 }, { s: 'S', ax: 'x', fixed: z1, a0: x0 - th / 2, a1: x1 + th / 2 },
      { s: 'W', ax: 'z', fixed: x0, a0: z0 + th / 2, a1: z1 - th / 2 }, { s: 'E', ax: 'z', fixed: x1, a0: z0 + th / 2, a1: z1 - th / 2 },
    ];
    for (const sd of sides) {
      const mid = sd.ax === 'x' ? x : z;
      const ops: Op[] = [];
      for (const dr of o.doors ?? []) if (dr.s === sd.s) ops.push({ c: mid + (dr.c ?? 0), w: dr.w ?? 1.8, b: 0, t: 2.3 });
      if (o.win !== false) {
        const len = sd.a1 - sd.a0;
        for (let c = sd.a0 + 2.6; c < sd.a1 - 2.2; c += 4.6) {
          if (ops.some((p) => Math.abs(p.c - c) < 2.2)) continue;
          ops.push({ c, w: 1.2, b: 1.0, t: 2.1 });
          if (o.levels === 2 && len > 5) ops.push({ c, w: 1.2, b: h + 1.0, t: h + 2.1 });
        }
      }
      if (o.ruin && rng() < o.ruin) {
        const len = sd.a1 - sd.a0;
        const c = sd.a0 + 2.5 + rng() * Math.max(0.1, len - 5);
        if (!ops.some((p) => Math.abs(p.c - c) < 3)) ops.push({ c, w: 2.6 + rng() * 2, b: 0, t: H * (0.55 + rng() * 0.4) });
      }
      wall(sd.ax, sd.fixed, sd.a0, sd.a1, o.y, H, th, mat, ops);
    }
    const roof = o.roof ?? 'full';
    if (roof === 'full') add(x0 - 0.2, o.y + H, z0 - 0.2, x1 + 0.2, o.y + H + 0.35, z1 + 0.2, 'roof');
    else if (roof === 'half') add(x0 - 0.2, o.y + H, z0 - 0.2, x - 0.5, o.y + H + 0.35, z1 + 0.2, 'roof');
    if (o.levels === 2) {
      // ara kat ve merdiven (doğu tarafta, kuzey→güney yükselir)
      const sw = 2.4, steps = 8, run = 0.65, rise = h / steps;
      const sx1 = x1 - th / 2, sx0 = sx1 - sw, zs = z0 + th / 2 + 0.2;
      for (let i = 0; i < steps; i++) add(sx0, o.y, zs + i * run, sx1, o.y + rise * (i + 1), zs + (i + 1) * run, 'wood', false);
      const zEnd = zs + steps * run;
      add(x0 + th / 2, o.y + h - 0.2, z0 + th / 2, sx0, o.y + h, z1 - th / 2, 'concrete');
      add(sx0, o.y + h - 0.2, zEnd, sx1, o.y + h, z1 - th / 2, 'concrete');
      add(sx0, o.y + h, zs, sx0 + 0.15, o.y + h + 1, zEnd, 'metal');
    }
    return { x, z };
  };

  const container = (x: number, z: number, along: 'x' | 'z', mat: Mat, y: number, stack = 1, len = 6.1) => {
    for (let i = 0; i < stack; i++) {
      const yy = y + i * 2.6;
      if (along === 'x') add(x - len / 2, yy, z - 1.25, x + len / 2, yy + 2.6, z + 1.25, mat);
      else add(x - 1.25, yy, z - len / 2, x + 1.25, yy + 2.6, z + len / 2, mat);
    }
  };
  const car = (x: number, z: number, along: 'x' | 'z', mat: Mat = 'rust') => {
    const y = heightAt(x, z);
    if (along === 'x') { add(x - 2.1, y + 0.3, z - 0.9, x + 2.1, y + 1.0, z + 0.9, mat); add(x - 1.0, y + 1.0, z - 0.8, x + 1.0, y + 1.6, z + 0.8, mat); }
    else { add(x - 0.9, y + 0.3, z - 2.1, x + 0.9, y + 1.0, z + 2.1, mat); add(x - 0.8, y + 1.0, z - 1.0, x + 0.8, y + 1.6, z + 1.0, mat); }
    prop('wheels', x, z, 1, along === 'x' ? 0 : Math.PI / 2, y);
  };
  const crate = (x: number, z: number, s = 1.2, y = heightAt(x, z), mat: Mat = 'wood') => add(x - s / 2, y, z - s / 2, x + s / 2, y + s, z + s / 2, mat);
  const sandbags = (x0: number, z0: number, x1: number, z1: number) => {
    const y = heightAt((x0 + x1) / 2, (z0 + z1) / 2);
    add(Math.min(x0, x1) - 0.4, y, Math.min(z0, z1) - 0.4, Math.max(x0, x1) + 0.4, y + 1.1, Math.max(z0, z1) + 0.4, 'sand', false);
  };
  const jersey = (x: number, z: number, along: 'x' | 'z') => {
    const y = heightAt(x, z);
    if (along === 'x') add(x - 1.5, y, z - 0.3, x + 1.5, y + 0.9, z + 0.3, 'concrete'); else add(x - 0.3, y, z - 1.5, x + 0.3, y + 0.9, z + 1.5, 'concrete');
  };
  const tower = (x: number, z: number, y: number, dir: 1 | -1) => {
    // 3.2 m alçak gözetleme platformu + merdiven
    add(x - 2, y + 3.0, z - 2, x + 2, y + 3.2, z + 2, 'wood');
    for (const [a, b] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]]) add(x + a - 0.15, y, z + b - 0.15, x + a + 0.15, y + 3.0, z + b + 0.15, 'wood');
    for (let i = 0; i < 8; i++) add(x + 2.0 + i * 0.0, y, z - 2 + i * 0.5 * dir * dir, x + 3.1, y + 0.4 * (i + 1), z - 2 + (i + 1) * 0.5, 'wood', false);
    add(x - 2, y + 3.2, z - 2, x + 2, y + 4.2, z - 1.85, 'wood'); add(x - 2, y + 3.2, z + 1.85, x + 2, y + 4.2, z + 2, 'wood'); add(x - 2, y + 3.2, z - 2, x - 1.85, y + 4.2, z + 2, 'wood');
  };

  // ----- yollar
  const roads: { pts: [number, number][]; w: number }[] = [
    { pts: [[0, -330], [0, 330]], w: 9 },
    { pts: [[-310, 0], [-120, 0], [100, 0], [340, 0]], w: 8 },
    { pts: [[0, 175], [-60, 150], [-150, 170], [-215, 195], [-232, 250]], w: 4 },
    { pts: [[0, -175], [-60, -150], [-150, -170], [-215, -195], [-232, -250]], w: 4 },
    { pts: [[20, 190], [120, 170], [210, 130], [190, 60], [180, 20]], w: 4 },
    { pts: [[20, -190], [120, -170], [210, -130], [190, -60], [180, -20]], w: 4 },
    { pts: [[-170, -85], [-170, 85]], w: 8 },
    { pts: [[325, -60], [325, 60]], w: 5 },
  ];
  const roadDist = (x: number, z: number) => {
    let best = 1e9;
    for (const r of roads) {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
        const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
        const t = clamp(((x - ax) * vx + (z - az) * vz) / l2, 0, 1);
        const d = Math.hypot(x - (ax + vx * t), z - (az + vz * t)) - r.w / 2;
        if (d < best) best = d;
      }
    }
    return best;
  };

  // ----- ÜSLER (aynalı): s=+1 Varda (güney), s=-1 HELIX (kuzey)
  const spotsBase: [Spot[], Spot[]] = [[], []];
  const flags: [Spot, Spot] = [{ x: 0, z: 312, y: 3, yaw: 0 }, { x: 0, z: -312, y: 3, yaw: 0 }];
  const shops: Shop[] = [];
  for (const s of [1, -1] as const) {
    const y = 3, toward: Side = s > 0 ? 'N' : 'S', away: Side = s > 0 ? 'S' : 'N';
    const cz = (z: number) => s * z;
    building(-24, cz(320), 16, 10, 3.4, { y, mat: 'concrete', doors: [{ s: toward, c: 2 }], roof: 'full' });
    logs.push({ id: s > 0 ? 5 : 6, x: -24, y: y, z: cz(320) });
    container(-14, cz(288), 'x', s > 0 ? 'cBlue' : 'cGreen', y);
    shops.push({ id: s > 0 ? 'shop0' : 'shop1', x: -14, z: cz(284.5), y, team: s > 0 ? 0 : 1, modes: ['tdm', 'ctf', 'dom', 'koth', 'raid'] });
    sandbags(-34, cz(268), -14, cz(268)); sandbags(14, cz(268), 34, cz(268));
    sandbags(-34, cz(268), -34, cz(260)); sandbags(34, cz(268), 34, cz(260));
    container(46, cz(262), 'x', 'cRed', y, 2, 8); container(-46, cz(262), 'x', 'cYellow', y, 1, 8);
    container(46, cz(285), 'z', 'cGreen', y); container(-52, cz(300), 'z', 'cRed', y, 2);
    for (let i = -2; i <= 2; i++) jersey(i * 12, cz(345), 'x');
    wall('x', cz(352), -56, 56, y, 3, 0.5, 'concrete', [{ c: 0, w: 14, b: 0, t: 3 }]);
    wall('z', -56, cz(352), cz(284), y, 3, 0.5, 'concrete', [{ c: cz(318), w: 12, b: 0, t: 3 }]);
    wall('z', 56, cz(352), cz(284), y, 3, 0.5, 'concrete', [{ c: cz(318), w: 12, b: 0, t: 3 }]);
    add(24 - 3, y, cz(322) - 2, 24 + 3, y + 2.4, cz(322) + 2, 'plaster');
    tower(40, cz(334), y, s as 1 | -1);
    prop('tent', 28, cz(300), 1, 0); crate(26, cz(310), 1.3, y); crate(31, cz(310), 1.1, y);
    prop('lamp', -8, cz(250), 1, 0); prop('lamp', 8, cz(250), 1, 0); prop('lamp', -8, cz(290), 1, 0); prop('lamp', 8, cz(290), 1, 0);
    prop('barrel', -30, cz(300), 1, 0); prop('barrel', -31, cz(302), 1, 0);
    add(-1.6, y, cz(312) - 1.6, 1.6, y + 0.3, cz(312) + 1.6, 'concrete');
    dec(-18, y, cz(255) - 12, 18, y + 0.04, cz(255) + 12, 'asphalt');
    signs.push({ x: -6, y: y + 3, z: cz(346), r: s > 0 ? Math.PI : 0, text: s > 0 ? 'VARDA YEREL SAVUNMA BİRLİĞİ — ÜS ALANI' : 'HELIX SAHA GÜVENLİĞİ — YASAKLI BÖLGE', w: 7, h: 1.4 });
    const spots = [[-14, 238], [0, 234], [14, 238], [-14, 250], [14, 250], [0, 256]];
    for (const [sx, sz] of spots) spotsBase[s > 0 ? 0 : 1].push({ x: sx, z: cz(sz), y, yaw: s > 0 ? 0 : Math.PI });
    void away;
  }

  // ----- HARABE KASABA
  const T = { x: -170, z: 0 };
  const townDefs: [number, number, number, number, number, number, Side, 1 | 2][] = [
    // x, z (kuzey çeyrekleri), w, d, h, ruin, kapı yönü, kat
    [-228, -24, 16, 12, 3.2, 0.5, 'E', 2], [-200, -30, 12, 14, 3.2, 0.7, 'E', 1], [-224, -60, 14, 14, 3.4, 0.9, 'S', 1], [-196, -66, 10, 12, 3.0, 0.8, 'S', 1],
    [-138, -24, 16, 12, 3.2, 0.5, 'W', 2], [-112, -30, 14, 12, 3.2, 0.7, 'W', 1], [-140, -62, 14, 14, 3.0, 0.9, 'S', 1], [-108, -64, 12, 12, 3.4, 0.6, 'S', 1],
  ];
  townDefs.forEach(([x, z, w, d, h, ruin, door, lv], i) => {
    for (const s of [1, -1] as const) {
      const dside: Side = s > 0 ? door : door === 'S' ? 'N' : door;
      const doors: { s: Side; c?: number }[] = [{ s: dside, c: 0 }];
      if (lv === 2) doors.push({ s: s > 0 ? 'S' : 'N', c: -3 });
      building(x, s * z, w, d, h, { y: 3, mat: i % 3 === 0 ? 'plaster' : 'brick', doors, ruin: ruin * (s > 0 ? 1 : 0.8), roof: ruin > 0.75 ? 'half' : 'full', levels: lv });
      if (i === 0 && s > 0) logs.push({ id: 0, x: x - 2, y: 3, z: s * z });
    }
  });
  for (const s of [1, -1]) {
    car(-182, s * 12, 'x', 'rust'); car(-155, s * 3.6 * s, 'x', 'cBlue'); car(-215, s * 5.5 * 1, 'x', 'cRed');
    crate(-176, s * 20, 1.3); crate(-175, s * 21.4, 1.0); crate(-163, s * 14, 1.2);
    jersey(-170, s * 40, 'x'); jersey(-148, s * 8, 'z'); jersey(-192, s * 9, 'z');
    prop('lamp', -174.5, s * 30, 1, 0); prop('lamp', -165.5, s * 45, 1, 0); prop('barrel', -210, s * 8, 1, 0); prop('barrel', -211, s * 9, 1, 0);
    add(-180, 3, s * 44, -176, 4.2, s * 46, 'concrete'); add(-166, 3, s * 70, -162, 3.8, s * 72, 'concrete');
    add(-205, 3, s * 80, -195, 4.1, s * 80.6, 'concrete');
  }
  signs.push({ x: -150, y: 5, z: -1.5, r: Math.PI, text: 'VARDA KASABASI — NÜFUS: 2.140', w: 6, h: 1.2 });
  signs.push({ x: -190, y: 5, z: 1.5, r: 0, text: 'DİKKAT! HELIX TARAMASI AKTİF — EVLERİNİZDE KALIN', w: 6.5, h: 1.2 });

  // ----- MERKEZ KAVŞAĞI
  add(-3, 3, -3, 3, 4.2, 3, 'concrete'); add(-0.7, 4.2, -0.7, 0.7, 8, 0.7, 'concrete');
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const cx = sx * 19, cz2 = sz * 19;
    wall('x', cz2, cx - 5, cx + 5, 3, 1.3, 0.5, 'concrete'); wall('z', cx - sx * 5, cz2 - sz * 0, cz2 + sz * 5, 3, 1.3, 0.5, 'concrete');
    sandbags(sx * 28, sz * 8, sx * 33, sz * 8); crate(sx * 12, sz * 28, 1.4, 3); crate(sx * 13.5, sz * 28.5, 1.0, 3);
    prop('barrel', sx * 24, sz * 24, 1, 0); prop('lamp', sx * 7, sz * 7, 1, 0);
  }
  add(-22, 3, -5, -4, 5.8, -10, 'metal'); // devrik otobüs (kuzey)
  dec(-22, 5.8, -5, -4, 6.0, -10, 'rust');
  add(6, 3, 8, 20, 5.7, 11, 'cYellow');
  building(30, -34, 7, 7, 3.2, { y: 3, mat: 'plaster', doors: [{ s: 'W' }], ruin: 0.5 });
  building(-30, 34, 7, 7, 3.2, { y: 3, mat: 'plaster', doors: [{ s: 'E' }], ruin: 0.5 });
  add(-7, 3, -34, -5.5, 8.5, -32.5, 'metal'); add(5.5, 3, -34, 7, 8.5, -32.5, 'metal'); add(-7, 8.5, -34, 7, 9.5, -32.5, 'metal');
  add(-7, 3, 32.5, -5.5, 8.5, 34, 'metal'); add(5.5, 3, 32.5, 7, 8.5, 34, 'metal'); add(-7, 8.5, 32.5, 7, 9.5, 34, 'metal');
  signs.push({ x: 0, y: 8.8, z: -31.9, r: Math.PI, text: 'HELIX KONTROL NOKTASI 07', w: 10, h: 0.9 });
  signs.push({ x: 0, y: 8.8, z: 34.1, r: 0, text: 'MERKEZ KAVŞAĞI — ARAÇ GEÇİŞİ YASAK', w: 10, h: 0.9 });

  // ----- MANEVRA SAHASI (demiryolu)
  const R = { x: 180, z: 0 };
  for (const rz of [-20, -12, 12, 20]) { dec(112, 3.0, rz - 0.9, 250, 3.12, rz + 0.9, 'rust'); for (let x = 112; x < 250; x += 1.6) dec(x, 3.0, rz - 1.2, x + 0.5, 3.07, rz + 1.2, 'wood'); }
  for (const rz of [17]) { dec(60, 3.0, rz - 0.9, 112, 3.12, rz + 0.9, 'rust'); dec(60, 3.0, -rz - 0.9, 112, 3.12, -rz + 0.9, 'rust'); }
  const wagon = (x: number, z: number, mat: Mat) => { add(x - 7, 3.5, z - 1.4, x + 7, 6.2, z + 1.4, mat); prop('bogie', x - 4.5, z, 1, 0, 3.0); prop('bogie', x + 4.5, z, 1, 0, 3.0); };
  wagon(130, -20, 'rust'); wagon(146, -20, 'cRed'); wagon(210, -12, 'cBlue'); wagon(235, -20, 'rust'); wagon(140, 12, 'cGreen'); wagon(160, 20, 'rust'); wagon(225, 12, 'cYellow'); wagon(242, 20, 'cRed');
  container(215, -34, 'x', 'cRed', 3, 2); container(228, -34, 'x', 'cBlue', 3, 1); container(200, 34, 'x', 'cGreen', 3, 2); container(214, 34, 'x', 'cYellow', 3, 2); container(150, -36, 'z', 'cBlue', 3, 1); container(166, 38, 'z', 'cRed', 3, 2);
  building(238, -44, 26, 14, 6, { y: 3, mat: 'metal', doors: [{ s: 'S', c: -6 }, { s: 'W', c: 0, w: 4 }], ruin: 0.3, roof: 'full', win: false });
  building(238, 46, 26, 14, 6, { y: 3, mat: 'metal', doors: [{ s: 'N', c: 6 }, { s: 'W', c: 0, w: 4 }], ruin: 0.3, roof: 'half', win: false });
  building(180, -2.6, 6, 5, 3.0, { y: 3, mat: 'plaster', doors: [{ s: 'N' }, { s: 'S' }], roof: 'full' }); // manevra kulübesi (rayların arasında: x=180 boş)
  logs.push({ id: 2, x: 180, y: 3, z: -2.6 });
  for (const lx of [178, 182]) add(lx - 0.5, 3, 30 - 0.5, lx + 0.5, 12, 30.5, 'metal'), add(lx - 0.5, 3, -30.5, lx + 0.5, 12, -30, 'metal');
  add(177.5, 12, -30.5, 182.5, 13, 30.5, 'metal');
  add(262, 3, -8, 266, 9, -4, 'metal'); add(262, 9, -9, 267, 12, -3, 'metal'); // su kulesi
  prop('lamp', 195, 8, 1, 0); prop('lamp', 165, -8, 1, 0);
  signs.push({ x: 150, y: 4.2, z: -9, r: Math.PI, text: 'MANEVRA SAHASI — HAT 4 / SEVKİYAT KAPALI', w: 5, h: 1 });

  // ----- HELIX ARAŞTIRMA TESİSİ
  {
    const y = 4.5, fx = 325;
    wall('x', -50, 280, 372, y, 3.2, 0.6, 'concrete', [{ c: 330, w: 8, b: 0, t: 3.2 }]);
    wall('x', 50, 280, 372, y, 3.2, 0.6, 'concrete', [{ c: 330, w: 8, b: 0, t: 3.2 }]);
    wall('z', 280, -50, 50, y, 3.2, 0.6, 'concrete', [{ c: 0, w: 9, b: 0, t: 3.2 }]);
    wall('z', 372, -50, 50, y, 3.2, 0.6, 'concrete', [{ c: 0, w: 5, b: 0, t: 3.2 }]);
    building(fx, 0, 30, 22, 4.6, { y, mat: 'concrete', doors: [{ s: 'W', c: 0, w: 3 }, { s: 'E', c: 0, w: 3 }, { s: 'N', c: 8 }, { s: 'S', c: -8 }], roof: 'full', win: true });
    // iç bölmeler: koridor + röle odası
    wall('x', -4, fx - 14.8, fx + 14.8, y, 4.6, 0.3, 'plaster', [{ c: fx - 8, w: 1.8, b: 0, t: 2.3 }, { c: fx + 8, w: 1.8, b: 0, t: 2.3 }]);
    wall('x', 4, fx - 14.8, fx + 14.8, y, 4.6, 0.3, 'plaster', [{ c: fx - 8, w: 1.8, b: 0, t: 2.3 }, { c: fx + 8, w: 1.8, b: 0, t: 2.3 }]);
    wall('z', fx - 6, -4, 4, y, 4.6, 0.3, 'plaster', [{ c: 0, w: 2, b: 0, t: 2.4 }]);
    wall('z', fx + 6, -4, 4, y, 4.6, 0.3, 'plaster', [{ c: 0, w: 2, b: 0, t: 2.4 }]);
    add(fx - 1, y, -1, fx + 1, y + 1.1, 1, 'metal'); // röle terminali
    logs.push({ id: 3, x: fx + 3, y: y, z: 3 });
    building(300, -32, 10, 8, 3.4, { y, mat: 'concrete', doors: [{ s: 'E' }], ruin: 0.2 });
    building(300, 32, 10, 8, 3.4, { y, mat: 'concrete', doors: [{ s: 'E' }], ruin: 0.2 });
    add(344, y, -34, 352, y + 6, -26, 'metal'); add(344, y, 26, 352, y + 6, 34, 'metal'); // depolama tankları
    add(355, y, -34, 363, y + 6, -26, 'metal'); add(355, y, 26, 363, y + 6, 34, 'metal');
    car(298, 8, 'z', 'cBlue'); car(298, -9, 'z', 'cYellow'); crate(340, -14, 1.3, y); crate(341.5, -14.8, 1.0, y); crate(340, 15, 1.3, y);
    jersey(296, 0, 'z'); jersey(364, -14, 'x'); jersey(364, 14, 'x');
    prop('lamp', 296, 14, 1, 0); prop('lamp', 296, -14, 1, 0); prop('lamp', 360, 0, 1, 0); prop('pylon', 392, 0, 1, 0);
    signs.push({ x: 276, y: y + 4.4, z: -3, r: -Math.PI / 2, text: 'HELIX ARAŞTIRMA TESİSİ — YETKİSİZ GİRİŞ YASAKTIR', w: 8, h: 1.3 });
    signs.push({ x: fx - 15.3, y: y + 3.2, z: 0, r: -Math.PI / 2, text: 'RÖLE ODASI → İÇ KORİDOR', w: 4, h: 0.8 });
  }

  // ----- TELSİZ TEPESİ
  {
    const hy = 47, hx = HILL.x;
    building(hx + 4, 0, 8, 8, 3.2, { y: hy, mat: 'concrete', doors: [{ s: 'E' }], roof: 'full' });
    logs.push({ id: 1, x: hx + 4, y: hy, z: 0 });
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { add(hx - 7 + a * 2.5 - 0.3, hy, b * 2.5 - 0.3, hx - 7 + a * 2.5 + 0.3, hy + 26, b * 2.5 + 0.3, 'metal'); }
    add(hx - 10, hy + 12, -3, hx - 4, hy + 12.3, 3, 'metal'); prop('antenna', hx - 7, 0, 1, 0, hy + 26);
    sandbags(hx + 12, -6, hx + 12, 6); sandbags(hx + 8, 10, hx + 14, 10); sandbags(hx + 8, -10, hx + 14, -10);
    crate(hx + 14, 3, 1.2, hy); prop('barrel', hx - 2, 9, 1, 0);
    signs.push({ x: hx + 14.5, y: hy + 1.5, z: -14, r: Math.PI / 2, text: 'TELSİZ RÖLESİ T-3 — VARDA İLETİŞİM HATTI', w: 5, h: 1 });
  }

  // ----- KIZILÇAM KARAKOLU (zombi savunma yeri)
  const zc = { x: -230, z: 270 };
  const gates: Box[] = [];
  {
    const y = 3, X0 = zc.x - 26, X1 = zc.x + 26, Z0 = zc.z - 22, Z1 = zc.z + 22;
    wall('x', Z0, X0, X1, y, 3, 0.5, 'plaster', [{ c: zc.x, w: 7, b: 0, t: 3 }]);
    wall('x', Z1, X0, X1, y, 3, 0.5, 'plaster', []);
    wall('z', X0, Z0, Z1, y, 3, 0.5, 'plaster', [{ c: zc.z - 8, w: 5, b: 0, t: 3 }]);
    wall('z', X1, Z0, Z1, y, 3, 0.5, 'plaster', [{ c: zc.z, w: 6, b: 0, t: 3 }]);
    const gb = (x0: number, z0: number, x1: number, z1: number) => { const b: Box = { id: -2, x0, y0: -5, z0, x1, y1: y + 6, z1, mat: 'metal', thin: false, stamp: 0 }; gates.push(b); };
    gb(zc.x - 3.5, Z0 - 0.4, zc.x + 3.5, Z0 + 0.4); gb(X1 - 0.4, zc.z - 3, X1 + 0.4, zc.z + 3); gb(X0 - 0.4, zc.z - 8 - 2.5, X0 + 0.4, zc.z - 8 + 2.5);
    add(zc.x - 1.4, y, zc.z - 1.4, zc.x + 1.4, y + 0.3, zc.z + 1.4, 'concrete');
    container(zc.x - 18, zc.z + 14, 'x', 'cGreen', y); container(zc.x - 18, zc.z + 17.4, 'x', 'cRed', y, 1, 4);
    shops.push({ id: 'shopz', x: zc.x - 18, z: zc.z + 11.5, y, team: -1, modes: ['zombie'] });
    building(zc.x + 15, zc.z + 14, 10, 8, 3.0, { y, mat: 'brick', doors: [{ s: 'W' }], ruin: 0.2, roof: 'full' });
    logs.push({ id: 4, x: zc.x + 15, y, z: zc.z + 14 });
    sandbags(zc.x - 8, zc.z - 9, zc.x + 8, zc.z - 9); sandbags(zc.x - 9, zc.z + 8, zc.x - 3, zc.z + 8); sandbags(zc.x + 3, zc.z + 8, zc.x + 9, zc.z + 8);
    crate(zc.x + 14, zc.z - 8, 1.2, y); crate(zc.x + 15.4, zc.z - 8.6, 1, y); prop('barrel', zc.x - 20, zc.z - 5, 1, 0); prop('lamp', zc.x - 12, zc.z, 1, 0); prop('lamp', zc.x + 12, zc.z, 1, 0);
    prop('tent', zc.x - 18, zc.z - 2, 1, 0);
    signs.push({ x: zc.x - 8, y: y + 3.6, z: Z0 - 0.5, r: Math.PI, text: 'KIZILÇAM KARAKOLU — VARDA YEREL SAVUNMA', w: 7, h: 1.2 });
  }

  // ----- Köprüler
  const bridge = (z0: number, z1: number, y: number, mat: Mat, rails: boolean) => {
    const x0 = riverX((z0 + z1) / 2) - 20, x1 = riverX((z0 + z1) / 2) + 20;
    add(x0, y - 0.45, z0, x1, y, z1, mat);
    if (rails) { add(x0, y, z0, x1, y + 1.0, z0 + 0.25, 'metal'); add(x0, y, z1 - 0.25, x1, y + 1.0, z1, 'metal'); }
    for (let x = x0 + 4; x < x1; x += 8) add(x - 0.5, -2, (z0 + z1) / 2 - 0.5, x + 0.5, y - 0.45, (z0 + z1) / 2 + 0.5, 'concrete');
  };
  bridge(-6, 6, 3.0, 'asphalt', true);
  bridge(10, 24, 3.0, 'rust', true); bridge(-24, -10, 3.0, 'rust', true);
  bridge(135, 145, 3.0, 'wood', true); bridge(-145, -135, 3.0, 'wood', true);
  // ----- Nehir kenarı: kamışlar, kayalar
  // ----- ağaçlar / kayalar
  const treeGrid = new Map<number, boolean>();
  const tkey = (x: number, z: number) => Math.floor(x / 3.5) * 4096 + Math.floor(z / 3.5);
  const noTree: Place[] = PLATEAUS.map((p, i) => ({ id: 'p' + i, name: '', x: p.x, z: p.z, r: p.r * 0.95 }));
  noTree.push({ id: 'hill', name: '', x: HILL.x, z: 0, r: 26 });
  const canTree = (x: number, z: number) => {
    if (Math.abs(x) > 388 || Math.abs(z) > 388) return false;
    if (Math.abs(z) < 170 && Math.abs(Math.abs(z) - 175) < 1) return true;
    for (const p of noTree) if (Math.hypot(x - p.x, z - p.z) < p.r) return false;
    if (roadDist(x, z) < 3) return false;
    if (Math.abs(x - riverX(z)) < 10) return false;
    if (treeGrid.get(tkey(x, z))) return false;
    if (heightAt(x, z) < 0) return false;
    return isFree(x, z, 1.4);
  };
  const plant = (x: number, z: number) => {
    if (!canTree(x, z)) return;
    treeGrid.set(tkey(x, z), true);
    const y = heightAt(x, z), s = 0.8 + rng() * 0.7, k = rng() < 0.7 ? 0 : rng() < 0.7 ? 1 : 2;
    trees.push({ x, y, z, s, k });
    add(x - 0.28, y - 0.3, z - 0.28, x + 0.28, y + 5.5 * s, z + 0.28, 'wood', false).hide = true;
  };
  const forest = (x0: number, x1: number, z0: number, z1: number, count: number) => { for (let i = 0; i < count; i++) plant(x0 + rng() * (x1 - x0), z0 + rng() * (z1 - z0)); };
  for (const s of [1, -1]) {
    const a = s > 0 ? 105 : -255, b = s > 0 ? 255 : -105;
    forest(-330, -50, a, b, 1100); // Çam Ormanı
    forest(130, 385, s > 0 ? 95 : -265, s > 0 ? 265 : -95, 300);
    forest(-390, -250, s > 0 ? 60 : -390, s > 0 ? 390 : -60, 160);
    forest(-60, 80, s > 0 ? 140 : -230, s > 0 ? 230 : -140, 120);
    forest(-120, 60, s > 0 ? 355 : -395, s > 0 ? 395 : -355, 40);
  }
  forest(-390, 390, -390, 390, 140);
  const rockN = 130;
  for (let i = 0; i < rockN; i++) {
    const x = -380 + rng() * 760, z = -380 + rng() * 760;
    const near = Math.abs(x - riverX(z)) < 22 || Math.hypot(x - HILL.x, z) < 90 || rng() < 0.3;
    if (!near) continue;
    if (PLATEAUS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r) || roadDist(x, z) < 4) continue;
    const sz = 0.7 + rng() * 1.8, y = heightAt(x, z);
    if (!isFree(x, z, sz)) continue;
    const sy = sz * (0.6 + rng() * 0.6);
    rocks.push({ x, y, z, sx: sz, sy, sz: sz * (0.8 + rng() * 0.5), r: rng() * 6.28 });
    add(x - sz * 0.7, y - 0.3, z - sz * 0.7, x + sz * 0.7, y + sy * 1.2, z + sz * 0.7, 'concrete', false).hide = true;
  }
  for (let i = 0; i < 260; i++) { const x = -390 + rng() * 780, z = -390 + rng() * 780; if (roadDist(x, z) > 4 && heightAt(x, z) > 0.3) prop('bush', x, z, 0.7 + rng() * 0.8, rng() * 6); }

  // ----- Spawn / bölge listeleri
  const pickFree = (cx: number, cz: number, rad: number, n: number, yaw: number): Spot[] => {
    const out: Spot[] = []; let guard = 0;
    while (out.length < n && guard++ < 400) {
      const a = rng() * 6.283, d = Math.sqrt(rng()) * rad, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (isFree(x, z, 0.8) && Math.abs(x - riverX(z)) > 12 && out.every((o) => Math.hypot(o.x - x, o.z - z) > 6)) out.push({ x, z, y: heightAt(x, z), yaw });
    }
    return out;
  };
  const fwd: [Spot[], Spot[]] = [[], []];
  const anchors: [number, number][] = [[-120, 215], [-40, 205], [40, 205], [140, 215], [-200, 160], [200, 160], [0, 150], [-70, 120]];
  for (const [ax, az] of anchors) {
    fwd[0].push(...pickFree(ax, az, 14, 1, 0));
    fwd[1].push(...pickFree(ax, -az, 14, 1, Math.PI));
  }
  const stage: [Spot[], Spot[]] = [pickFree(170, 150, 14, 6, 0), pickFree(170, -150, 14, 6, Math.PI)];
  const defend = pickFree(360, 0, 11, 6, -Math.PI / 2);
  const zSpawn = pickFree(zc.x, zc.z, 14, 8, 0);
  const ring: Spot[] = [];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * 6.283, d = 80 + rng() * 30, x = zc.x + Math.cos(a) * d, z = zc.z + Math.sin(a) * d;
    if (Math.abs(x) < 380 && Math.abs(z) < 380 && isFree(x, z, 1) && heightAt(x, z) > 0) ring.push({ x, z, y: heightAt(x, z), yaw: 0 });
  }
  shops.push({ id: 'shopr0', x: 150, z: 160, y: heightAt(150, 160), team: 0, modes: ['raid'] }, { id: 'shopr1', x: 150, z: -160, y: heightAt(150, -160), team: 1, modes: ['raid'] }, { id: 'shopr2', x: 365, z: 0, y: 4.5, team: -2, modes: ['raid'] });
  prop('crateshop', 150, 160, 1, 0); prop('crateshop', 150, -160, 1, 0); prop('crateshop', 365, 0, 1, 0);

  const places: Place[] = [
    { id: 'varda', name: 'Varda Üssü', x: 0, z: 300, r: 60 }, { id: 'helix', name: 'HELIX Üssü', x: 0, z: -300, r: 60 },
    { id: 'kasaba', name: 'Harabe Kasaba', x: -170, z: 0, r: 80 }, { id: 'merkez', name: 'Merkez Kavşağı', x: 0, z: 0, r: 40 },
    { id: 'manevra', name: 'Manevra Sahası', x: 180, z: 0, r: 60 }, { id: 'tesis', name: 'HELIX Araştırma Tesisi', x: 325, z: 0, r: 55 },
    { id: 'tepe', name: 'Telsiz Tepesi', x: -315, z: 0, r: 40 }, { id: 'karakol', name: 'Kızılçam Karakolu', x: -230, z: 270, r: 35 },
    { id: 'orman1', name: 'Çam Ormanı', x: -190, z: 175, r: 70 }, { id: 'orman2', name: 'Çam Ormanı', x: -190, z: -175, r: 70 },
    { id: 'dere', name: 'Kuru Dere', x: 95, z: 100, r: 20 },
  ];
  const domZones: Zone[] = [
    { id: 'z0', name: 'Harabe Kasaba', x: -170, z: 0, r: 12 }, { id: 'z1', name: 'Merkez Kavşağı', x: 0, z: 0, r: 12 }, { id: 'z2', name: 'Manevra Sahası', x: 180, z: 7, r: 12 },
  ];
  const kothZones: Zone[] = [
    domZones[1], domZones[0], domZones[2],
    { id: 'k3', name: 'Telsiz Tepesi', x: -318, z: 0, r: 10 }, { id: 'k4', name: 'Tesis Avlusu', x: 296, z: 0, r: 10 },
  ];
  // ----- bariyerler
  const mkBar = (z0: number, z1: number): Box => ({ id: -3, x0: -MAP_HALF, y0: -10, z0, x1: MAP_HALF, y1: 60, z1, mat: 'glass', thin: false, stamp: 0 });
  const pvpBarrier = [mkBar(174.5, 175.5), mkBar(-175.5, -174.5)];
  const raidBarrier: Box[] = [{ id: -4, x0: 255.5, y0: -10, z0: -MAP_HALF, x1: 256.5, y1: 60, z1: MAP_HALF, mat: 'glass', thin: false, stamp: 0 }];
  void WATER_LEVEL;

  return {
    seed, N, cell, heights, heightAt, boxes, decor, trees, rocks, props, signs, logs, roads, roadDist, riverX, places,
    baseSpawns: spotsBase, fwdSpawns: fwd, flags, shops, domZones, kothZones,
    raid: { relay: { id: 'relay', name: 'HELIX Röle Odası', x: 325, z: 0, r: 5.5 }, staging: stage, defend },
    zombie: { flag: { x: zc.x, z: zc.z, y: 3, yaw: 0 }, spawns: zSpawn, ring, gates, shop: { x: zc.x - 18, z: zc.z + 11.5, y: 3, yaw: 0 } },
    pvpBarrier, raidBarrier, gridBoxes, nearBoxes, isFree, stampCounter: { v: 0 },
  };
}

let cached: World | null = null;
export function getWorld(): World {
  if (!cached) cached = buildWorld();
  return cached;
}
