// Basit ızgara tabanlı yol bulma (A*). Botlar ve zombiler sunucuda bunu kullanır.
import { MAP_LIMIT } from '../shared/config';
import type { World } from '../shared/world';

export class Nav {
  step = 8;
  n: number;
  ok: Uint8Array;
  edges: Uint8Array; // 8 yön bit maskesi
  cost: Float32Array;
  private gScore: Float32Array;
  private from: Int32Array;
  private seen: Uint32Array;
  private closed: Uint32Array;
  private stamp = 0;
  private DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];

  constructor(private w: World) {
    this.n = Math.floor((MAP_LIMIT * 2) / this.step) + 1;
    const N = this.n * this.n;
    this.ok = new Uint8Array(N); this.edges = new Uint8Array(N); this.cost = new Float32Array(N).fill(1);
    this.gScore = new Float32Array(N); this.from = new Int32Array(N); this.seen = new Uint32Array(N); this.closed = new Uint32Array(N);
    for (let j = 0; j < this.n; j++) for (let i = 0; i < this.n; i++) {
      const [x, z] = this.pos(i, j);
      const idx = j * this.n + i, h = w.heightAt(x, z);
      this.ok[idx] = w.isFree(x, z, 0.7) ? 1 : 0;
      if (h < -0.2) this.cost[idx] = this.onDeck(x, z) ? 1 : 3;
    }
    for (let j = 0; j < this.n; j++) for (let i = 0; i < this.n; i++) {
      const a = j * this.n + i;
      if (!this.ok[a]) continue;
      for (let d = 0; d < 8; d++) {
        const ni = i + this.DIRS[d][0], nj = j + this.DIRS[d][1];
        if (ni < 0 || nj < 0 || ni >= this.n || nj >= this.n) continue;
        const b = nj * this.n + ni;
        if (!this.ok[b]) continue;
        if (d >= 4 && (!this.ok[j * this.n + ni] || !this.ok[nj * this.n + i])) continue;
        const [ax, az] = this.pos(i, j), [bx, bz] = this.pos(ni, nj);
        if (this.lineClear(ax, az, bx, bz, true)) this.edges[a] |= 1 << d;
      }
    }
  }
  private onDeck(x: number, z: number) {
    const out: import('../shared/world').Box[] = [];
    this.w.nearBoxes(x, z, 0.5, out);
    return out.some((b) => b.y1 > 2 && x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1);
  }
  pos(i: number, j: number): [number, number] { return [-MAP_LIMIT + i * this.step, -MAP_LIMIT + j * this.step]; }
  lineClear(ax: number, az: number, bx: number, bz: number, strictSlope = false): boolean {
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 1.2));
    let ph = this.w.heightAt(ax, az);
    for (let k = 1; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n;
      if (!this.w.isFree(x, z, 0.5)) return false;
      const h = this.w.heightAt(x, z);
      if (strictSlope && Math.abs(h - ph) > 0.7) return false;
      ph = h;
    }
    return true;
  }
  nearest(x: number, z: number): number {
    const ci = Math.round((x + MAP_LIMIT) / this.step), cj = Math.round((z + MAP_LIMIT) / this.step);
    for (let r = 0; r < 6; r++) {
      let best = -1, bd = 1e9;
      for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        if (i < 0 || j < 0 || i >= this.n || j >= this.n) continue;
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
        const idx = j * this.n + i;
        if (!this.ok[idx]) continue;
        const [px, pz] = this.pos(i, j), d = Math.hypot(px - x, pz - z);
        if (d < bd) { bd = d; best = idx; }
      }
      if (best >= 0) return best;
    }
    return -1;
  }
  /** Yol: hedefe giden ara noktalar (başlangıç hariç). Başarısızsa doğrudan hedef. */
  path(fx: number, fz: number, tx: number, tz: number): [number, number][] {
    const s = this.nearest(fx, fz), g = this.nearest(tx, tz);
    if (s < 0 || g < 0 || s === g) return [[tx, tz]];
    const st = ++this.stamp, n = this.n;
    const heap: number[] = [], hf: number[] = [];
    const push = (id: number, f: number) => {
      heap.push(id); hf.push(f);
      let i = heap.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= hf[i]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; [hf[p], hf[i]] = [hf[i], hf[p]]; i = p; }
    };
    const pop = () => {
      const top = heap[0], lastI = heap.length - 1;
      heap[0] = heap[lastI]; hf[0] = hf[lastI]; heap.pop(); hf.pop();
      let i = 0;
      for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && hf[l] < hf[m]) m = l; if (r < heap.length && hf[r] < hf[m]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; [hf[m], hf[i]] = [hf[i], hf[m]]; i = m; }
      return top;
    };
    const gi = g % n, gj = (g / n) | 0;
    const hfn = (id: number) => { const dx = Math.abs((id % n) - gi), dz = Math.abs(((id / n) | 0) - gj); return (Math.max(dx, dz) + 0.414 * Math.min(dx, dz)) * this.step; };
    this.gScore[s] = 0; this.seen[s] = st; this.from[s] = -1; push(s, hfn(s));
    let found = false, iter = 0;
    while (heap.length && iter++ < 9000) {
      const cur = pop();
      if (this.closed[cur] === st) continue;
      this.closed[cur] = st;
      if (cur === g) { found = true; break; }
      const ci = cur % n, cj = (cur / n) | 0, mask = this.edges[cur];
      for (let d = 0; d < 8; d++) {
        if (!(mask & (1 << d))) continue;
        const nb = (cj + this.DIRS[d][1]) * n + ci + this.DIRS[d][0];
        const ng = this.gScore[cur] + (d >= 4 ? 1.414 : 1) * this.step * this.cost[nb];
        if (this.seen[nb] !== st || ng < this.gScore[nb]) { this.seen[nb] = st; this.gScore[nb] = ng; this.from[nb] = cur; push(nb, ng + hfn(nb)); }
      }
    }
    if (!found) return [[tx, tz]];
    const pts: [number, number][] = [];
    for (let c = g; c !== -1 && c !== s; c = this.from[c]) pts.push(this.pos(c % n, (c / n) | 0));
    pts.reverse();
    // dogrusal olanları sadeleştir (en fazla 24 m)
    const out: [number, number][] = [];
    let ax = fx, az = fz, i = 0;
    while (i < pts.length) {
      let j = i;
      while (j + 1 < pts.length && Math.hypot(pts[j + 1][0] - ax, pts[j + 1][1] - az) < 26 && this.lineClear(ax, az, pts[j + 1][0], pts[j + 1][1])) j++;
      out.push(pts[j]); ax = pts[j][0]; az = pts[j][1]; i = j + 1;
    }
    out.push([tx, tz]);
    return out;
  }
}

let nav: Nav | null = null;
export function getNav(w: World): Nav {
  if (!nav) nav = new Nav(w);
  return nav;
}
