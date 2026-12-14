import type { ModeId, RoomSettings } from './config';

export interface Cmd { s: number; f: number; r: number; y: number; p: number; b: number; w: number; rt: number }
export interface PhysState { x: number; y: number; z: number; vx: number; vy: number; vz: number; g: boolean; c: boolean }

export interface EntSnap { id: number; tm: number; x: number; y: number; z: number; yw: number; pt: number; hp: number; fl: number; w: number; sp: number }
export interface ZSnap { id: number; ty: number; x: number; y: number; z: number; yw: number; hp: number; at: number }
export interface MeSnap {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; g: boolean; c: boolean;
  hp: number; ar: number; cr: number; slot: number; alive: boolean; resp: number; rl: number;
  inv: ([number, number, number] | null)[]; // [silah indeksi, şarjör, yedek]
  buy: boolean; shop: number; prot: boolean; spd: number;
}
export type ObjState = Record<string, unknown>;
export interface Snapshot {
  t: number; ack: number; ph: 'wait' | 'prep' | 'live' | 'over'; tl: number; pl: number; // pl = faz süresi (ms) ; tl = kalan
  ents: EntSnap[]; zs: ZSnap[]; me: MeSnap; sc: [number, number]; obj: ObjState; bar: boolean; ot: boolean;
}
export interface BoardRow { id: number; name: string; tm: number; bot: boolean; k: number; d: number; a: number; caps: number; obj: number; cr: number; off: boolean }

export type GEvent =
  | { k: 'shot'; p: number; w: number; o: [number, number, number]; e: number[]; hit: number }
  | { k: 'hit'; head: boolean; kill: boolean; dmg: number }
  | { k: 'hurt'; dmg: number; fx: number; fz: number }
  | { k: 'kill'; killer: string; victim: string; kt: number; vt: number; w: number; head: boolean }
  | { k: 'msg'; text: string; kind: 'info' | 'good' | 'bad' | 'obj' }
  | { k: 'radio'; text: string }
  | { k: 'sfx'; id: string; x?: number; y?: number; z?: number }
  | { k: 'credit'; n: number; why: string }
  | { k: 'reload'; p: number }
  | { k: 'spawn'; p: number }
  | { k: 'zdie'; id: number; x: number; y: number; z: number; ty: number }
  | { k: 'zatk'; id: number }
  | { k: 'barrier'; open: boolean };

export interface Slot { kind: 'human' | 'bot' | 'empty'; id?: string; name: string; ready?: boolean; host?: boolean; connected?: boolean }
export interface LobbyState {
  code: string; hostId: string; phase: 'lobby' | 'loading' | 'match' | 'results';
  settings: RoomSettings; teams: Slot[][]; humans: number; maxHumans: number; canStart: boolean; reason: string;
}
export interface ResultRow { pid: number; name: string; team: number; bot: boolean; k: number; d: number; a: number; caps: number; obj: number; cr: number }
export interface Results {
  mode: ModeId; winner: 0 | 1 | null; coop: boolean; headline: string; detail: string; scores: [number, number]; rows: ResultRow[]; durationMs: number;
}
export interface MatchInit { pid: number; mode: ModeId; team: number; seed: number; name: string; settings: RoomSettings; prepMs: number }
export interface ChatMsg { from: string; text: string; team: number; scope: 'all' | 'team' | 'sys'; t: number }

export interface Ack<T = object> { ok: boolean; err?: string; data?: T }
