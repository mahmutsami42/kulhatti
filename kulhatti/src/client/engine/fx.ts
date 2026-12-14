'use client';
import * as THREE from 'three';

export class FX {
  private tr: { m: THREE.Mesh; from: THREE.Vector3; dir: THREE.Vector3; len: number; t: number; on: boolean }[] = [];
  private trI = 0;
  private MAXP = 360;
  private pos = new Float32Array(360 * 3);
  private col = new Float32Array(360 * 3);
  private vel = new Float32Array(360 * 3);
  private life = new Float32Array(360);
  private grav = new Float32Array(360);
  private pI = 0;
  private pts: THREE.Points;
  constructor(scene: THREE.Scene) {
    const geo = new THREE.BoxGeometry(0.025, 0.025, 1); geo.translate(0, 0, -0.5);
    const mat = new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 40; i++) { const m = new THREE.Mesh(geo, mat); m.visible = false; m.frustumCulled = false; scene.add(m); this.tr.push({ m, from: new THREE.Vector3(), dir: new THREE.Vector3(), len: 0, t: 0, on: false }); }
    for (let i = 0; i < this.MAXP; i++) this.pos[i * 3 + 1] = -1000;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true }));
    this.pts.frustumCulled = false; scene.add(this.pts);
  }
  tracer(from: THREE.Vector3, to: THREE.Vector3) {
    const t = this.tr[this.trI++ % this.tr.length];
    t.from.copy(from); t.dir.copy(to).sub(from); t.len = t.dir.length(); if (t.len < 1) return; t.dir.normalize(); t.t = 0; t.on = true; t.m.visible = true;
  }
  /** kind: 0 kıvılcım, 1 toz, 2 kan, 3 ateş topu */
  burst(p: { x: number; y: number; z: number }, kind: number, n: number, nx = 0, ny = 1, nz = 0) {
    const cols = [[1, 0.85, 0.4], [0.55, 0.47, 0.35], [0.6, 0.04, 0.04], [1, 0.5, 0.15]][kind] ?? [1, 1, 1];
    for (let i = 0; i < n; i++) {
      const k = this.pI++ % this.MAXP;
      this.pos[k * 3] = p.x; this.pos[k * 3 + 1] = p.y; this.pos[k * 3 + 2] = p.z;
      const sp = (kind === 1 ? 1.5 : 3.5) * (0.3 + Math.random());
      this.vel[k * 3] = (nx + (Math.random() - 0.5) * 1.4) * sp; this.vel[k * 3 + 1] = (ny + Math.random() * 0.8) * sp; this.vel[k * 3 + 2] = (nz + (Math.random() - 0.5) * 1.4) * sp;
      this.col[k * 3] = cols[0]; this.col[k * 3 + 1] = cols[1]; this.col[k * 3 + 2] = cols[2];
      this.life[k] = (kind === 1 ? 0.7 : 0.45) * (0.5 + Math.random()); this.grav[k] = kind === 1 ? 0.5 : kind === 3 ? -1 : 9;
    }
  }
  update(dt: number) {
    for (const t of this.tr) {
      if (!t.on) continue;
      t.t += dt;
      const head = Math.min(t.len, 320 * t.t), tail = Math.max(0, head - 12);
      if (tail >= t.len) { t.on = false; t.m.visible = false; continue; }
      t.m.position.copy(t.from).addScaledVector(t.dir, head); t.m.scale.set(1, 1, Math.max(0.05, head - tail));
      t.m.lookAt(t.from.x + t.dir.x * 1000, t.from.y + t.dir.y * 1000, t.from.z + t.dir.z * 1000);
    }
    let dirty = false;
    for (let i = 0; i < this.MAXP; i++) {
      if (this.life[i] <= 0) continue;
      dirty = true; this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -1000; continue; }
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    if (dirty) { this.pts.geometry.attributes.position.needsUpdate = true; this.pts.geometry.attributes.color.needsUpdate = true; }
  }
}
