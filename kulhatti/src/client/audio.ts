'use client';
// Tamamen prosedürel (WebAudio) ses sistemi: telifli ses dosyası kullanılmaz.
import type { WeaponDef } from '../shared/config';

type V3 = { x: number; y: number; z: number };

class AudioSys {
  ctx: AudioContext | null = null;
  master!: GainNode; sfx!: GainNode; music!: GainNode;
  noise!: AudioBuffer;
  vol = { master: 0.8, sfx: 1, music: 0.35 };
  active = 0;
  musicOn = false;
  tts = false;
  private lastStep = 0;

  init() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.sfx = this.ctx.createGain(); this.music = this.ctx.createGain();
    const comp = this.ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6;
    this.sfx.connect(comp); this.music.connect(comp); comp.connect(this.master); this.master.connect(this.ctx.destination);
    const n = this.ctx.sampleRate * 1.5; this.noise = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.setVolumes(this.vol);
    this.startMusic();
  }
  setVolumes(v: { master: number; sfx: number; music: number }) {
    this.vol = v;
    if (!this.ctx) return;
    this.master.gain.value = v.master; this.sfx.gain.value = v.sfx; this.music.gain.value = v.music * 0.5;
  }
  listener(p: V3, yaw: number) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
      l.forwardX.value = -Math.sin(yaw); l.forwardY.value = 0; l.forwardZ.value = -Math.cos(yaw);
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    }
  }
  private out(pos?: V3, vol = 1): AudioNode | null {
    if (!this.ctx || this.active > 28) return null;
    const g = this.ctx.createGain(); g.gain.value = vol;
    this.active++;
    setTimeout(() => { this.active = Math.max(0, this.active - 1); }, 1200);
    if (pos) {
      const p = this.ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 7; p.rolloffFactor = 1.3; p.maxDistance = 400;
      p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z;
      g.connect(p); p.connect(this.sfx);
    } else g.connect(this.sfx);
    return g;
  }
  private noiseBurst(dest: AudioNode, t: number, dur: number, f: number, type: BiquadFilterType = 'lowpass', gain = 1, q = 0.7) {
    const c = this.ctx!, s = c.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(dest); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  private tone(dest: AudioNode, t: number, f0: number, f1: number, dur: number, type: OscillatorType = 'sine', gain = 0.5) {
    const c = this.ctx!, o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.02);
  }

  shot(w: WeaponDef, pos?: V3) {
    const o = this.out(pos, w.snd.vol * (pos ? 1.4 : 0.9)); if (!o) return;
    const t = this.ctx!.currentTime, s = w.snd;
    if (w.cls === 'knife') { this.noiseBurst(o, t, 0.12, 2500, 'highpass', 0.4); return; }
    this.noiseBurst(o, t, s.decay, s.bright, 'lowpass', 0.9);
    this.noiseBurst(o, t, s.decay * 0.5, 6000, 'highpass', 0.35);
    this.tone(o, t, s.tone * 1.8, s.tone * 0.5, Math.min(0.25, s.decay), 'sine', 0.8);
    if (w.cls === 'sniper' || w.cls === 'shotgun') { this.noiseBurst(o, t + 0.03, 0.7, 500, 'lowpass', 0.5); this.tone(o, t, 60, 30, 0.5, 'sine', 0.7); }
    if (w.cls === 'pistol' && w.dmg > 50) this.tone(o, t, 120, 40, 0.3, 'sine', 0.8);
  }
  empty() { const o = this.out(undefined, 0.5); if (!o) return; const t = this.ctx!.currentTime; this.noiseBurst(o, t, 0.04, 3000, 'highpass', 0.8); }
  reload(stage: number, pos?: V3) {
    const o = this.out(pos, 0.5); if (!o) return; const t = this.ctx!.currentTime;
    for (const [dt, f] of [[0, 1800], [0.55, 900], [1.1, 2500], [1.5, 1400]]) if (stage >= 0) this.noiseBurst(o, t + dt * (stage ? 0.5 : 1), 0.06, f, 'bandpass', 0.7, 3);
  }
  impact(kind: number, pos: V3) {
    const o = this.out(pos, 0.6); if (!o) return; const t = this.ctx!.currentTime;
    if (kind === 2) { this.tone(o, t, 140, 60, 0.12, 'sine', 0.6); this.noiseBurst(o, t, 0.08, 900, 'lowpass', 0.4); }
    else { this.noiseBurst(o, t, 0.07, 4500, 'highpass', 0.5); this.tone(o, t, 220, 90, 0.06, 'triangle', 0.25); }
  }
  hit(head: boolean, kill: boolean) {
    const o = this.out(undefined, 0.6); if (!o) return; const t = this.ctx!.currentTime;
    this.tone(o, t, head ? 1900 : 1200, head ? 1700 : 1100, 0.07, 'sine', 0.5);
    if (head) this.tone(o, t + 0.06, 2400, 2200, 0.08, 'sine', 0.4);
    if (kill) this.tone(o, t + 0.1, 700, 500, 0.15, 'square', 0.15);
  }
  hurt() { const o = this.out(undefined, 0.9); if (!o) return; const t = this.ctx!.currentTime; this.tone(o, t, 90, 40, 0.2, 'sine', 0.9); this.noiseBurst(o, t, 0.1, 600, 'lowpass', 0.5); }
  step(pos?: V3, run = false) {
    const now = performance.now(); if (now - this.lastStep < 60) return; this.lastStep = now;
    const o = this.out(pos, run ? 0.35 : 0.22); if (!o) return; const t = this.ctx!.currentTime;
    this.noiseBurst(o, t, 0.08, 500 + Math.random() * 300, 'lowpass', 0.8);
  }
  jump() { const o = this.out(undefined, 0.25); if (!o) return; this.noiseBurst(o, this.ctx!.currentTime, 0.1, 400, 'lowpass', 0.6); }
  zombie(type: number, pos?: V3) {
    const o = this.out(pos, 0.7); if (!o) return; const c = this.ctx!, t = c.currentTime;
    const f = [90, 140, 60, 38][type] ?? 90, dur = type === 3 ? 1.4 : 0.7;
    const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.setValueAtTime(f, t); osc.frequency.linearRampToValueAtTime(f * 0.7, t + dur);
    const lfo = c.createOscillator(); lfo.frequency.value = 9 + Math.random() * 4; const lg = c.createGain(); lg.gain.value = f * 0.12; lfo.connect(lg); lg.connect(osc.frequency);
    const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 500;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.1); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(fl); fl.connect(g); g.connect(o); osc.start(t); lfo.start(t); osc.stop(t + dur); lfo.stop(t + dur);
  }
  barrier(open: boolean) {
    const o = this.out(undefined, 1); if (!o) return; const t = this.ctx!.currentTime;
    this.tone(o, t, open ? 70 : 500, open ? 700 : 60, 1.6, 'sawtooth', 0.35);
    this.noiseBurst(o, t, 1.4, open ? 1500 : 400, 'bandpass', 0.5, 1.2);
    if (open) this.tone(o, t + 0.2, 40, 25, 1.2, 'sine', 0.9);
  }
  chime(kind: string) {
    const o = this.out(undefined, 0.7); if (!o) return; const t = this.ctx!.currentTime;
    const seq: Record<string, number[]> = { capture: [523, 659, 784, 1046], flag: [440, 660], zone: [392, 523], wave: [330, 247, 330], boss: [110, 82, 55], end: [523, 392, 330, 262], ui: [880], good: [660, 880], bad: [300, 220] };
    (seq[kind] ?? seq.ui).forEach((f, i) => this.tone(o, t + i * 0.11, f, f * 0.995, kind === 'boss' ? 0.8 : 0.25, kind === 'boss' ? 'sawtooth' : 'triangle', kind === 'boss' ? 0.5 : 0.35));
  }
  radio(text: string) {
    const o = this.out(undefined, 0.5); if (!o) return; const t = this.ctx!.currentTime;
    this.noiseBurst(o, t, 0.25, 1800, 'bandpass', 0.6, 2); this.tone(o, t + 0.02, 1400, 1400, 0.06, 'square', 0.12); this.tone(o, t + 0.28, 1000, 1000, 0.05, 'square', 0.1);
    if (this.tts && 'speechSynthesis' in window) {
      try { const u = new SpeechSynthesisUtterance(text); u.lang = 'tr-TR'; u.rate = 1.05; u.volume = Math.min(1, this.vol.sfx * this.vol.master); window.speechSynthesis.speak(u); } catch { /* yok say */ }
    }
  }
  uiClick() { const o = this.out(undefined, 0.4); if (!o) return; this.tone(o, this.ctx!.currentTime, 700, 500, 0.05, 'square', 0.15); }

  private startMusic() {
    if (!this.ctx || this.musicOn) return; this.musicOn = true;
    const c = this.ctx;
    const mk = (f: number, type: OscillatorType, g: number) => {
      const o = c.createOscillator(); o.type = type; o.frequency.value = f; const gg = c.createGain(); gg.gain.value = g;
      const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 380;
      const l = c.createOscillator(); l.frequency.value = 0.05 + Math.random() * 0.08; const lg = c.createGain(); lg.gain.value = 120; l.connect(lg); lg.connect(fl.frequency);
      o.connect(fl); fl.connect(gg); gg.connect(this.music); o.start(); l.start();
    };
    mk(55, 'sawtooth', 0.18); mk(55.4, 'sawtooth', 0.15); mk(82.4, 'triangle', 0.12); mk(110.3, 'sine', 0.08);
    const pulse = () => {
      if (!this.ctx) return;
      const t = c.currentTime; const f = [110, 98, 123, 82][Math.floor(Math.random() * 4)];
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f; const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 1.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 6);
      o.connect(g); g.connect(this.music); o.start(t); o.stop(t + 6.2);
      setTimeout(pulse, 5000 + Math.random() * 5000);
    };
    pulse();
  }
}
export const audio = new AudioSys();
