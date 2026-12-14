'use client';
// Prosedürel silah modelleri, oyuncu/zombi gövdeleri ve birinci şahıs silah-kol modeli.
import * as THREE from 'three';
import { WEAPON_LIST } from '../../shared/config';
import { TEAM_ICON } from '../../shared/story';

const M = {
  metal: new THREE.MeshStandardMaterial({ color: 0x2b2e32, metalness: 0.8, roughness: 0.4 }),
  poly: new THREE.MeshStandardMaterial({ color: 0x1b1c1e, metalness: 0.2, roughness: 0.7 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x6d4526, metalness: 0, roughness: 0.75 }),
  tan: new THREE.MeshStandardMaterial({ color: 0x8a7a58, metalness: 0.2, roughness: 0.6 }),
  green: new THREE.MeshStandardMaterial({ color: 0x3d4a38, metalness: 0.2, roughness: 0.6 }),
  silver: new THREE.MeshStandardMaterial({ color: 0xb4b8bc, metalness: 0.9, roughness: 0.3 }),
  lens: new THREE.MeshStandardMaterial({ color: 0x4488ff, metalness: 0.9, roughness: 0.1, emissive: 0x112244 }),
  skin: new THREE.MeshStandardMaterial({ color: 0xc99a76, roughness: 0.9 }),
};
type Kind = 'metal' | 'poly' | 'wood' | 'tan' | 'green' | 'silver';
interface WP { len: number; bar: number; stock: 'none' | 'wood' | 'poly' | 'wire' | 'bull'; mag: 'none' | 'curved' | 'straight' | 'box' | 'drum'; magL: number; body: Kind; hand: number; handM: Kind; scope: 0 | 1 | 2 | 3; pump?: boolean; tube?: number; bipod?: boolean; pistol?: 'slide' | 'revolver'; fat?: number }
const P: Record<string, WP> = {
  akm: { len: 0.5, bar: 0.2, stock: 'wood', mag: 'curved', magL: 0.24, body: 'metal', hand: 0.26, handM: 'wood', scope: 0 },
  m4a1: { len: 0.5, bar: 0.22, stock: 'poly', mag: 'straight', magL: 0.18, body: 'poly', hand: 0.28, handM: 'poly', scope: 3 },
  scar: { len: 0.55, bar: 0.18, stock: 'poly', mag: 'straight', magL: 0.18, body: 'tan', hand: 0.3, handM: 'tan', scope: 3 },
  aug: { len: 0.46, bar: 0.14, stock: 'bull', mag: 'straight', magL: 0.17, body: 'green', hand: 0.2, handM: 'green', scope: 1 },
  mp5: { len: 0.36, bar: 0.1, stock: 'wire', mag: 'curved', magL: 0.2, body: 'metal', hand: 0.2, handM: 'poly', scope: 0 },
  ump: { len: 0.4, bar: 0.08, stock: 'wire', mag: 'straight', magL: 0.17, body: 'poly', hand: 0.16, handM: 'poly', scope: 0 },
  vector: { len: 0.32, bar: 0.06, stock: 'wire', mag: 'straight', magL: 0.2, body: 'tan', hand: 0.16, handM: 'tan', scope: 3, fat: 1.35 },
  pump: { len: 0.42, bar: 0.5, stock: 'wood', mag: 'none', magL: 0, body: 'metal', hand: 0.0, handM: 'wood', scope: 0, pump: true, tube: 0.45 },
  semishot: { len: 0.5, bar: 0.42, stock: 'poly', mag: 'none', magL: 0, body: 'poly', hand: 0.3, handM: 'poly', scope: 0, tube: 0.42 },
  awp: { len: 0.62, bar: 0.4, stock: 'poly', mag: 'straight', magL: 0.08, body: 'green', hand: 0.3, handM: 'green', scope: 2, bipod: true },
  scout: { len: 0.5, bar: 0.34, stock: 'wood', mag: 'straight', magL: 0.07, body: 'metal', hand: 0.25, handM: 'wood', scope: 1 },
  m249: { len: 0.62, bar: 0.36, stock: 'poly', mag: 'box', magL: 0.16, body: 'poly', hand: 0.32, handM: 'poly', scope: 0, bipod: true, fat: 1.3 },
  glock: { len: 0.2, bar: 0.0, stock: 'none', mag: 'straight', magL: 0.1, body: 'poly', hand: 0, handM: 'poly', scope: 0, pistol: 'slide' },
  usp: { len: 0.23, bar: 0.04, stock: 'none', mag: 'straight', magL: 0.1, body: 'metal', hand: 0, handM: 'metal', scope: 0, pistol: 'slide' },
  p250: { len: 0.21, bar: 0.0, stock: 'none', mag: 'straight', magL: 0.1, body: 'tan', hand: 0, handM: 'tan', scope: 0, pistol: 'slide' },
  deagle: { len: 0.26, bar: 0.03, stock: 'none', mag: 'straight', magL: 0.1, body: 'silver', hand: 0, handM: 'silver', scope: 0, pistol: 'slide', fat: 1.3 },
  revolver: { len: 0.16, bar: 0.14, stock: 'none', mag: 'none', magL: 0, body: 'silver', hand: 0, handM: 'wood', scope: 0, pistol: 'revolver' },
};

const flashTex = (() => {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, 'rgba(255,250,210,1)'); gr.addColorStop(0.3, 'rgba(255,190,80,.85)'); gr.addColorStop(1, 'rgba(255,100,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(255,230,150,.9)'; g.lineWidth = 3; for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.28; g.beginPath(); g.moveTo(32, 32); g.lineTo(32 + Math.cos(a) * 31, 32 + Math.sin(a) * 31); g.stroke(); }
  return new THREE.CanvasTexture(c);
})();
export const makeFlash = (size = 0.3) => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  s.scale.set(size, size, size); s.visible = false; return s;
};

export interface WeaponModel extends THREE.Group { userData: { muzzle: THREE.Vector3; mag?: THREE.Mesh; slide?: THREE.Mesh; pumpPart?: THREE.Mesh; scoped: boolean } }

export function buildWeapon(id: string): WeaponModel {
  const g = new THREE.Group() as WeaponModel;
  const box = (w: number, h: number, l: number, x: number, y: number, z: number, m: THREE.Material) => { const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m); me.position.set(x, y, z); g.add(me); return me; };
  const cyl = (r: number, l: number, x: number, y: number, z: number, m: THREE.Material) => { const me = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 8), m); me.rotation.x = Math.PI / 2; me.position.set(x, y, z); g.add(me); return me; };
  if (id === 'knife') {
    box(0.025, 0.03, 0.12, 0, 0, 0.02, M.poly); const bl = box(0.008, 0.035, 0.22, 0, 0.005, -0.14, M.silver); bl.rotation.x = 0.02;
    g.userData = { muzzle: new THREE.Vector3(0, 0, -0.3), scoped: false }; return g;
  }
  const p = P[id] ?? P.glock, mat = M[p.body], fat = p.fat ?? 1;
  const zc = -p.len * 0.2;
  let mag: THREE.Mesh | undefined, slide: THREE.Mesh | undefined, pumpPart: THREE.Mesh | undefined;
  if (p.pistol) {
    box(0.034, 0.05, p.len * 0.9, 0, 0.0, -p.len * 0.35, M.poly);
    if (p.pistol === 'slide') {
      slide = box(0.034 * fat, 0.042 * fat, p.len, 0, 0.042, -p.len * 0.38, mat);
      cyl(0.008, p.bar + 0.02, 0, 0.04, -p.len * 0.9 - p.bar / 2 + 0.03, M.metal);
    } else {
      cyl(0.03, 0.05, 0, 0.012, -0.05, M.silver); cyl(0.009, p.bar + 0.1, 0, 0.03, -0.17, M.silver);
      box(0.026, 0.03, 0.04, 0, 0.055, 0.0, M.silver);
    }
    const grip = box(0.032, 0.11, 0.045, 0, -0.07, 0.03, p.pistol === 'revolver' ? M.wood : M.poly); grip.rotation.x = 0.2;
    if (p.mag !== 'none') mag = box(0.026, p.magL, 0.034, 0, -0.1, 0.03, M.metal);
    g.userData = { muzzle: new THREE.Vector3(0, 0.04, -p.len * 0.88 - p.bar), mag, slide, scoped: false };
    return g;
  }
  box(0.052 * fat, 0.075 * fat, p.len, 0, 0.0, zc, mat); // gövde
  box(0.04, 0.02, p.len * 0.8, 0, 0.048, zc, M.metal); // üst ray
  cyl(0.0105, p.bar + p.len * 0.3, 0, 0.012, zc - p.len / 2 - p.bar / 2 + 0.05, M.metal);
  if (p.tube) cyl(0.014, p.tube, 0, -0.03, zc - p.len / 2 - p.tube / 2 + 0.08, M.metal);
  if (p.hand > 0) box(0.058 * fat, 0.06 * fat, p.hand, 0, -0.006, zc - p.len / 2 - p.hand / 2 + 0.05, M[p.handM]);
  if (p.pump) pumpPart = box(0.06, 0.05, 0.16, 0, -0.03, zc - p.len / 2 - 0.1, M.wood);
  const gr = box(0.03, 0.09, 0.04, 0, -0.075, 0.02, M.poly); gr.rotation.x = 0.3;
  if (p.stock !== 'none') {
    const sm = p.stock === 'wood' ? M.wood : M.poly;
    if (p.stock === 'wire') { box(0.012, 0.012, 0.2, 0.014, 0.0, zc + p.len / 2 + 0.1, M.metal); box(0.012, 0.012, 0.2, -0.014, 0.0, zc + p.len / 2 + 0.1, M.metal); box(0.04, 0.07, 0.02, 0, 0, zc + p.len / 2 + 0.2, M.poly); }
    else if (p.stock === 'bull') box(0.05, 0.08, 0.16, 0, -0.005, zc + p.len / 2 + 0.07, sm);
    else { const st = box(0.045, 0.09, 0.24, 0, -0.012, zc + p.len / 2 + 0.12, sm); st.rotation.x = -0.05; }
  }
  if (p.mag === 'curved') { mag = box(0.03, p.magL, 0.05, 0, -0.1, zc - 0.03, M.metal); mag.rotation.x = 0.35; }
  else if (p.mag === 'straight') mag = box(0.03, p.magL, 0.045, 0, -0.1, zc - 0.03, M.metal);
  else if (p.mag === 'box') mag = box(0.09, p.magL, 0.11, 0, -0.12, zc, M.green);
  if (p.bipod) { box(0.01, 0.1, 0.01, 0.03, -0.06, zc - p.len / 2 - p.hand * 0.6, M.metal).rotation.z = 0.5; box(0.01, 0.1, 0.01, -0.03, -0.06, zc - p.len / 2 - p.hand * 0.6, M.metal).rotation.z = -0.5; }
  if (p.scope === 3) { box(0.03, 0.035, 0.07, 0, 0.078, zc - 0.05, M.poly); box(0.022, 0.022, 0.003, 0, 0.082, zc - 0.088, M.lens); }
  else if (p.scope >= 1) {
    const r = p.scope === 2 ? 0.026 : 0.021, l = p.scope === 2 ? 0.32 : 0.22;
    cyl(r, l, 0, 0.08, zc - 0.02, M.poly); cyl(r * 1.35, 0.05, 0, 0.08, zc - 0.02 - l / 2, M.poly); cyl(r * 1.2, 0.04, 0, 0.08, zc - 0.02 + l / 2, M.poly);
    const lens = cyl(r * 0.85, 0.004, 0, 0.08, zc - 0.02 - l / 2 - 0.026, M.lens); void lens;
  } else { box(0.006, 0.025, 0.006, 0, 0.065, zc - p.len / 2 - 0.02, M.metal); box(0.016, 0.02, 0.006, 0, 0.062, zc + p.len / 2 - 0.05, M.metal); }
  g.userData = { muzzle: new THREE.Vector3(0, 0.012, zc - p.len / 2 - p.bar - 0.03), mag, pumpPart, scoped: p.scope === 1 || p.scope === 2 };
  return g;
}

// ------------------------------------------------------------------ gövde modelleri
const TEAM_COL = [{ vest: 0x4c6a3b, accent: 0xe08a2e, pants: 0x3a3f36, helmet: 0x3d5430 }, { vest: 0x2d3d57, accent: 0x38c6e0, pants: 0x23272e, helmet: 0x1f2b3f }];
const ZCOL = [{ skin: 0x7f9072, cloth: 0x4d4034 }, { skin: 0xaab08e, cloth: 0x6a2f2f }, { skin: 0x6a7a5e, cloth: 0x2c2f33 }, { skin: 0x5a6a50, cloth: 0x201a18 }];
const ZS = [1, 0.93, 1.3, 2.1];
const lam = (c: number) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0.05 });

function nameTag(name: string, team: number) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(8,12,16,.6)'; g.fillRect(0, 12, 256, 40); g.font = 'bold 26px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = team === 0 ? '#f0a548' : '#4fd2ec'; g.fillText(`${TEAM_ICON[team] ?? ''} ${name}`, 128, 33);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.scale.set(1.6, 0.4, 1); s.renderOrder = 10; return s;
}

export class Rig {
  group = new THREE.Group();
  upper = new THREE.Group();
  armL = new THREE.Group(); armR = new THREE.Group(); legL = new THREE.Group(); legR = new THREE.Group();
  weapon: WeaponModel | null = null; weaponId = -1;
  flash = makeFlash(0.35); flashT = 0;
  tag: THREE.Sprite | null = null;
  phase = Math.random() * 6; deadAt = -1; zombie: boolean; type: number; scale: number;
  constructor(kind: 'human' | 'zombie', public team: number, type = 0, name = '') {
    this.zombie = kind === 'zombie'; this.type = type;
    const z = this.zombie, sc = z ? ZS[type] ?? 1 : 1; this.scale = sc;
    const col = TEAM_COL[team] ?? TEAM_COL[0], zc = ZCOL[type] ?? ZCOL[0];
    const skin = lam(z ? zc.skin : 0xc99a76), vest = lam(z ? zc.cloth : col.vest), pants = lam(z ? 0x2c2a26 : col.pants);
    const part = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, zz: number, parent: THREE.Object3D) => { const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); me.position.set(x, y, zz); me.castShadow = true; parent.add(me); return me; };
    this.upper.position.y = 1.0; this.group.add(this.upper);
    const wide = type === 2 ? 1.35 : type === 3 ? 1.25 : 1;
    part(0.44 * wide, 0.56, 0.26 * (type >= 2 ? 1.3 : 1), vest, 0, 0.25, 0, this.upper);
    if (!z) { part(0.46, 0.12, 0.28, lam(col.accent), 0, 0.42, 0, this.upper).scale.set(1, 0.5, 1); part(0.14, 0.2, 0.05, lam(col.accent), 0.1, 0.3, -0.14, this.upper); }
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), skin); head.position.set(0, 0.69, 0); head.castShadow = true; this.upper.add(head);
    if (!z) { const hm = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), lam(col.helmet)); hm.position.set(0, 0.7, 0); this.upper.add(hm); }
    else {
      const eye = new THREE.MeshBasicMaterial({ color: type === 1 ? 0xff2a1a : 0xd8d060 });
      part(0.04, 0.02, 0.02, eye, 0.04, 0.7, -0.11, this.upper); part(0.04, 0.02, 0.02, eye, -0.04, 0.7, -0.11, this.upper);
      if (type === 2) { part(0.5, 0.25, 0.32, lam(0x303438), 0, 0.35, 0, this.upper); part(0.2, 0.14, 0.2, lam(0x303438), 0, 0.78, 0, this.upper); }
      if (type === 3) { part(0.3, 0.3, 0.05, new THREE.MeshBasicMaterial({ color: 0xff3a1a }), 0, 0.3, -0.16, this.upper); for (let i = 0; i < 5; i++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.3, 5), lam(0x1a1412)); sp.position.set((i - 2) * 0.1, 0.55, 0.16); sp.rotation.x = 0.6; this.upper.add(sp); } }
    }
    for (const [arm, sx] of [[this.armL, -1], [this.armR, 1]] as const) {
      arm.position.set(0.28 * sx * wide, 0.48, 0); this.upper.add(arm);
      part(0.1 * (type >= 2 ? 1.4 : 1), 0.52, 0.1 * (type >= 2 ? 1.4 : 1), z ? skin : vest, 0, -0.24, 0, arm);
      part(0.09, 0.1, 0.09, skin, 0, -0.52, 0, arm);
    }
    for (const [leg, sx] of [[this.legL, -1], [this.legR, 1]] as const) {
      leg.position.set(0.1 * sx * wide, 0.9, 0); this.group.add(leg);
      part(0.16 * (type >= 2 ? 1.3 : 1), 0.86, 0.17, pants, 0, -0.43, 0, leg);
    }
    this.group.scale.setScalar(sc);
    this.group.add(this.flash);
    if (!z) { this.armR.rotation.x = -1.35; this.armL.rotation.x = -1.45; this.armL.rotation.z = -0.35; this.armR.rotation.z = 0.2; }
    if (name) { this.tag = nameTag(name, team); this.tag.position.set(0, 2.25, 0); this.group.add(this.tag); }
  }
  setWeapon(id: number) {
    if (this.zombie || id === this.weaponId) return;
    this.weaponId = id;
    if (this.weapon) this.upper.remove(this.weapon);
    const def = WEAPON_LIST[id]; if (!def) return;
    this.weapon = buildWeapon(def.id);
    this.weapon.position.set(0.12, 0.32, -0.12); this.weapon.scale.setScalar(def.cls === 'knife' ? 1.3 : 1.05);
    this.upper.add(this.weapon);
    this.flash.position.copy(this.weapon.userData.muzzle).multiplyScalar(1.05).add(this.weapon.position).add(new THREE.Vector3(0, 1.0, 0));
    this.flash.parent?.remove(this.flash); this.upper.add(this.flash); this.flash.position.copy(this.weapon.userData.muzzle).multiplyScalar(1.05).add(this.weapon.position);
  }
  addTag(name: string) { if (this.tag) return; this.tag = nameTag(name, this.team); this.tag.position.set(0, 2.25, 0); this.group.add(this.tag); }
  muzzleWorld(out: THREE.Vector3) { return this.flash.getWorldPosition(out); }
  kick() { this.flashT = 0.06; this.flash.visible = true; this.flash.material.rotation = Math.random() * 6; }
  update(dt: number, speed: number, crouch: boolean, alive: boolean, now: number, pitch: number, attack = false, sprint = false) {
    this.phase += dt * (this.zombie ? 5.5 : 7.5) * Math.min(1.6, 0.4 + speed / 4);
    const sw = Math.min(1, speed / 3.5) * (this.zombie ? 0.8 : 0.9);
    this.legL.rotation.x = Math.sin(this.phase) * sw; this.legR.rotation.x = -Math.sin(this.phase) * sw;
    if (this.zombie) {
      this.upper.rotation.x = (this.type === 1 ? 0.45 : 0.22) + Math.sin(this.phase * 0.5) * 0.05;
      const a = attack ? -1.0 + Math.sin(now * 14) * 0.7 : -1.45;
      this.armL.rotation.x = a + Math.sin(this.phase) * 0.1; this.armR.rotation.x = a - Math.sin(this.phase) * 0.1;
      this.group.scale.y = this.scale * (this.type === 0 ? 0.97 + Math.sin(this.phase) * 0.02 : 1);
    } else {
      this.upper.rotation.x = Math.max(-0.7, Math.min(0.7, pitch * 0.55));
      if (sprint) this.upper.rotation.x += 0.12;
      this.group.scale.y = crouch ? 0.74 : 1;
    }
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.visible = false; }
    if (!alive) {
      if (this.deadAt < 0) this.deadAt = now;
      const t = Math.min(1, (now - this.deadAt) / 0.45);
      this.group.rotation.x = -t * Math.PI / 2;
      if (this.tag) this.tag.visible = false;
    } else { this.deadAt = -1; this.group.rotation.x = 0; if (this.tag) this.tag.visible = true; }
  }
  dispose() { this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); }); }
}

// ------------------------------------------------------------------ birinci şahıs
export class ViewModel {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
  root = new THREE.Group();
  weapon: WeaponModel | null = null;
  flash = makeFlash(0.22);
  light = new THREE.PointLight(0xffa850, 0, 1.5);
  armR: THREE.Mesh; armL: THREE.Mesh;
  flashT = 0; kickZ = 0; kickR = 0; id = '';
  constructor(team: number) {
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.2)); const d = new THREE.DirectionalLight(0xfff0d8, 2); d.position.set(0.5, 1, 0.8); this.scene.add(d, this.light);
    this.scene.add(this.root); this.root.add(this.flash);
    const sleeve = new THREE.MeshStandardMaterial({ color: TEAM_COL[team]?.vest ?? 0x445544, roughness: 0.9 });
    this.armR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.4), sleeve); this.armL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.4), sleeve);
    const hand = (parent: THREE.Mesh) => { const h = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.065, 0.09), M.skin); h.position.z = -0.22; parent.add(h); };
    hand(this.armR); hand(this.armL);
    this.root.add(this.armR, this.armL);
  }
  setWeapon(id: string) {
    if (id === this.id) return; this.id = id;
    if (this.weapon) this.root.remove(this.weapon);
    this.weapon = buildWeapon(id); this.root.add(this.weapon);
    const knife = id === 'knife', pistol = !!P[id]?.pistol;
    this.armR.position.set(0.02, -0.07, 0.15); this.armR.rotation.set(0.25, 0.0, 0);
    if (knife) { this.armL.visible = false; } else { this.armL.visible = true; this.armL.position.set(-0.07, -0.08, pistol ? 0.05 : -0.17); this.armL.rotation.set(0.3, pistol ? -0.4 : 0.35, 0); }
    this.flash.position.copy(this.weapon.userData.muzzle);
  }
  fire(strength = 1) { this.kickZ = Math.min(0.09, this.kickZ + 0.03 * strength); this.kickR = Math.min(0.25, this.kickR + 0.06 * strength); this.flashT = 0.05; this.flash.visible = true; this.flash.material.rotation = Math.random() * 6; this.flash.scale.setScalar(0.18 + Math.random() * 0.12); this.light.intensity = 2.5; this.light.position.copy(this.weapon?.userData.muzzle ?? new THREE.Vector3()); }
  update(dt: number, s: { ads: number; reload: number; speed: number; t: number; sw: number; crouch: boolean; hideScope: boolean; air: boolean }, def: { cls: string }) {
    const w = this.weapon; if (!w) return;
    this.kickZ *= Math.exp(-14 * dt); this.kickR *= Math.exp(-11 * dt);
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) { this.flash.visible = false; this.light.intensity = 0; } }
    const hipX = def.cls === 'pistol' ? 0.12 : 0.17, hipY = -0.15, hipZ = -0.34, adsY = def.cls === 'pistol' ? -0.09 : -0.095, adsZ = -0.3 + (w.userData.scoped ? 0.04 : 0);
    const a = s.ads;
    const bob = Math.min(1, s.speed / 5) * (s.air ? 0.2 : 1) * (1 - a * 0.8);
    const bx = Math.sin(s.t * 7) * 0.008 * bob, by = Math.abs(Math.cos(s.t * 7)) * 0.01 * bob;
    let x = hipX * (1 - a) + bx, y = hipY * (1 - a) + adsY * a + by, z = hipZ * (1 - a) + adsZ * a + this.kickZ;
    let rx = this.kickR, ry = 0, rz = 0;
    const rl = s.reload;
    if (rl > 0) { const k = Math.sin(Math.min(1, rl) * Math.PI); y -= 0.1 * k; rx += -0.5 * k; rz += 0.45 * k; x -= 0.03 * k; const m = w.userData.mag; if (m) { const d = Math.max(0, Math.sin((rl - 0.25) * Math.PI * 1.6)); m.position.y = -0.1 - 0.12 * d * (rl > 0.25 && rl < 0.7 ? 1 : 0); } }
    else if (w.userData.mag) w.userData.mag.position.y = P[this.id]?.pistol ? -0.1 : -0.1;
    if (s.sw < 1) { const k = 1 - s.sw; y -= 0.25 * k; rx -= 0.8 * k; }
    if (s.crouch) y += 0.01;
    this.root.position.set(x, y, z); this.root.rotation.set(rx, ry, rz);
    w.visible = !s.hideScope;
    this.armR.visible = this.armL.visible && !s.hideScope || !s.hideScope;
    this.root.visible = !s.hideScope;
  }
}
