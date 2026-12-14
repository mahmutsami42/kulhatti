'use client';
// Mini harita: sabit arazi/bina önbelleği + dinamik oyuncu/hedef simgeleri.
import { MAP_HALF } from '../../shared/config';
import type { World } from '../../shared/world';
import type { EntSnap, ZSnap } from '../../shared/types';

const TEAM_COL = ['#f0a548', '#4fd2ec'];

export class Minimap {
  off: HTMLCanvasElement;
  constructor(private world: World) {
    const S = 512, k = S / (MAP_HALF * 2);
    this.off = document.createElement('canvas'); this.off.width = this.off.height = S;
    const g = this.off.getContext('2d')!;
    const img = g.createImageData(S, S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = -MAP_HALF + i / k, z = -MAP_HALF + j / k, h = world.heightAt(x, z);
      const hx = world.heightAt(x + 3, z) - world.heightAt(x - 3, z), hz = world.heightAt(x, z + 3) - world.heightAt(x, z - 3);
      const shade = Math.max(0.55, Math.min(1.35, 1 + (-hx * 0.5 - hz * 0.35) * 0.18));
      let r = 78, gg = 98, b = 62;
      if (h < -0.3) { r = 54; gg = 98; b = 116; } else if (h < 0.7) { r = 150; gg = 140; b = 100; } else if (h > 25) { r = 110; gg = 108; b = 90; }
      if (world.roadDist(x, z) < 0.5) { r = 110; gg = 108; b = 104; }
      const o = (j * S + i) * 4;
      img.data[o] = Math.min(255, r * shade); img.data[o + 1] = Math.min(255, gg * shade); img.data[o + 2] = Math.min(255, b * shade); img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    g.fillStyle = 'rgba(30,30,30,.85)';
    for (const b of world.boxes) { if (b.hide || b.y1 - b.y0 < 2 || b.x1 - b.x0 > 100 || b.mat === 'wood') continue; g.fillRect((b.x0 + MAP_HALF) * k, (b.z0 + MAP_HALF) * k, Math.max(1, (b.x1 - b.x0) * k), Math.max(1, (b.z1 - b.z0) * k)); }
    g.fillStyle = 'rgba(25,55,25,.7)';
    for (const t of world.trees) g.fillRect((t.x + MAP_HALF) * k, (t.z + MAP_HALF) * k, 1.4, 1.4);
  }

  draw(ctx: CanvasRenderingContext2D, S: number, st: { px: number; pz: number; yaw: number; ents: EntSnap[]; zs: ZSnap[]; me: number; team: number; obj: Record<string, unknown>; mode: string; radius: number; shops: { x: number; z: number }[] }) {
    const s = S / (2 * st.radius), R = S / 2;
    ctx.save(); ctx.clearRect(0, 0, S, S);
    ctx.beginPath(); ctx.arc(R, R, R - 1, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#0b0f12'; ctx.fillRect(0, 0, S, S);
    ctx.save(); ctx.translate(R, R); ctx.rotate(st.yaw); ctx.scale(s, s);
    ctx.drawImage(this.off, -MAP_HALF - st.px, -MAP_HALF - st.pz, MAP_HALF * 2, MAP_HALF * 2);
    ctx.restore();
    const cy = Math.cos(st.yaw), sy = Math.sin(st.yaw);
    const to = (x: number, z: number) => { const dx = x - st.px, dz = z - st.pz; return [R + s * (cy * dx - sy * dz), R + s * (sy * dx + cy * dz)]; };
    const clampEdge = (x: number, y: number): [number, number, boolean] => { const dx = x - R, dy = y - R, d = Math.hypot(dx, dy), m = R - 9; return d > m ? [R + (dx / d) * m, R + (dy / d) * m, true] : [x, y, false]; };
    const ring = (x: number, z: number, r: number, col: string, w = 2, fill?: string) => { const [px, py] = to(x, z); ctx.beginPath(); ctx.arc(px, py, Math.max(3, r * s), 0, 6.28); if (fill) { ctx.fillStyle = fill; ctx.fill(); } ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke(); };
    const label = (x: number, z: number, text: string, col: string) => { const [px, py, ed] = clampEdge(...(to(x, z) as [number, number]), ) as [number, number, boolean]; ctx.fillStyle = 'rgba(8,12,16,.8)'; ctx.beginPath(); ctx.arc(px, py, 8, 0, 6.28); ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = ed ? 1.5 : 2; ctx.stroke(); ctx.fillStyle = col; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, px, py + 0.5); };
    const owner = (o: number) => (o === 0 ? TEAM_COL[0] : o === 1 ? TEAM_COL[1] : '#d8d8d8');

    // hedefler
    const o = st.obj as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    if (st.mode === 'dom' && Array.isArray(o.z)) for (const z of o.z) { ring(z.x, z.zz, z.r, owner(z.own), 2, 'rgba(255,255,255,.08)'); label(z.x, z.zz, String.fromCharCode(65 + o.z.indexOf(z)), owner(z.own)); }
    if (st.mode === 'koth' && o.z) { ring(o.z.x, o.z.zz, o.z.r, owner(o.own), 3, 'rgba(255,255,255,.1)'); label(o.z.x, o.z.zz, '★', owner(o.own)); if (o.nx && o.nextIn < 15000) label(o.nx.x, o.nx.zz, '→', '#aaaaaa'); }
    if (st.mode === 'raid' && o.relay) { ring(o.relay.x, o.relay.z, o.relay.r, owner(o.att), 3, 'rgba(255,80,60,.15)'); label(o.relay.x, o.relay.z, 'R', '#ff6a4a'); }
    if (st.mode === 'ctf' && Array.isArray(o.fl)) o.fl.forEach((f: { st: number; x: number; z: number }, t: number) => label(f.x, f.z, f.st === 1 ? '⚑' : f.st === 2 ? '!' : 'B', TEAM_COL[t]));
    if (st.mode === 'zombie' && o.fx !== undefined) label(o.fx, o.fz, '⚑', '#f0a548');
    for (const sh of st.shops) { const [px, py, ed] = clampEdge(...(to(sh.x, sh.z) as [number, number])); if (!ed) { ctx.fillStyle = '#6fe08a'; ctx.fillRect(px - 3, py - 3, 6, 6); } }
    // zombiler
    ctx.fillStyle = '#7bd04a';
    for (const z of st.zs) { const [px, py] = to(z.x, z.z); if (Math.hypot(px - R, py - R) < R) { ctx.beginPath(); ctx.arc(px, py, z.ty === 3 ? 5 : z.ty === 2 ? 3.5 : 2.5, 0, 6.28); ctx.fill(); } }
    // oyuncular
    for (const e of st.ents) {
      if (e.id === st.me || !(e.fl & 1)) continue;
      const [px, py] = to(e.x, e.z); if (Math.hypot(px - R, py - R) > R - 3) continue;
      const mine = e.tm === st.team, col = TEAM_COL[e.tm] ?? '#fff';
      ctx.save(); ctx.translate(px, py); ctx.rotate(st.yaw - e.yw + Math.PI * 0); ctx.fillStyle = col; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (e.tm === 0) { ctx.moveTo(0, -6); ctx.lineTo(5, 4); ctx.lineTo(-5, 4); } else { ctx.moveTo(0, -6); ctx.lineTo(5, 0); ctx.lineTo(0, 6); ctx.lineTo(-5, 0); }
      ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
      if (!mine) { ctx.strokeStyle = '#ff3030'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(px, py, 8, 0, 6.28); ctx.stroke(); }
    }
    // kendimiz
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(R, R - 8); ctx.lineTo(R + 6, R + 6); ctx.lineTo(R, R + 3); ctx.lineTo(R - 6, R + 6); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(R, R, R - 1, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('K', R + Math.sin(st.yaw) * (R - 9), R - Math.cos(st.yaw) * (R - 9) + 4);
  }
}
