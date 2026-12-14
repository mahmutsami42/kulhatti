'use client';
import { useSyncExternalStore } from 'react';
import type { BoardRow, ChatMsg, LobbyState, MatchInit, Results } from '../shared/types';
import type { LogEntry } from '../shared/story';
import type { ModeId } from '../shared/config';

export function createStore<T extends object>(init: T) {
  let s = init;
  const subs = new Set<() => void>();
  const get = () => s;
  const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
  return {
    get,
    set(p: Partial<T>) { s = { ...s, ...p }; subs.forEach((f) => f()); },
    use: () => useSyncExternalStore(sub, get, get),
  };
}

export interface Settings { sens: number; fov: number; master: number; sfx: number; music: number; quality: 'low' | 'medium' | 'high'; scale: number; tts: boolean }
export const DEFAULT_SETTINGS: Settings = { sens: 1, fov: 80, master: 0.8, sfx: 1, music: 0.35, quality: 'medium', scale: 1, tts: false };

export function loadSettings(): Settings {
  try { const r = localStorage.getItem('kh_settings'); if (r) return { ...DEFAULT_SETTINGS, ...JSON.parse(r) }; } catch { /* yok say */ }
  return { ...DEFAULT_SETTINGS };
}
export function saveSettings(s: Settings) { try { localStorage.setItem('kh_settings', JSON.stringify(s)); } catch { /* yok say */ } }

export interface UIState {
  screen: 'menu' | 'lobby' | 'loading' | 'game' | 'results';
  name: string; connected: boolean; error: string; busy: boolean;
  lobby: LobbyState | null; youId: string; code: string;
  chat: ChatMsg[]; init: MatchInit | null; results: Results | null; board: BoardRow[];
  settings: Settings;
  showBoard: boolean; showBuy: boolean; chatOpen: boolean; locked: boolean; showSettings: boolean; showHelp: boolean; showStory: boolean;
  log: LogEntry | null; logsFound: number[]; seenIntro: boolean; loadPct: number; modeSel: ModeId;
}

export const ui = createStore<UIState>({
  screen: 'menu', name: '', connected: false, error: '', busy: false,
  lobby: null, youId: '', code: '', chat: [], init: null, results: null, board: [],
  settings: DEFAULT_SETTINGS,
  showBoard: false, showBuy: false, chatOpen: false, locked: false, showSettings: false, showHelp: false, showStory: false,
  log: null, logsFound: [], seenIntro: false, loadPct: 0, modeSel: 'tdm',
});

export interface FeedItem { id: number; text: string; killer: string; victim: string; kt: number; vt: number; t: number; head: boolean; me: boolean }
export interface Toast { id: number; text: string; kind: 'info' | 'good' | 'bad' | 'obj'; t: number }
export interface Gain { id: number; text: string; t: number }

export interface HudState {
  hp: number; armor: number; credits: number; alive: boolean; respawn: number; prot: boolean;
  wname: string; wcls: string; mag: number; res: number; reload: number; slotNames: (string | null)[]; slot: number;
  phase: string; tl: number; scores: [number, number]; obj: Record<string, unknown>; ot: boolean;
  spread: number; ads: number; scoped: boolean; hitT: number; hitHead: boolean; hitKill: boolean;
  hurt: { a: number; t: number }[]; prompt: string; boundary: boolean; shop: boolean; canBuy: boolean; fps: number; ping: number;
  carrying: boolean; team: number; mode: ModeId; pid: number; barrier: boolean;
  feed: FeedItem[]; toasts: Toast[]; sub: { text: string; t: number } | null; gains: Gain[];
  myPos: { x: number; z: number; yaw: number };
}
export const hud = createStore<HudState>({
  hp: 100, armor: 0, credits: 0, alive: true, respawn: 0, prot: false, wname: '', wcls: 'pistol', mag: 0, res: 0, reload: 0, slotNames: [null, null, null], slot: 1,
  phase: 'wait', tl: 0, scores: [0, 0], obj: {}, ot: false, spread: 0, ads: 0, scoped: false, hitT: 0, hitHead: false, hitKill: false, hurt: [], prompt: '', boundary: false,
  shop: false, canBuy: false, fps: 0, ping: 0, carrying: false, team: 0, mode: 'tdm', pid: 0, barrier: false,
  feed: [], toasts: [], sub: null, gains: [], myPos: { x: 0, z: 0, yaw: 0 },
});
