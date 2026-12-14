'use client';
import { io, type Socket } from 'socket.io-client';
import type { Ack, ChatMsg, LobbyState, MatchInit, Results, BoardRow } from '../shared/types';
import type { RoomSettings } from '../shared/config';
import { ui } from './store';

let sock: Socket | null = null;
const SKEY = 'kh_session';

export function getSocket(): Socket {
  if (sock) return sock;
  const url = process.env.NEXT_PUBLIC_GAME_SERVER_URL || undefined;
  sock = io(url, { path: '/socket.io', transports: ['websocket', 'polling'], reconnection: true, reconnectionDelay: 500, reconnectionDelayMax: 3000 });
  const s = sock;
  s.on('connect', () => {
    ui.set({ connected: true });
    const saved = readSession();
    if (saved && ui.get().screen !== 'menu') {
      s.emit('room:resume', { code: saved.code, token: saved.token }, (r: Ack) => {
        if (!r?.ok) { clearSession(); ui.set({ screen: 'menu', error: 'Oturum sona erdi; odaya yeniden katılın.', lobby: null }); }
      });
    }
  });
  s.on('disconnect', () => ui.set({ connected: false }));
  s.on('connect_error', () => ui.set({ connected: false }));
  s.on('lobby', (l: LobbyState) => {
    const st = ui.get();
    const patch: Partial<typeof st> = { lobby: l, code: l.code };
    if (l.phase === 'lobby' && (st.screen === 'menu' || st.screen === 'results' || st.screen === 'game' || st.screen === 'loading') && st.screen !== 'menu') patch.screen = 'lobby';
    if (l.phase === 'lobby' && st.screen === 'menu' && readSession()) patch.screen = 'lobby';
    ui.set(patch);
  });
  s.on('chat', (m: ChatMsg) => ui.set({ chat: [...ui.get().chat, m].slice(-60) }));
  s.on('match:init', (i: MatchInit) => ui.set({ init: i, screen: 'loading', results: null, board: [], loadPct: 0, showBuy: false, showBoard: false }));
  s.on('match:end', (r: Results) => ui.set({ results: r, screen: 'results', showBuy: false, showBoard: false, locked: false }));
  s.on('match:toLobby', () => ui.set({ screen: 'lobby', results: null, init: null }));
  s.on('board', (b: BoardRow[]) => ui.set({ board: b }));
  return s;
}

export interface Session { code: string; token: string; memberId: string }
function readSession(): Session | null { try { const r = sessionStorage.getItem(SKEY); return r ? (JSON.parse(r) as Session) : null; } catch { return null; } }
function writeSession(s: Session) { try { sessionStorage.setItem(SKEY, JSON.stringify(s)); } catch { /* yok say */ } }
export function clearSession() { try { sessionStorage.removeItem(SKEY); } catch { /* yok say */ } }

export function call<T = unknown>(ev: string, payload: object = {}): Promise<Ack<T>> {
  const s = getSocket();
  return new Promise((res) => {
    const t = setTimeout(() => res({ ok: false, err: 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.' }), 7000);
    s.emit(ev, payload, (r: Ack<T>) => { clearTimeout(t); res(r ?? { ok: false, err: 'Boş yanıt.' }); });
  });
}

async function enter(ev: 'room:create' | 'room:join', payload: object) {
  ui.set({ busy: true, error: '' });
  const r = await call<Session>(ev, payload);
  if (!r.ok || !r.data) { ui.set({ busy: false, error: r.err ?? 'Bağlanılamadı.' }); return false; }
  writeSession({ code: r.data.code, token: r.data.token, memberId: r.data.memberId });
  ui.set({ busy: false, screen: 'lobby', youId: r.data.memberId, code: r.data.code, chat: [] });
  return true;
}
export const createRoom = (name: string) => enter('room:create', { name });
export const joinRoom = (code: string, name: string) => enter('room:join', { code, name });
export async function leaveRoom() {
  await call('room:leave');
  clearSession();
  ui.set({ screen: 'menu', lobby: null, code: '', chat: [], init: null, results: null });
}
export const setReady = (ready: boolean) => call('lobby:ready', { ready });
export const swapTeam = () => call('lobby:swap');
export const updateSettings = (patch: Partial<RoomSettings>) => call('lobby:settings', { patch });
export const startMatch = () => call('lobby:start');
export const backToLobby = () => call('lobby:toLobby');
export const sendChat = (text: string) => call('chat', { text });
export const buyItem = (item: string) => call<{ msg: string }>('match:buy', { item }) as Promise<{ ok: boolean; msg?: string }>;
