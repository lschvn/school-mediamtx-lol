import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { saveRelay } from './relay';

// Client for the LoL Watch API (../api). The API finds friends' live games and
// asks a PC agent to spectate and stream them; the phone then plays the WHEP stream.

const KEY = 'ward.api';

export type LiveGame = {
  gameId: number;
  platformId: string;
  queueId: number;
  gameMode: string;
  startedAt: number;
  lengthSec: number;
  participants: { riotId: string; championId: number; teamId: number; puuid: string | null }[];
};

export type Friend = {
  puuid: string;
  riotId: string;
  live: boolean;
  game: LiveGame | null;
  sessionId: string | null;
  error: string | null;
};

export type SessionStatus = 'pending' | 'launching' | 'streaming' | 'ended' | 'error';

export type Session = {
  id: string;
  riotId: string;
  status: SessionStatus;
  error: string | null;
  publishing: boolean | null;
  urls: { path: string; whep: string; whip: string; player: string };
};

// While developing, the phone reaches this machine through the Expo dev server.
export function defaultApi() {
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return host ? `http://${host}:3000` : '';
}

export function normalizeApi(input: string) {
  let s = input.trim().replace(/\/+$/, '');
  if (s && !/^https?:\/\//i.test(s)) s = `http://${s}`;
  if (s && !/:\d+$/.test(s.replace(/^https?:\/\//i, ''))) s = `${s}:3000`;
  return s;
}

export async function loadApi() {
  return (await AsyncStorage.getItem(KEY)) || defaultApi();
}

export async function saveApi(url: string) {
  await AsyncStorage.setItem(KEY, normalizeApi(url));
}

async function call<T>(base: string, method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error(`Pas de réponse de ${base.replace(/^https?:\/\//, '')}. Vérifie l’adresse et le réseau.`);
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error((data as { error?: string } | null)?.error ?? `L’API a répondu ${res.status}`);
  return data as T;
}

export const getFriends = (base: string) => call<{ friends: Friend[] }>(base, 'GET', '/api/friends').then((r) => r.friends);
export const addFriend = (base: string, riotId: string) => call(base, 'POST', '/api/friends', { riotId });
export const removeFriend = (base: string, puuid: string) => call(base, 'DELETE', `/api/friends/${encodeURIComponent(puuid)}`);
export const getSession = (base: string, id: string) => call<Session>(base, 'GET', `/api/sessions/${id}`);
export const stopSession = (base: string, id: string) => call<Session>(base, 'DELETE', `/api/sessions/${id}`);

// Starts (or joins) the stream of a friend's game and points the player at it.
export async function watchFriend(base: string, puuid: string) {
  const s = await call<Session>(base, 'POST', '/api/sessions', { puuid });
  const whep = new URL(s.urls.whep);
  await saveRelay({ server: whep.origin, path: s.urls.path });
  return s;
}

export function gameClock(g: LiveGame) {
  if (!g.startedAt) return 'Chargement';
  const sec = Math.max(0, Math.floor((Date.now() - g.startedAt) / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

const queues: Record<number, string> = { 420: 'Classée solo', 440: 'Classée flexible', 400: 'Normale draft', 430: 'Normale aveugle', 450: 'ARAM', 490: 'Partie rapide', 1700: 'Arena', 0: 'Personnalisée' };
export const queueName = (g: LiveGame) => queues[g.queueId] ?? g.gameMode;
