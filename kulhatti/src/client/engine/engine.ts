'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as THREE from 'three';
import {
  B_ADS, B_CROUCH, B_FIRE, B_FIREPRESS, B_JUMP, B_RELOAD, B_SPRINT, B_USE, F_ADS, F_ALIVE, F_CARRY, F_CROUCH, F_GROUND, F_PROT, F_RELOAD, MAP_LIMIT,
  PLAYER, TICK_MS, WEAPON_LIST, WEAPONS, ZOMBIE_TYPES, recoilKick, type WeaponDef,
} from '../../shared/config';
import { getWorld, type Box, type World } from '../../shared/world';
import { stepPlayer, wrapAngle } from '../../shared/sim';
import type { Cmd, EntSnap, GEvent, MatchInit, MeSnap, PhysState, Snapshot, ZSnap } from '../../shared/types';
import { LOGS } from '../../shared/story';
import { audio } from '../audio';
import { call, getSocket } from '../session';
import { hud, ui } from '../store';
import { FX } from './fx';
import { Minimap } from './minimap';
import { Rig, ViewModel, makeFlash } from './models';
import { QUALITY, buildWorldView, makeBarrierMesh, type WorldView } from './worldView';

const TICK_S = TICK_MS / 1000;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpAngle = (a: number, b: number, t: number) => a + wrapAngle(b - a) * t;
const DEG = Math.PI / 180;

interface SnapRec { s: Snapshot; at: number }

export class Engine {
  renderer!: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(80, 1, 0.08, 700);
  world!: World;
  wv!: WorldView;
  vm!: ViewModel;
  fx!: FX;
  mm!: Minimap;
  disposed = false;
  raf = 0;
  ro?: ResizeObserver;
  rigs = new Map<number, Rig>();
  zrigs = new Map<number, Rig>();
  gone = new Map<number, number>();
  dying: { rig: Rig; t: number }[] = [];
  names = new Map<number, string>();
  lastBoard: unknown = null;
  snaps: SnapRec[] = [];
  offset = 0; hasOffset = false;
  last: Snapshot | null = null; lastAt = 0;
  me: MeSnap | null = null;
  ps: PhysState = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: true, c: false };
  prev: PhysState = { ...this.ps };
  corr = new THREE.Vector3();
  pending: Cmd[] = [];
  seq = 0; acc = 0;
  yaw = 0; pitch = 0; recY = 0; recP = 0;
  keys = new Set<string>();
  mouseL = false; mouseR = false; latchFire = false; latchLocalFire = false; latchReload = false; latchUse = false; wantSlot = 0;
  slot = 1; ammo = { mag: 0, res: 0 }; lastFireSeq = 0; nextLocalFire = 0; burstN = 0; lastFireT = -10; adsAmt = 0; swT = 1; equipEnd = 0; spreadVis = 0;
  alive = true; wasAlive = true; deathT = 0;
  eyeH = PLAYER.eye; stepT = 0; bobT = 0;
  barrierMeshes: THREE.Mesh[] = []; barrierOpen = 0; barrierWanted = false;
  markers = new THREE.Group();
  mk: Record<string, THREE.Object3D> = {};
  logMarks: { id: number; x: number; z: number; mesh: THREE.Object3D }[] = [];
  pubT = 0; mmT = 0; fps = 0; fpsN = 0; fpsT = 0; pingT = 0; ping = 0;
  hudHurt: { a: number; t: number }[] = [];
  hitT = 0; hitHead = false; hitKill = false; evId = 1;
  lastT = 0; shake = 0;
  introSeen = false;
  tmpV = new THREE.Vector3();
  private handlers: [EventTarget, string, EventListener][] = [];

  constructor(private el: HTMLElement, public init: MatchInit) {}

  // ------------------------------------------------------------------ yükleme
  async load() {
    const st = ui.get().settings, Q = QUALITY[st.quality];
    this.renderer = new THREE.WebGLRenderer({ antialias: st.quality !== 'low', powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.max(0.4, Math.min(window.devicePixelRatio, Q.pr) * st.scale));
    this.renderer.autoClear = false; this.renderer.shadowMap.enabled = Q.shadows; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    this.el.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
    this.camera.rotation.order = 'YXZ'; this.camera.far = Q.far;
    this.scene.fog = new THREE.Fog(0xcdd6d8, Q.far * 0.3, Q.far); this.scene.background = new THREE.Color(0xcdd6d8);
    this.world = getWorld();
    this.wv = await buildWorldView(this.world, st.quality, (p) => ui.set({ loadPct: Math.round(p * 90) }));
    this.scene.add(this.wv.root, this.markers);
    this.fx = new FX(this.scene);
    this.vm = new ViewModel(init_team(this.init));
    this.mm = new Minimap(this.world);
    this.buildStatic();
    this.resize();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this.el);
    this.bind();
    const s = getSocket();
    const onSnap = (p: Snapshot) => this.onSnap(p), onEv = (e: GEvent[]) => this.onEvents(e);
    s.on('snap', onSnap); s.on('ev', onEv);
    this.handlers.push([s as unknown as EventTarget, 'snap', onSnap as unknown as EventListener], [s as unknown as EventTarget, 'ev', onEv as unknown as EventListener]);
    audio.init(); audio.setVolumes(st); audio.tts = st.tts;
    ui.set({ loadPct: 95 });
    await call('match:loaded');
    ui.set({ loadPct: 100 });
    this.lastT = performance.now() / 1000;
    this.raf = requestAnimationFrame(this.frame);
  }

  private resize() {
    const w = this.el.clientWidth || window.innerWidth, h = this.el.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.vm.camera.aspect = w / h; this.vm.camera.updateProjectionMatrix();
  }

  private bind() {
    const on = (t: EventTarget, ev: string, fn: (e: any) => void, opt?: AddEventListenerOptions) => { t.addEventListener(ev, fn, opt); this.handlers.push([t, ev, fn as EventListener]); };
    const cv = this.renderer.domElement;
    on(document, 'keydown', (e: KeyboardEvent) => this.onKey(e, true));
    on(document, 'keyup', (e: KeyboardEvent) => this.onKey(e, false));
    on(document, 'mousemove', (e: MouseEvent) => {
      if (document.pointerLockElement !== cv) return;
      const st = ui.get().settings, k = 0.0022 * st.sens * (this.camera.fov / st.fov);
      this.yaw = wrapAngle(this.yaw - e.movementX * k); this.pitch = clamp(this.pitch - e.movementY * k, -1.5, 1.5);
    });
    on(document, 'mousedown', (e: MouseEvent) => {
      if (document.pointerLockElement !== cv) return;
      if (e.button === 0) { this.mouseL = true; this.latchFire = true; this.latchLocalFire = true; } else if (e.button === 2) this.mouseR = true;
    });
    on(document, 'mouseup', (e: MouseEvent) => { if (e.button === 0) this.mouseL = false; else if (e.button === 2) this.mouseR = false; });
    on(document, 'contextmenu', (e: Event) => e.preventDefault());
    on(document, 'wheel', (e: WheelEvent) => { if (document.pointerLockElement === cv && this.me) this.cycleWeapon(e.deltaY > 0 ? 1 : -1); }, { passive: true });
    on(document, 'pointerlockchange', () => {
      const locked = document.pointerLockElement === cv;
      ui.set({ locked });
      if (locked) { audio.init(); try { localStorage.setItem('kh_intro', '1'); } catch { /* yok say */ } ui.set({ seenIntro: true }); }
      else { this.mouseL = false; this.mouseR = false; this.keys.clear(); }
    });
    on(window, 'blur', () => { this.keys.clear(); this.mouseL = false; this.mouseR = false; });
    on(cv, 'click', () => { if (this.canLock()) this.lock(); });
  }
  canLock() { const u = ui.get(); return !u.chatOpen && !u.showBuy && !u.showSettings && !u.log && u.screen === 'game'; }
  lock() { try { const p = this.renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined; p?.catch?.(() => {}); } catch { /* yok say */ } }

  private cycleWeapon(dir: number) {
    const inv = this.me!.inv;
    for (let i = 1; i <= 3; i++) { const n = (this.slot + dir * i + 9) % 3; if (inv[n]) { this.selectSlot(n + 1); return; } }
  }
  private selectSlot(n: number) {
    const inv = this.me?.inv; if (!inv || !inv[n - 1] || n - 1 === this.slot) return;
    this.wantSlot = n; this.slot = n - 1; this.swT = 0; this.burstN = 0;
    const d = this.def(); this.equipEnd = performance.now() + d.equip; this.nextLocalFire = Math.max(this.nextLocalFire, this.equipEnd);
    const e = inv[n - 1]!; this.ammo = { mag: e[1], res: e[2] }; this.vm.setWeapon(d.id); this.lastFireSeq = 0;
  }
  def(): WeaponDef { const e = this.me?.inv[this.slot]; return e ? WEAPON_LIST[e[0]] : WEAPONS.knife; }

  private onKey(e: KeyboardEvent, down: boolean) {
    const u = ui.get();
    if (u.screen !== 'game') return;
    if (u.chatOpen) return;
    const c = e.code;
    if (c === 'Tab') { e.preventDefault(); ui.set({ showBoard: down }); return; }
    if (!down) { this.keys.delete(c); return; }
    if (c === 'Enter' && !e.repeat) { e.preventDefault(); ui.set({ chatOpen: true }); document.exitPointerLock(); return; }
    if (c === 'KeyB' && !e.repeat) { this.toggleBuy(); return; }
    if (c === 'Escape') { if (u.showBuy) ui.set({ showBuy: false }); return; }
    if (document.pointerLockElement !== this.renderer.domElement) return;
    if (['Space', 'ControlLeft', 'ArrowUp', 'ArrowDown'].includes(c)) e.preventDefault();
    this.keys.add(c);
    if (e.repeat) return;
    if (c === 'KeyR') this.latchReload = true, this.tryLocalReload();
    else if (c === 'KeyE') { this.latchUse = true; this.tryLog(); }
    else if (c === 'Digit1' || c === 'Digit2' || c === 'Digit3') this.selectSlot(Number(c.slice(5)));
  }
  toggleBuy() {
    const u = ui.get();
    if (u.showBuy) { ui.set({ showBuy: false }); this.lock(); return; }
    if (!this.me?.shop) { this.toast('Mağaza alanında değilsiniz. Üssünüzdeki yeşil “MAĞAZA” işaretine yaklaşın.', 'bad'); return; }
    ui.set({ showBuy: true }); document.exitPointerLock();
  }
  private tryLocalReload() {
    const d = this.def(), e = this.me?.inv[this.slot];
    if (e && d.cls !== 'knife' && this.ammo.mag < d.mag && this.ammo.res > 0 && (this.me?.rl ?? 0) === 0) audio.reload(0);
  }
  private tryLog() {
    for (const l of this.logMarks) {
      if (Math.hypot(l.x - this.ps.x, l.z - this.ps.z) < 2.8) {
        const entry = LOGS.find((q) => q.id === l.id); if (!entry) continue;
        const found = ui.get().logsFound; const nf = found.includes(l.id) ? found : [...found, l.id];
        try { localStorage.setItem('kh_logs', JSON.stringify(nf)); } catch { /* yok say */ }
        ui.set({ log: entry, logsFound: nf, showBuy: false }); document.exitPointerLock(); audio.chime('good'); return;
      }
    }
  }

  // ------------------------------------------------------------------ statik sahne (işaretler)
  private buildStatic() {
    const w = this.world, mode = this.init.mode;
    // bariyer kutuları
    // mağaza işaretleri
    for (const s of w.shops) {
      if (!s.modes.includes(mode)) continue;
      const g = new THREE.Group(); g.position.set(s.x, s.y, s.z);
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 2, 24), new THREE.MeshBasicMaterial({ color: 0x6fe08a, transparent: true, opacity: 0.7, side: THREE.DoubleSide })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; g.add(ring);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3, 6), new THREE.MeshBasicMaterial({ color: 0x6fe08a, transparent: true, opacity: 0.5 })); beam.position.y = 1.5; g.add(beam);
      g.add(this.label('MAĞAZA  [B]', '#6fe08a', 1.8, 3.4));
      this.markers.add(g);
    }
    // kayıt cihazları
    const found: number[] = (() => { try { return JSON.parse(localStorage.getItem('kh_logs') ?? '[]'); } catch { return []; } })();
    ui.set({ logsFound: found });
    for (const l of w.logs) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.2), new THREE.MeshBasicMaterial({ color: 0xffd060 })); m.position.set(l.x, l.y + 0.9, l.z);
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0.18 })); m.add(glow);
      this.markers.add(m); this.logMarks.push({ id: l.id, x: l.x, z: l.z, mesh: m });
    }
    const isZ = mode === 'zombie';
    if (isZ) {
      const f = w.zombie.flag; const g = this.flagMesh(0xf0a548, 0); g.position.set(f.x, f.y + 0.3, f.z); this.markers.add(g); this.mk.zflag = g;
    }
  }
  private label(text: string, color: string, sx: number, y: number) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(8,12,16,.7)'; g.fillRect(0, 8, 256, 48); g.strokeStyle = color; g.lineWidth = 3; g.strokeRect(2, 8, 252, 48);
    g.font = 'bold 28px sans-serif'; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 33);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.scale.set(sx, sx / 4, 1); s.position.y = y; s.renderOrder = 9; return s;
  }
  private flagMesh(color: number, team: number) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 4, 6), new THREE.MeshStandardMaterial({ color: 0xcccccc })); pole.position.y = 2; g.add(pole);
    const c = document.createElement('canvas'); c.width = 128; c.height = 80; const x = c.getContext('2d')!;
    x.fillStyle = '#' + color.toString(16).padStart(6, '0'); x.fillRect(0, 0, 128, 80); x.fillStyle = '#101418'; x.font = 'bold 56px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(team === 0 ? '▲' : '◆', 64, 42);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.94), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide })); cloth.position.set(0.78, 3.4, 0); g.add(cloth);
    g.userData.cloth = cloth;
    return g;
  }
  private ring(color: number, r: number) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.4, r, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.15; g.add(ring);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 36), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false })); disc.rotation.x = -Math.PI / 2; disc.position.y = 0.12; g.add(disc);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.12, r * 0.12, 40, 8, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })); beam.position.y = 20; g.add(beam);
    g.userData = { ring, disc, beam }; return g;
  }
  private setCol(g: THREE.Object3D, hex: number) { const u = g.userData as any; for (const k of ['ring', 'disc', 'beam']) (u[k].material as THREE.MeshBasicMaterial).color.setHex(hex); }

  // ------------------------------------------------------------------ ağ
  private serverNow() { return performance.now() + this.offset; }
  private onSnap(s: Snapshot) {
    const now = performance.now();
    if (!this.hasOffset) { this.offset = s.t - now; this.hasOffset = true; } else this.offset += (s.t - now - this.offset) * 0.1;
    this.snaps.push({ s, at: now }); if (this.snaps.length > 40) this.snaps.shift();
    this.last = s; this.lastAt = now; this.me = s.me;
    if (ui.get().screen === 'loading') { ui.set({ screen: 'game', loadPct: 100 }); if (document.pointerLockElement == null) this.hintLock(); }
    const m = s.me;
    // yetkili sunucu durumu ile uzlaş
    this.alive = m.alive;
    const old = { x: this.ps.x, y: this.ps.y, z: this.ps.z };
    this.ps = { x: m.x, y: m.y, z: m.z, vx: m.vx, vy: m.vy, vz: m.vz, g: m.g, c: m.c };
    if (!m.alive) { this.pending = []; this.prev = { ...this.ps }; this.corr.set(0, 0, 0); }
    else {
      this.pending = this.pending.filter((c) => c.s > s.ack);
      for (const c of this.pending) stepPlayer(this.world, this.ps, c, { speedMul: this.moveMul(c.b), barriers: this.barriers() });
      const dx = old.x - this.ps.x, dy = old.y - this.ps.y, dz = old.z - this.ps.z;
      if (Math.hypot(dx, dy, dz) > 2.5) { this.prev = { ...this.ps }; this.corr.set(0, 0, 0); } else this.corr.add(this.tmpV.set(dx, dy, dz).multiplyScalar(0.85));
    }
    if (m.alive && !this.wasAlive) { // yeniden doğuş
      const e = s.ents.find((q) => q.id === this.init.pid); if (e) { this.yaw = e.yw; this.pitch = 0; }
      this.recY = 0; this.recP = 0; this.slot = m.slot; this.swT = 1; this.prev = { ...this.ps }; this.corr.set(0, 0, 0);
    }
    if (!m.alive && this.wasAlive) { this.deathT = performance.now(); audio.hurt(); }
    this.wasAlive = m.alive;
    // silah senkronu
    if (performance.now() > this.equipEnd + 200 && m.slot !== this.slot && this.wantSlot === 0) this.slot = m.slot;
    const e = m.inv[this.slot];
    if (e) { if (this.lastFireSeq <= s.ack) this.ammo = { mag: e[1], res: e[2] }; else this.ammo.res = e[2]; if (this.vm.id !== WEAPON_LIST[e[0]].id) this.vm.setWeapon(WEAPON_LIST[e[0]].id); }
    if (this.wantSlot && m.slot === this.wantSlot - 1) this.wantSlot = 0;
    this.barrierWanted = s.bar; this.applyBarrier();
  }
  private barriers(): Box[] | null {
    if (!this.last?.bar) return null;
    return this.init.mode === 'zombie' ? this.world.zombie.gates : this.init.mode === 'raid' ? this.world.raidBarrier : this.world.pvpBarrier;
  }
  private moveMul(b: number) {
    const d = this.def();
    const ads = !!(b & B_ADS) && !(b & B_SPRINT) && (this.me?.rl ?? 0) === 0 && d.cls !== 'knife';
    let m = d.moveMul * (ads ? d.adsMove : 1);
    if (hud.get().carrying) m *= ui.get().init?.settings.carrierSlow ?? 0.9;
    return m;
  }
  private applyBarrier() {
    if (this.barrierWanted && !this.barrierMeshes.length) {
      const boxes = this.barriers() ?? [];
      const col = this.init.mode === 'zombie' ? 0xffa030 : 0x36c8ff;
      for (const b of boxes) { const m = makeBarrierMesh(b, col); this.scene.add(m); this.barrierMeshes.push(m); }
      this.barrierOpen = 0;
    } else if (!this.barrierWanted && this.barrierMeshes.length && this.barrierOpen === 0) this.barrierOpen = 0.001;
  }

  private onEvents(evs: GEvent[]) {
    const myPid = this.init.pid, h = hud.get();
    const nowS = performance.now() / 1000;
    for (const ev of evs) {
      switch (ev.k) {
        case 'shot': {
          const def = WEAPON_LIST[ev.w]; if (!def) break;
          const own = ev.p === myPid;
          const rig = this.rigs.get(ev.p);
          let from = new THREE.Vector3(ev.o[0], ev.o[1] - 0.1, ev.o[2]);
          if (own) { this.camera.getWorldDirection(this.tmpV); from = this.camera.position.clone().addScaledVector(this.tmpV, 0.6); from.y -= 0.12; from.x += Math.cos(this.yaw) * 0.12; from.z -= Math.sin(this.yaw) * 0.12; }
          else if (rig) { rig.kick(); rig.muzzleWorld(from); audio.shot(def, { x: ev.o[0], y: ev.o[1], z: ev.o[2] }); }
          else audio.shot(def, { x: ev.o[0], y: ev.o[1], z: ev.o[2] });
          if (def.cls === 'knife' && !own) audio.shot(def, { x: ev.o[0], y: ev.o[1], z: ev.o[2] });
          for (let i = 0; i + 3 < ev.e.length; i += 4) {
            const to = new THREE.Vector3(ev.e[i], ev.e[i + 1], ev.e[i + 2]), kind = ev.e[i + 3];
            if (def.cls !== 'knife') this.fx.tracer(from, to);
            if (kind === 1) { this.fx.burst(to, 0, 4); this.fx.burst(to, 1, 4); if (i === 0) audio.impact(1, to); }
            else if (kind === 2) { this.fx.burst(to, 2, 7); if (i === 0) audio.impact(2, to); }
          }
          break;
        }
        case 'hit': hud.set({ hitT: performance.now(), hitHead: ev.head, hitKill: ev.kill }); audio.hit(ev.head, ev.kill); break;
        case 'hurt': {
          const a = Math.atan2(-(ev.fx - this.ps.x), -(ev.fz - this.ps.z));
          this.hudHurt.push({ a: -wrapAngle(a - this.yaw), t: performance.now() }); this.hudHurt = this.hudHurt.slice(-6);
          audio.hurt(); this.shake = Math.min(1, this.shake + ev.dmg / 40); break;
        }
        case 'kill': {
          const wn = WEAPON_LIST[ev.w]?.name ?? 'Enfekte';
          hud.set({ feed: [...hud.get().feed, { id: this.evId++, text: wn, killer: ev.killer, victim: ev.victim, kt: ev.kt, vt: ev.vt, t: performance.now(), head: ev.head, me: ev.killer === this.init.name } as any].slice(-7) });
          break;
        }
        case 'msg': this.toast(ev.text, ev.kind); if (ev.kind === 'obj') audio.chime('ui'); break;
        case 'radio': hud.set({ sub: { text: ev.text, t: performance.now() } }); audio.radio(ev.text); break;
        case 'credit': hud.set({ gains: [...hud.get().gains, { id: this.evId++, text: `+${ev.n}  ${ev.why}`, t: performance.now() }].slice(-5) }); break;
        case 'reload': if (ev.p !== myPid) { const r = this.rigs.get(ev.p); audio.reload(1, r ? { x: r.group.position.x, y: r.group.position.y + 1, z: r.group.position.z } : undefined); } break;
        case 'zdie': { const p = { x: ev.x, y: ev.y + 1, z: ev.z }; this.fx.burst(p, 2, 14); audio.zombie(ev.ty, p); break; }
        case 'barrier': this.barrierWanted = !ev.open; if (ev.open) { audio.barrier(true); if (this.barrierMeshes.length) this.barrierOpen = Math.max(this.barrierOpen, 0.001); } else audio.barrier(false); this.applyBarrier(); break;
        case 'sfx': this.sfxEvent(ev); break;
        case 'spawn': if (ev.p === myPid) audio.chime('ui'); break;
      }
    }
    void h; void nowS;
  }
  private sfxEvent(ev: { id: string; x?: number; y?: number; z?: number }) {
    switch (ev.id) {
      case 'barrier': break;
      case 'empty': audio.empty(); break;
      case 'flaghit': if (ev.x !== undefined) audio.impact(1, { x: ev.x, y: ev.y ?? 0, z: ev.z ?? 0 }); break;
      case 'end': audio.chime('end'); break;
      case 'flag': case 'capture': case 'zone': case 'wave': case 'boss': audio.chime(ev.id); break;
    }
  }
  toast(text: string, kind: 'info' | 'good' | 'bad' | 'obj') {
    hud.set({ toasts: [...hud.get().toasts, { id: this.evId++, text, kind, t: performance.now() }].slice(-4) });
  }
  private hintLock() { /* arayüz, kilit yokken "devam etmek için tıkla" katmanını gösterir */ }

  // ------------------------------------------------------------------ komut döngüsü
  private canControl() { const u = ui.get(); return document.pointerLockElement === this.renderer.domElement && !u.chatOpen && !u.showBuy && this.alive && u.screen === 'game'; }
  private stepCmd() {
    if (!this.me) return;
    const ctl = this.canControl(), k = this.keys;
    let b = 0, f = 0, r = 0;
    if (ctl) {
      f = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0); r = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
      if (this.mouseL || this.latchFire) b |= B_FIRE; if (this.latchFire) b |= B_FIREPRESS;
      if (this.mouseR) b |= B_ADS; if (this.latchReload) b |= B_RELOAD; if (k.has('Space')) b |= B_JUMP;
      if ((k.has('ShiftLeft') || k.has('ShiftRight')) && f > 0) b |= B_SPRINT;
      if (k.has('ControlLeft') || k.has('KeyC')) b |= B_CROUCH; if (this.latchUse || k.has('KeyE')) b |= B_USE;
    }
    this.latchFire = false; this.latchReload = false; this.latchUse = false;
    const cmd: Cmd = { s: ++this.seq, f, r, y: wrapAngle(this.yaw + this.recY), p: clamp(this.pitch + this.recP, -1.5, 1.5), b, w: this.wantSlot, rt: this.serverNow() - 100 };
    this.prev = { ...this.ps };
    if (this.alive) { stepPlayer(this.world, this.ps, cmd, { speedMul: this.moveMul(b), barriers: this.barriers() }); this.pending.push(cmd); if (this.pending.length > 60) this.pending.shift(); }
    if (b & B_FIRE && this.ammo.mag > 0) this.lastFireSeq = Math.max(this.lastFireSeq, cmd.s);
    getSocket().volatile.emit('match:cmds', { cmds: [cmd] });
  }

  // ------------------------------------------------------------------ yerel silah hissi
  private updateLocalWeapon(dt: number, now: number) {
    const d = this.def(), ctl = this.canControl(), t = now * 1000;
    const reloading = (this.me?.rl ?? 0) > 0;
    this.swT = Math.min(1, this.swT + dt / 0.3);
    const sprint = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && this.keys.has('KeyW');
    const wantAds = ctl && this.mouseR && !sprint && !reloading && d.cls !== 'knife';
    this.adsAmt = clamp(this.adsAmt + (wantAds ? 1 : -1) * dt / Math.max(0.08, d.adsMs / 1000), 0, 1);
    if (ctl && (this.mouseL || this.latchLocalFire) && t >= this.nextLocalFire && t >= this.equipEnd && !reloading && this.me) {
      const interval = 60000 / d.rpm;
      if (d.cls === 'knife') { if (d.auto || this.latchLocalFire) { this.nextLocalFire = t + interval; audio.shot(d); this.vm.fire(2); } }
      else if (this.ammo.mag > 0 && (d.auto || this.latchLocalFire)) {
        this.nextLocalFire = Math.max(this.nextLocalFire, t - 20) + interval;
        if (t - this.lastFireT > 350) this.burstN = 0;
        const [ky, kp] = recoilKick(d, this.burstN++);
        this.recY += ky * DEG * (0.85 + this.adsAmt * -0.25); this.recP = Math.min(0.42, this.recP + kp * DEG * (1 - this.adsAmt * 0.2));
        this.lastFireT = t; this.ammo.mag--; this.spreadVis = Math.min(d.spMax, this.spreadVis + d.spShot * 2 + 0.2);
        audio.shot(d); this.vm.fire(d.cls === 'sniper' || d.cls === 'shotgun' ? 2.2 : d.cls === 'pistol' ? 1.2 : 0.8);
      } else if (this.latchLocalFire && this.ammo.mag <= 0) { audio.empty(); this.latchReload = true; }
    }
    this.latchLocalFire = false;
    // geri tepme toparlanma
    if (t - this.lastFireT > 90) {
      const rec = d.recRecover * DEG * dt * 1.4;
      this.recP = this.recP > rec ? this.recP - rec : this.recP * Math.exp(-12 * dt); this.recY *= Math.exp(-8 * dt);
    }
    this.spreadVis *= Math.exp(-6 * dt);
    // adım sesi
    const sp = Math.hypot(this.ps.vx, this.ps.vz);
    if (this.alive && this.ps.g && sp > 2.2 && !this.ps.c) { this.stepT -= dt * sp; if (this.stepT <= 0) { this.stepT = 2.1; audio.step(undefined, sp > 6); } }
    this.bobT += dt * sp;
    void now;
  }

  // ------------------------------------------------------------------ kamera ve görünüm
  private updateCamera(dt: number, now: number) {
    const st = ui.get().settings, a = clamp(this.acc / TICK_S, 0, 1);
    const px = lerp(this.prev.x, this.ps.x, a), py = lerp(this.prev.y, this.ps.y, a), pz = lerp(this.prev.z, this.ps.z, a);
    this.corr.multiplyScalar(Math.exp(-10 * dt));
    const targetEye = this.ps.c ? PLAYER.crouchEye : PLAYER.eye;
    this.eyeH += (targetEye - this.eyeH) * Math.min(1, dt * 14);
    const d = this.def();
    let fov = st.fov / (1 + (d.zoom - 1) * this.adsAmt);
    this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 18); fov = this.camera.fov; this.camera.updateProjectionMatrix();
    this.shake *= Math.exp(-7 * dt);
    const dead = !this.alive;
    let eyeY = py + this.eyeH + this.corr.y;
    if (dead) eyeY = py + Math.max(0.35, 1.4 - (performance.now() - this.deathT) / 1000 * 1.5);
    this.camera.position.set(px + this.corr.x, eyeY, pz + this.corr.z);
    const sh = this.shake * 0.02;
    this.camera.rotation.y = this.yaw + this.recY + (Math.random() - 0.5) * sh;
    this.camera.rotation.x = clamp(this.pitch + this.recP, -1.55, 1.55) + (Math.random() - 0.5) * sh;
    this.camera.rotation.z = dead ? Math.min(0.5, (performance.now() - this.deathT) / 1500) : 0;
    audio.listener(this.camera.position, this.yaw);
    // silah-kol modeli
    const m = this.me;
    const rl = m && m.rl > 0 ? 1 - m.rl / Math.max(1, d.reload) : 0;
    const speed = Math.hypot(this.ps.vx, this.ps.vz);
    this.vm.update(dt, { ads: this.adsAmt, reload: rl, speed, t: this.bobT * 0.9, sw: this.swT, crouch: this.ps.c, hideScope: (d.scope && this.adsAmt > 0.85) || !this.alive, air: !this.ps.g }, d);
    void now;
  }

  // ------------------------------------------------------------------ uzak varlıklar
  private bracket(): { a: SnapRec; b: SnapRec; t: number } | null {
    const n = this.snaps.length; if (!n) return null;
    const rt = this.serverNow() - 100;
    let i = n - 1; while (i > 0 && this.snaps[i].s.t > rt) i--;
    const a = this.snaps[i], b = this.snaps[Math.min(n - 1, i + 1)];
    const span = b.s.t - a.s.t;
    return { a, b, t: span > 0 ? clamp((rt - a.s.t) / span, 0, 1) : 1 };
  }
  private updateRemotes(dt: number, now: number) {
    const br = this.bracket(); if (!br) return;
    const bd = ui.get().board; if (bd !== this.lastBoard) { this.lastBoard = bd; for (const r of bd) this.names.set(r.id, r.name); }
    const seen = new Set<number>();
    const ea = new Map<number, EntSnap>(); for (const e of br.a.s.ents) ea.set(e.id, e);
    const team = this.init.team;
    for (const e of br.b.s.ents) {
      if (e.id === this.init.pid) continue;
      seen.add(e.id);
      let rig = this.rigs.get(e.id);
      if (!rig) { rig = new Rig('human', e.tm, 0, e.tm === team ? this.names.get(e.id) ?? '' : ''); this.rigs.set(e.id, rig); this.scene.add(rig.group); }
      if (!rig.tag && e.tm === team && this.names.has(e.id)) rig.addTag(this.names.get(e.id)!);
      const p = ea.get(e.id) ?? e;
      rig.group.visible = true; this.gone.delete(e.id);
      rig.group.position.set(lerp(p.x, e.x, br.t), lerp(p.y, e.y, br.t), lerp(p.z, e.z, br.t));
      rig.group.rotation.y = lerpAngle(p.yw, e.yw, br.t);
      rig.setWeapon(e.w);
      const alive = (e.fl & F_ALIVE) !== 0;
      rig.update(dt, e.sp, (e.fl & F_CROUCH) !== 0, alive, now, lerp(p.pt, e.pt, br.t), false, e.sp > 6);
      if (alive && e.sp > 2.5 && !(e.fl & F_CROUCH)) { (rig as any).st = ((rig as any).st ?? 0) - dt * e.sp; if ((rig as any).st <= 0) { (rig as any).st = 2.4; audio.step({ x: e.x, y: e.y, z: e.z }, e.sp > 6); } }
      this.carryFlag(rig, (e.fl & F_CARRY) !== 0);
    }
    for (const [id, rig] of this.rigs) if (!seen.has(id)) {
      rig.group.visible = false; const g = (this.gone.get(id) ?? now) as number; this.gone.set(id, g);
      if (now - g > 4) { this.scene.remove(rig.group); rig.dispose(); this.rigs.delete(id); this.gone.delete(id); }
    }
    // zombiler
    const za = new Map<number, ZSnap>(); for (const z of br.a.s.zs) za.set(z.id, z);
    const zseen = new Set<number>();
    for (const z of br.b.s.zs) {
      zseen.add(z.id);
      let rig = this.zrigs.get(z.id);
      if (!rig) { rig = new Rig('zombie', 2, z.ty); this.zrigs.set(z.id, rig); this.scene.add(rig.group); if (Math.random() < 0.5) audio.zombie(z.ty, { x: z.x, y: z.y, z: z.z }); }
      const p = za.get(z.id) ?? z;
      const px = lerp(p.x, z.x, br.t), pz = lerp(p.z, z.z, br.t);
      const sp = Math.hypot(z.x - p.x, z.z - p.z) / Math.max(0.04, (br.b.s.t - br.a.s.t) / 1000);
      rig.group.position.set(px, lerp(p.y, z.y, br.t), pz); rig.group.rotation.y = lerpAngle(p.yw, z.yw, br.t);
      rig.update(dt, br.b.s.t === br.a.s.t ? 0 : sp, false, true, now, 0, z.at === 1);
      if (Math.random() < dt * 0.15) audio.zombie(z.ty, { x: px, y: z.y + 1, z: pz });
    }
    for (const [id, rig] of this.zrigs) if (!zseen.has(id)) { this.zrigs.delete(id); this.dying.push({ rig, t: now }); }
    for (const dd of [...this.dying]) {
      dd.rig.update(dt, 0, false, false, now, 0);
      if (now - dd.t > 1.6) { this.scene.remove(dd.rig.group); dd.rig.dispose(); this.dying.splice(this.dying.indexOf(dd), 1); }
    }
  }
  private carryFlag(rig: Rig, on: boolean) {
    const g = rig.group.getObjectByName('carry');
    if (on && !g) { const f = this.flagMesh(0xffffff, 0); f.name = 'carry'; f.scale.setScalar(0.4); f.position.set(0, 0.9, 0.25); rig.group.add(f); }
    else if (!on && g) rig.group.remove(g);
  }

  // ------------------------------------------------------------------ hedef işaretleri
  private updateMarkers(dt: number, now: number) {
    const s = this.last; if (!s) return;
    const o = s.obj as any, mode = this.init.mode, cam = this.camera.position;
    const ensure = (key: string, make: () => THREE.Object3D) => { if (!this.mk[key]) { this.mk[key] = make(); this.markers.add(this.mk[key]); } return this.mk[key]; };
    const col = (t: number) => (t === 0 ? 0xf0a548 : t === 1 ? 0x4fd2ec : 0xdddddd);
    if (mode === 'ctf' && o.fl) {
      o.fl.forEach((f: any, t: number) => {
        const m = ensure('flag' + t, () => this.flagMesh(col(t), t));
        m.position.set(f.x, f.y + (f.st === 1 ? 1.2 : 0.3), f.z); m.visible = f.st !== 1 || f.c !== this.init.pid;
        (m.userData.cloth as THREE.Mesh).rotation.y = Math.sin(now * 3 + t) * 0.15;
        const r = ensure('fring' + t, () => this.ring(col(t), 3.2)); r.position.set(this.world.flags[t].x, this.world.flags[t].y, this.world.flags[t].z);
        if (f.st === 2) { const tr = ensure('fret' + t, () => this.label('', '#fff', 2.6, 4.6)); tr.position.set(f.x, f.y + 0.6, f.z); this.updateLabel(tr as THREE.Sprite, `${(f.ret / 1000).toFixed(1)} sn`, '#ffd060'); tr.visible = true; } else if (this.mk['fret' + t]) this.mk['fret' + t].visible = false;
      });
    }
    if (mode === 'dom' && o.z) o.z.forEach((z: any, i: number) => { const r = ensure('dz' + i, () => this.ring(0xdddddd, z.r)); r.position.set(z.x, this.world.heightAt(z.x, z.zz), z.zz); this.setCol(r, col(z.own)); });
    if (mode === 'koth' && o.z) {
      const r = ensure('kz', () => this.ring(0xdddddd, o.z.r)); r.position.set(o.z.x, this.world.heightAt(o.z.x, o.z.zz), o.z.zz); this.setCol(r, o.cont ? 0xff4040 : col(o.own));
      const n = ensure('kn', () => this.ring(0x888888, 10)); n.position.set(o.nx.x, this.world.heightAt(o.nx.x, o.nx.zz), o.nx.zz); n.visible = o.nextIn < 15000;
    }
    if (mode === 'raid' && o.relay) { const r = ensure('relay', () => this.ring(0xff5a3a, o.relay.r)); r.position.set(o.relay.x, 4.5, o.relay.z); this.setCol(r, o.inz && o.inz[1] > 0 ? 0xffd060 : 0xff5a3a); }
    if (mode === 'zombie' && this.mk.zflag) { (this.mk.zflag.userData.cloth as THREE.Mesh).rotation.y = Math.sin(now * 3) * 0.15; }
    // barikat animasyonu
    const T = performance.now() / 1000;
    if (this.barrierMeshes.length) {
      if (this.barrierOpen > 0) { this.barrierOpen = Math.min(1, this.barrierOpen + dt * 0.7); }
      for (const m of this.barrierMeshes) { const u = (m.material as THREE.ShaderMaterial).uniforms; u.time.value = T; u.open.value = this.barrierOpen; }
      if (this.barrierOpen >= 1) { for (const m of this.barrierMeshes) { this.scene.remove(m); (m.material as THREE.Material).dispose(); m.geometry.dispose(); } this.barrierMeshes = []; this.barrierOpen = 0; if (this.barrierWanted) this.applyBarrier(); }
    }
    for (const l of this.logMarks) { l.mesh.rotation.y = now * 1.5; l.mesh.position.y += Math.sin(now * 2 + l.id) * 0.0015; }
    void cam;
  }
  private updateLabel(sp: THREE.Sprite, text: string, color: string) {
    if ((sp.userData as any).text === text) return; (sp.userData as any).text = text;
    const c = (sp.material.map as THREE.CanvasTexture).image as HTMLCanvasElement, g = c.getContext('2d')!;
    g.clearRect(0, 0, 256, 64); g.fillStyle = 'rgba(8,12,16,.75)'; g.fillRect(0, 8, 256, 48); g.strokeStyle = color; g.lineWidth = 3; g.strokeRect(2, 8, 252, 48);
    g.font = 'bold 30px sans-serif'; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 33); sp.material.map!.needsUpdate = true;
  }

  // ------------------------------------------------------------------ HUD
  private prompt(): string {
    const s = this.last, m = this.me; if (!s || !m || !m.alive) return '';
    const o = s.obj as any, mode = this.init.mode, my = this.init.team, d2 = (x: number, z: number) => Math.hypot(this.ps.x - x, this.ps.z - z);
    for (const l of this.logMarks) if (d2(l.x, l.z) < 2.8) return 'E — Kaydı incele';
    if (mode === 'ctf' && o.fl) {
      const carrying = (s.ents.find((e) => e.id === this.init.pid)?.fl ?? 0) & F_CARRY;
      for (let t = 0; t < 2; t++) { const f = o.fl[t]; if (f.st !== 1 && d2(f.x, f.z) < 3) { if (t !== my && !carrying) return 'E — Düşman bayrağını al'; if (t === my && f.st === 2) return 'E — Bayrağı üssüne geri gönder'; } }
      if (carrying) return 'Bayrağı kendi üssündeki bayrak noktasına götür';
    }
    if (mode === 'zombie' && d2(o.fx, o.fz) < 4.5 && o.fh < o.fm) return 'E — Bayrağı onar (+150)';
    if (m.shop) return 'B — Mağazayı aç';
    return '';
  }
  private publish(now: number) {
    const s = this.last, m = this.me; if (!s || !m) return;
    const d = this.def(), t = performance.now();
    const myEnt = s.ents.find((e) => e.id === this.init.pid);
    const sprint = this.keys.has('ShiftLeft') && this.keys.has('KeyW');
    const spd = Math.hypot(this.ps.vx, this.ps.vz) / PLAYER.sprint;
    const base = d.spBase * (this.ps.c ? d.crouchMul : 1) * (1 - this.adsAmt * (1 - d.adsMul)) + d.spMove * spd + (this.ps.g ? 0 : d.spAir) + this.spreadVis;
    const near = (Math.abs(this.ps.x) > MAP_LIMIT - 15 || Math.abs(this.ps.z) > MAP_LIMIT - 15);
    const tl = Math.max(0, s.tl - (t - this.lastAt));
    const slotNames = [0, 1, 2].map((i) => (m.inv[i] ? WEAPON_LIST[m.inv[i]![0]].name : null));
    hud.set({
      hp: m.hp, armor: m.ar, credits: m.cr, alive: m.alive, respawn: m.resp, prot: m.prot, wname: d.name, wcls: d.cls, mag: this.ammo.mag, res: this.ammo.res,
      reload: m.rl > 0 ? 1 - m.rl / Math.max(1, d.reload) : 0, slotNames, slot: this.slot + 1, phase: s.ph, tl, scores: s.sc, obj: s.obj, ot: s.ot,
      spread: clamp(base, 0, 9), ads: this.adsAmt, scoped: d.scope && this.adsAmt > 0.85, hurt: this.hudHurt.filter((h) => t - h.t < 1400), prompt: this.prompt(), boundary: near,
      shop: m.shop === 1, canBuy: m.buy, fps: this.fps, ping: this.ping, carrying: !!(myEnt && (myEnt.fl & F_CARRY)), team: this.init.team, mode: this.init.mode, pid: this.init.pid, barrier: s.bar,
      myPos: { x: this.ps.x, z: this.ps.z, yaw: this.yaw },
      feed: hud.get().feed.filter((f) => t - f.t < 7000), toasts: hud.get().toasts.filter((q) => t - q.t < 4500), gains: hud.get().gains.filter((q) => t - q.t < 2800),
      sub: hud.get().sub && t - hud.get().sub!.t < 6500 ? hud.get().sub : null,
    });
    void sprint; void now; void F_PROT; void F_RELOAD; void F_ADS; void F_GROUND;
  }
  private drawMinimap() {
    const cv = document.getElementById('minimap') as HTMLCanvasElement | null; const s = this.last; if (!cv || !s) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    this.mm.draw(ctx, cv.width, { px: this.ps.x, pz: this.ps.z, yaw: this.yaw, ents: s.ents, zs: s.zs, me: this.init.pid, team: this.init.team, obj: s.obj, mode: this.init.mode, radius: 140, shops: this.world.shops.filter((q) => q.modes.includes(this.init.mode) && (q.team < 0 || q.team === this.init.team)) });
  }

  // ------------------------------------------------------------------ ana döngü
  private frame = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const now = performance.now() / 1000, dt = Math.min(0.05, now - this.lastT); this.lastT = now;
    this.acc += dt; let n = 0;
    while (this.acc >= TICK_S && n < 5) { this.stepCmd(); this.acc -= TICK_S; n++; }
    if (n === 5) this.acc = 0;
    this.updateLocalWeapon(dt, now); this.updateCamera(dt, now); this.updateRemotes(dt, now); this.updateMarkers(dt, now);
    this.fx.update(dt); this.wv.update(now, this.camera.position);
    const sun = this.wv.sun, c = this.camera.position;
    sun.position.set(c.x - 120, c.y + 150, c.z - 90); sun.target.position.set(c.x, c.y, c.z); sun.target.updateMatrixWorld();
    this.renderer.clear(); this.renderer.render(this.scene, this.camera); this.renderer.clearDepth(); this.renderer.render(this.vm.scene, this.vm.camera);
    this.fpsN++; this.fpsT += dt; if (this.fpsT >= 0.5) { this.fps = Math.round(this.fpsN / this.fpsT); this.fpsN = 0; this.fpsT = 0; }
    this.pubT += dt; if (this.pubT > 0.066) { this.pubT = 0; this.publish(now); }
    this.mmT += dt; if (this.mmT > 0.05) { this.mmT = 0; this.drawMinimap(); }
    this.pingT += dt; if (this.pingT > 2) { this.pingT = 0; const t0 = performance.now(); getSocket().emit('net:ping', {}, () => { this.ping = Math.round(performance.now() - t0); }); }
  };

  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf); this.ro?.disconnect();
    for (const [t, ev, fn] of this.handlers) { if ((t as any).off && (ev === 'snap' || ev === 'ev')) (t as any).off(ev, fn); else t.removeEventListener(ev, fn); }
    if (document.pointerLockElement) document.exitPointerLock();
    this.wv?.dispose(); this.renderer?.dispose();
    this.renderer?.domElement.remove();
    ui.set({ locked: false, showBuy: false, showBoard: false });
  }
}

function init_team(i: MatchInit) { return i.team; }
void makeFlash; void ZOMBIE_TYPES;
