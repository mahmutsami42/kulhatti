'use client';
// Paylaşılan harita verisinden Three.js sahnesi üretir (prosedürel dokular, birleştirilmiş/örneklenmiş geometri).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MAP_HALF, WATER_LEVEL } from '../../shared/config';
import type { Box, Mat, World } from '../../shared/world';

export type Quality = 'low' | 'medium' | 'high';
export const QUALITY: Record<Quality, { shadows: boolean; shadowSize: number; treeShadows: boolean; far: number; pr: number; std: boolean; bush: boolean; texSize: number }> = {
  low: { shadows: false, shadowSize: 0, treeShadows: false, far: 260, pr: 0.8, std: false, bush: false, texSize: 64 },
  medium: { shadows: true, shadowSize: 1024, treeShadows: false, far: 420, pr: 1, std: true, bush: true, texSize: 128 },
  high: { shadows: true, shadowSize: 2048, treeShadows: true, far: 700, pr: 1.5, std: true, bush: true, texSize: 256 },
};

const rnd = (s: number) => { const x = Math.sin(s * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!; draw(g, size);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function speckle(g: CanvasRenderingContext2D, s: number, n: number, cols: string[], size = 1.5) {
  for (let i = 0; i < n; i++) { g.fillStyle = cols[i % cols.length]; g.fillRect(rnd(i * 3.1) * s, rnd(i * 7.7 + 1) * s, size, size); }
}
function makeTexture(kind: Mat, s: number): THREE.Texture {
  return canvasTex(s, (g) => {
    const k = s / 128;
    const fill = (c: string) => { g.fillStyle = c; g.fillRect(0, 0, s, s); };
    switch (kind) {
      case 'concrete': fill('#8e8f8c'); speckle(g, s, 900 * k * k, ['#7c7d7a', '#a1a29e', '#6e6f6c'], 2 * k); g.strokeStyle = 'rgba(40,40,40,.35)'; g.beginPath(); g.moveTo(10 * k, 0); g.lineTo(30 * k, 50 * k); g.lineTo(22 * k, 128 * k); g.stroke(); break;
      case 'brick': fill('#b9ab9d'); for (let y = 0; y < 8; y++) for (let x = -1; x < 5; x++) { const o = (y % 2) * 16 * k; g.fillStyle = `hsl(${12 + rnd(x * 9 + y) * 10},${35 + rnd(y + x) * 15}%,${34 + rnd(x + y * 7) * 12}%)`; g.fillRect(x * 32 * k + o + 1, y * 16 * k + 1, 30 * k, 14 * k); } break;
      case 'wood': fill('#7a5a3a'); for (let x = 0; x < 8; x++) { g.fillStyle = `hsl(28,${30 + rnd(x) * 15}%,${28 + rnd(x * 3) * 14}%)`; g.fillRect(x * 16 * k, 0, 15 * k, s); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x * 16 * k + 15 * k, 0, k, s); } speckle(g, s, 300, ['rgba(0,0,0,.18)'], 1); break;
      case 'metal': case 'rust': fill(kind === 'rust' ? '#8a5a3a' : '#6d7479'); for (let x = 0; x < 16; x++) { g.fillStyle = x % 2 ? 'rgba(255,255,255,.10)' : 'rgba(0,0,0,.18)'; g.fillRect(x * 8 * k, 0, 8 * k, s); } speckle(g, s, 260, ['rgba(120,60,20,.5)', 'rgba(60,40,20,.4)'], 3 * k); break;
      case 'roof': fill('#4a4f55'); for (let y = 0; y < 8; y++) { g.fillStyle = y % 2 ? 'rgba(0,0,0,.25)' : 'rgba(255,255,255,.05)'; g.fillRect(0, y * 16 * k, s, 2 * k); } speckle(g, s, 400, ['rgba(255,255,255,.07)', 'rgba(0,0,0,.2)'], 2 * k); break;
      case 'plaster': fill('#b8ae98'); speckle(g, s, 700 * k * k, ['#a79d88', '#c6bda8', '#9a917e'], 2.5 * k); g.fillStyle = 'rgba(60,50,40,.12)'; g.fillRect(0, s * 0.7, s, s * 0.3); break;
      case 'asphalt': fill('#3a3b3d'); speckle(g, s, 1200 * k * k, ['#4a4b4d', '#2c2d2f', '#5a5b5d'], 1.5 * k); break;
      case 'cRed': case 'cBlue': case 'cGreen': case 'cYellow': {
        const base = { cRed: '#8f2f25', cBlue: '#2c4a78', cGreen: '#3a6a45', cYellow: '#b58a22' }[kind]; fill(base);
        for (let x = 0; x < 16; x++) { g.fillStyle = x % 2 ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.22)'; g.fillRect(x * 8 * k, 0, 8 * k, s); }
        speckle(g, s, 180, ['rgba(90,50,20,.4)'], 3 * k); break;
      }
      case 'sand': fill('#a89868'); for (let y = 0; y < 6; y++) for (let x = 0; x < 4; x++) { g.fillStyle = `hsl(42,${25 + rnd(x + y * 5) * 12}%,${46 + rnd(x * 3 + y) * 10}%)`; g.fillRect(x * 32 * k + (y % 2) * 14 * k, y * 21 * k, 30 * k, 19 * k); } break;
      case 'glass': fill('#88b'); break;
    }
  });
}

const FACES: { n: [number, number, number]; c: [number, number, number][]; u: 0 | 1 | 2; v: 0 | 1 | 2 }[] = [
  { n: [1, 0, 0], c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], u: 2, v: 1 },
  { n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], u: 2, v: 1 },
  { n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], u: 0, v: 1 },
  { n: [0, 0, -1], c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], u: 0, v: 1 },
  { n: [0, 1, 0], c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], u: 0, v: 2 },
  { n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], u: 0, v: 2 },
];
interface Acc { pos: number[]; nor: number[]; uv: number[]; idx: number[] }
function appendBox(a: Acc, b: Box) {
  const lo = [b.x0, b.y0, b.z0], hi = [b.x1, b.y1, b.z1];
  for (const f of FACES) {
    const base = a.pos.length / 3;
    for (const c of f.c) {
      const p = [c[0] ? hi[0] : lo[0], c[1] ? hi[1] : lo[1], c[2] ? hi[2] : lo[2]];
      a.pos.push(p[0], p[1], p[2]); a.nor.push(f.n[0], f.n[1], f.n[2]); a.uv.push(p[f.u] / 2, p[f.v] / 2);
    }
    a.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

export interface WorldView {
  root: THREE.Group; sun: THREE.DirectionalLight; water: THREE.Mesh; sky: THREE.Mesh; boundary: THREE.Mesh[];
  update(t: number, cam: THREE.Vector3): void; dispose(): void;
}

export function makeBarrierMaterial(color: number) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { time: { value: 0 }, open: { value: 0 }, color: { value: new THREE.Color(color) } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
    fragmentShader: `varying vec3 vW; uniform float time; uniform float open; uniform vec3 color;
      void main(){
        float gx = abs(sin(vW.x*0.9)) , gy = abs(sin(vW.y*1.1 + time*1.5)), gz = abs(sin(vW.z*0.9));
        float line = max(smoothstep(.93,1.,gx), max(smoothstep(.93,1.,gy), smoothstep(.93,1.,gz)));
        float scan = smoothstep(.96,1.,sin(vW.y*0.6 - time*3.));
        float fade = 1. - open;
        float a = (.16 + .55*line + .3*scan) * fade * smoothstep(0.,6., vW.y + 8.);
        gl_FragColor = vec4(color*(1.+line), a);
      }`,
  });
}
export function makeBarrierMesh(b: Box, color: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0), makeBarrierMaterial(color));
  m.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2); m.frustumCulled = false; m.renderOrder = 5;
  return m;
}

export async function buildWorldView(world: World, quality: Quality, progress: (p: number) => void): Promise<WorldView> {
  const Q = QUALITY[quality];
  const root = new THREE.Group();
  const tick = () => new Promise<void>((r) => setTimeout(r, 0));
  const texCache = new Map<Mat, THREE.Texture>();
  const matCache = new Map<Mat, THREE.Material>();
  const matFor = (k: Mat) => {
    let m = matCache.get(k); if (m) return m;
    let t = texCache.get(k); if (!t) { t = makeTexture(k, Q.texSize); texCache.set(k, t); }
    m = Q.std ? new THREE.MeshStandardMaterial({ map: t, roughness: 0.92, metalness: k === 'metal' || k.startsWith('c') ? 0.25 : 0 }) : new THREE.MeshLambertMaterial({ map: t });
    matCache.set(k, m); return m;
  };

  // ---------- Işık ve gökyüzü
  const sun = new THREE.DirectionalLight(0xfff0d0, 2.6);
  sun.position.set(-120, 150, -90);
  root.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xbcd4ee, 0x56503a, 1.15);
  root.add(hemi);
  if (Q.shadows) {
    sun.castShadow = true; sun.shadow.mapSize.set(Q.shadowSize, Q.shadowSize);
    const sc = sun.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 400; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
  }
  const sky = new THREE.Mesh(new THREE.SphereGeometry(Q.far * 0.85, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sunDir: { value: new THREE.Vector3(-120, 150, -90).normalize() } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 vD; uniform vec3 sunDir;
      void main(){ float h = clamp(vD.y,0.,1.); vec3 hor = vec3(.80,.84,.86), zen = vec3(.28,.48,.74);
        vec3 c = mix(hor, zen, pow(h,.55)); float s = max(dot(vD,sunDir),0.); c += vec3(1.,.8,.5)*(pow(s,40.)*.5 + pow(s,600.)*2.);
        if (vD.y<0.) c = hor*.8; gl_FragColor = vec4(c,1.); }`,
  }));
  sky.renderOrder = -10; root.add(sky);

  // ---------- Arazi
  progress(0.05); await tick();
  const N = world.N, cell = world.cell;
  const pos = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3), uv = new Float32Array(N * N * 2);
  const H = (i: number, j: number) => world.heights[Math.max(0, Math.min(N - 1, j)) * N + Math.max(0, Math.min(N - 1, i))];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, x = -MAP_HALF + i * cell, z = -MAP_HALF + j * cell, h = H(i, j);
    pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z; uv[k * 2] = x / 7; uv[k * 2 + 1] = z / 7;
    const dx = (H(i + 1, j) - H(i - 1, j)) / (2 * cell), dz = (H(i, j + 1) - H(i, j - 1)) / (2 * cell), slope = Math.hypot(dx, dz);
    const n = rnd(i * 31.7 + j * 17.3), n2 = rnd(i * 5.3 + j * 91.1);
    let r = 0.26 + n * 0.08, g = 0.38 + n * 0.1 + n2 * 0.04, b = 0.17 + n2 * 0.05;
    if (h > 25) { const t = Math.min(1, (h - 25) / 20); r += t * 0.12; g -= t * 0.04; b += t * 0.02; }
    if (h < 0.8) { const t = Math.min(1, (0.8 - h) / 1.6); r = r + (0.5 - r) * t * 0.8; g = g + (0.44 - g) * t * 0.8; b = b + (0.3 - b) * t * 0.8; }
    if (slope > 0.45) { const t = Math.min(1, (slope - 0.45) / 0.35); r += (0.42 - r) * t; g += (0.39 - g) * t; b += (0.35 - b) * t; }
    const rd = world.roadDist(x, z);
    if (rd < 2) {
      const t = Math.min(1, (2 - rd) / 3), asphalt = Math.abs(x) < 6 || Math.abs(z) < 6;
      const cr = asphalt ? 0.2 + n * 0.03 : 0.42 + n * 0.04, cg = asphalt ? 0.2 + n * 0.03 : 0.34 + n * 0.04, cb = asphalt ? 0.21 + n * 0.03 : 0.24;
      r += (cr - r) * t; g += (cg - g) * t; b += (cb - b) * t;
    }
    col[k * 3] = r; col[k * 3 + 1] = g; col[k * 3 + 2] = b;
  }
  const tidx: number[] = [];
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i, b = a + 1, c = a + N, d = c + 1; tidx.push(a, c, b, b, c, d); }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); tg.setAttribute('color', new THREE.BufferAttribute(col, 3)); tg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  tg.setIndex(tidx); tg.computeVertexNormals();
  const detail = canvasTex(128, (g, s) => { g.fillStyle = '#bbb'; g.fillRect(0, 0, s, s); speckle(g, s, 2500, ['#ddd', '#999', '#aaa', '#cfcfcf'], 2); });
  const terrain = new THREE.Mesh(tg, Q.std ? new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 1 }) : new THREE.MeshLambertMaterial({ vertexColors: true, map: detail }));
  terrain.receiveShadow = true; root.add(terrain);

  // ---------- Su
  const waterTex = canvasTex(128, (g, s) => { g.fillStyle = '#5f9aa6'; g.fillRect(0, 0, s, s); for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(255,255,255,${0.05 + rnd(i) * 0.12})`; g.beginPath(); const y = rnd(i * 2) * s; g.moveTo(0, y); g.bezierCurveTo(s * 0.3, y + 6, s * 0.6, y - 6, s, y); g.stroke(); } });
  waterTex.repeat.set(120, 120);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(MAP_HALF * 2, MAP_HALF * 2), new THREE.MeshStandardMaterial({ map: waterTex, color: 0x6fa8b4, transparent: true, opacity: 0.8, roughness: 0.15, metalness: 0.1 }));
  water.rotation.x = -Math.PI / 2; water.position.y = WATER_LEVEL; root.add(water);
  progress(0.2); await tick();

  // ---------- Yapılar (malzeme ve 100 m'lik bölmelere göre birleştirilmiş)
  const groups = new Map<string, Acc>();
  const put = (b: Box) => {
    const key = `${b.mat}|${Math.floor((b.x0 + MAP_HALF) / 100)}|${Math.floor((b.z0 + MAP_HALF) / 100)}`;
    let a = groups.get(key); if (!a) { a = { pos: [], nor: [], uv: [], idx: [] }; groups.set(key, a); }
    appendBox(a, b);
  };
  world.boxes.forEach((b) => { if (!b.hide) put(b); }); world.decor.forEach(put);
  for (const [key, a] of groups) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(a.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2));
    g.setIndex(a.idx); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, matFor(key.split('|')[0] as Mat)); m.castShadow = Q.shadows; m.receiveShadow = Q.shadows; root.add(m);
  }
  progress(0.4); await tick();

  // ---------- Ağaçlar, kayalar, çalılar (örneklenmiş)
  const colorize = (geo: THREE.BufferGeometry, hex: number, jitter = 0.08) => {
    const c = new THREE.Color(hex), n = geo.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const j = 1 + (rnd(i * 1.37) - 0.5) * jitter * 2; arr[i * 3] = c.r * j; arr[i * 3 + 1] = c.g * j; arr[i * 3 + 2] = c.b * j; }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3)); return geo;
  };
  const nonIdx = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
  const T = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z);
  const treeGeos: THREE.BufferGeometry[] = [];
  const pine = [colorize(nonIdx(T(new THREE.CylinderGeometry(0.16, 0.28, 2.8, 6), 0, 1.4, 0)), 0x5a3f28),
    colorize(nonIdx(T(new THREE.ConeGeometry(1.6, 2.8, 7), 0, 3.4, 0)), 0x2f5a30), colorize(nonIdx(T(new THREE.ConeGeometry(1.25, 2.4, 7), 0, 4.8, 0)), 0x37663a), colorize(nonIdx(T(new THREE.ConeGeometry(0.8, 2.0, 7), 0, 6.1, 0)), 0x3f7442)];
  treeGeos.push(mergeGeometries(pine)!);
  const broad = [colorize(nonIdx(T(new THREE.CylinderGeometry(0.2, 0.3, 3.2, 6), 0, 1.6, 0)), 0x5b4530),
    colorize(nonIdx(T(new THREE.IcosahedronGeometry(1.9, 1), 0, 4.4, 0)), 0x4d7a34, 0.12), colorize(nonIdx(T(new THREE.IcosahedronGeometry(1.2, 1), 1.0, 5.4, 0.5)), 0x5b8a3c, 0.12)];
  treeGeos.push(mergeGeometries(broad)!);
  const dead = [colorize(nonIdx(T(new THREE.CylinderGeometry(0.12, 0.28, 5.2, 5), 0, 2.6, 0)), 0x6a5f55)];
  for (const [a, h] of [[0.7, 3.4], [-0.8, 4.2], [0.5, 4.8]] as const) { const br = new THREE.CylinderGeometry(0.04, 0.09, 1.8, 4); br.rotateZ(a); br.translate(a * 0.9, h, 0); dead.push(colorize(nonIdx(br), 0x6a5f55)); }
  treeGeos.push(mergeGeometries(dead)!);
  const treeMat = Q.std ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }) : new THREE.MeshLambertMaterial({ vertexColors: true });
  const dummy = new THREE.Object3D();
  const cells = new Map<string, { k: number; items: { x: number; y: number; z: number; s: number; r: number; sx?: number; sy?: number; sz?: number }[] }>();
  for (const t of world.trees) {
    const key = `${t.k}|${Math.floor((t.x + MAP_HALF) / 100)}|${Math.floor((t.z + MAP_HALF) / 100)}`;
    let c = cells.get(key); if (!c) { c = { k: t.k, items: [] }; cells.set(key, c); }
    c.items.push({ x: t.x, y: t.y, z: t.z, s: t.s, r: rnd(t.x * 3 + t.z) * 6.28 });
  }
  for (const c of cells.values()) {
    const im = new THREE.InstancedMesh(treeGeos[c.k], treeMat, c.items.length);
    c.items.forEach((it, i) => { dummy.position.set(it.x, it.y - 0.2, it.z); dummy.rotation.set(0, it.r, 0); dummy.scale.setScalar(it.s); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); im.setColorAt(i, new THREE.Color().setHSL(0.25 + (rnd(i + it.x) - 0.5) * 0.05, 0.1, 0.7 + rnd(it.z) * 0.3)); });
    im.computeBoundingSphere(); im.castShadow = Q.treeShadows; root.add(im);
  }
  // kayalar
  const rg = new THREE.IcosahedronGeometry(1, 1); const rp = rg.attributes.position;
  for (let i = 0; i < rp.count; i++) { const f = 0.8 + rnd(Math.round(rp.getX(i) * 7 + rp.getY(i) * 13 + rp.getZ(i) * 29)) * 0.4; rp.setXYZ(i, rp.getX(i) * f, rp.getY(i) * f * 0.8, rp.getZ(i) * f); }
  rg.computeVertexNormals();
  const rockGeo = colorize(nonIdx(rg), 0x7d7a74, 0.12);
  if (world.rocks.length) {
    const im = new THREE.InstancedMesh(rockGeo, treeMat, world.rocks.length);
    world.rocks.forEach((r, i) => { dummy.position.set(r.x, r.y + r.sy * 0.25, r.z); dummy.rotation.set(0, r.r, 0); dummy.scale.set(r.sx * 0.9, r.sy, r.sz * 0.9); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); im.setColorAt(i, new THREE.Color().setHSL(0.09, 0.05, 0.6 + rnd(i) * 0.4)); });
    im.castShadow = Q.shadows; im.computeBoundingSphere(); root.add(im);
  }
  const bushes = world.props.filter((p) => p.t === 'bush');
  if (bushes.length && Q.bush) {
    const bg = colorize(nonIdx(T(new THREE.IcosahedronGeometry(0.7, 0), 0, 0.35, 0)), 0x4a7036, 0.15);
    const im = new THREE.InstancedMesh(bg, treeMat, bushes.length);
    bushes.forEach((b, i) => { dummy.position.set(b.x, b.y, b.z); dummy.rotation.set(0, b.r, 0); dummy.scale.set(b.s, b.s * 0.8, b.s); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); im.setColorAt(i, new THREE.Color().setHSL(0.24 + rnd(i) * 0.06, 0.2, 0.6 + rnd(i * 3) * 0.4)); });
    im.computeBoundingSphere(); root.add(im);
  }
  progress(0.65); await tick();

  // ---------- Küçük objeler
  const std = (c: number, rough = 0.7, metal = 0.3) => (Q.std ? new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal }) : new THREE.MeshLambertMaterial({ color: c }));
  const mats = { barrel: [std(0x8a2d22), std(0x2c4a78), std(0x6b6b2e)], dark: std(0x222426), metal: std(0x5d6468), lampGlow: new THREE.MeshBasicMaterial({ color: 0xffe9a8 }), tent: std(0x59603f, 0.95, 0), wood: std(0x6e5232, 0.9, 0), red: new THREE.MeshBasicMaterial({ color: 0xff3030 }), crate: std(0x3d6f4b, 0.8, 0) };
  const barrelGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.9, 10);
  for (const p of world.props) {
    if (p.t === 'bush') continue;
    const g = new THREE.Group(); g.position.set(p.x, p.y, p.z); g.rotation.y = p.r;
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.castShadow = Q.shadows; g.add(me); return me; };
    switch (p.t) {
      case 'barrel': add(barrelGeo, mats.barrel[Math.floor(rnd(p.x + p.z) * 3)], 0, 0.45, 0); break;
      case 'lamp': add(new THREE.CylinderGeometry(0.06, 0.09, 5, 6), mats.dark, 0, 2.5, 0); add(new THREE.BoxGeometry(0.9, 0.08, 0.12), mats.dark, 0.4, 5, 0); add(new THREE.BoxGeometry(0.3, 0.1, 0.2), mats.lampGlow, 0.8, 4.94, 0); break;
      case 'pylon': add(new THREE.BoxGeometry(0.6, 18, 0.6), mats.metal, 0, 9, 0); add(new THREE.BoxGeometry(6, 0.3, 0.3), mats.metal, 0, 16, 0); add(new THREE.BoxGeometry(4, 0.3, 0.3), mats.metal, 0, 13, 0); break;
      case 'tent': { const t = add(new THREE.ConeGeometry(3.4, 2.4, 4), mats.tent, 0, 1.2, 0); t.rotation.y = Math.PI / 4; break; }
      case 'wheels': for (const [wx, wz] of [[-1.3, 0.9], [1.3, 0.9], [-1.3, -0.9], [1.3, -0.9]]) { const w = add(new THREE.CylinderGeometry(0.33, 0.33, 0.25, 10), mats.dark, wx, 0.33, wz); w.rotation.x = Math.PI / 2; } break;
      case 'bogie': add(new THREE.BoxGeometry(2.6, 0.5, 2.4), mats.dark, 0, 0.3, 0); break;
      case 'antenna': add(new THREE.CylinderGeometry(0.05, 0.12, 6, 6), mats.metal, 0, 3, 0); add(new THREE.SphereGeometry(0.15, 6, 6), mats.red, 0, 6.1, 0); break;
      case 'crateshop': add(new THREE.BoxGeometry(2.2, 0.9, 1.1), mats.crate, 0, 0.45, 0); add(new THREE.BoxGeometry(2.3, 0.1, 1.2), mats.wood, 0, 0.95, 0); break;
    }
    root.add(g);
  }
  // tabelalar
  for (const s of world.signs) {
    const tex = canvasTex(512, (g, sz) => {
      g.fillStyle = '#1d2226'; g.fillRect(0, 0, sz, sz); g.strokeStyle = '#e8c547'; g.lineWidth = 10; g.strokeRect(8, 8, sz - 16, sz - 16);
      g.fillStyle = '#f3ecd0'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const words = s.text.split(' '); const lines: string[] = []; let cur = '';
      g.font = 'bold 56px sans-serif';
      for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > sz - 60 && cur) { lines.push(cur); cur = w; } else cur = t; }
      lines.push(cur);
      lines.forEach((l, i) => g.fillText(l, sz / 2, sz / 2 + (i - (lines.length - 1) / 2) * 66));
    });
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    m.position.set(s.x, s.y, s.z); m.rotation.y = s.r; root.add(m);
    if (s.y < 4) { for (const dx of [-s.w / 2 + 0.2, s.w / 2 - 0.2]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, s.y, 5), mats.dark); post.position.set(s.x + Math.cos(s.r) * dx, s.y / 2 - 0.5, s.z - Math.sin(s.r) * dx); root.add(post); } }
  }
  progress(0.85); await tick();

  // ---------- Harita sınırı (yaklaşınca belirir)
  const boundary: THREE.Mesh[] = [];
  const bmat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { cam: { value: new THREE.Vector3() }, time: { value: 0 } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
    fragmentShader: `varying vec3 vW; uniform vec3 cam; uniform float time;
      void main(){ float d = distance(cam.xz, vW.xz); float a = smoothstep(60.,5.,d); float st = step(.5, fract((vW.x+vW.z)*.25 + vW.y*.1 - time*.3));
        gl_FragColor = vec4(1.,.25,.2, a*(.18+.22*st)); }`,
  });
  for (const [x, z, ry] of [[0, -MAP_HALF + 1, 0], [0, MAP_HALF - 1, 0], [-MAP_HALF + 1, 0, Math.PI / 2], [MAP_HALF - 1, 0, Math.PI / 2]] as const) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(MAP_HALF * 2, 60), bmat); m.position.set(x, 25, z); m.rotation.y = ry; m.frustumCulled = false; m.renderOrder = 4; root.add(m); boundary.push(m);
  }
  progress(1);
  return {
    root, sun, water, sky, boundary,
    update(t, cam) {
      (bmat.uniforms.cam.value as THREE.Vector3).copy(cam); bmat.uniforms.time.value = t;
      waterTex.offset.set(t * 0.004, t * 0.002);
      sky.position.copy(cam);
    },
    dispose() {
      root.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
      for (const m of matCache.values()) m.dispose(); for (const t of texCache.values()) t.dispose();
    },
  };
}
