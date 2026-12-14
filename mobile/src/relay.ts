import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

export type Relay = { server: string; path: string };

const KEY = 'ward.relay';

// While developing, the phone already reaches this machine through the Expo dev
// server, so its host is the best first guess for the MediaMTX address.
export function defaultServer() {
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return host ? `http://${host}:8889` : '';
}

export function normalizeServer(input: string) {
  let s = input.trim().replace(/\/+$/, '');
  if (s && !/^https?:\/\//i.test(s)) s = `http://${s}`;
  // MediaMTX serves WebRTC on 8889 by default.
  if (s && !/:\d+$/.test(s.replace(/^https?:\/\//i, ''))) s = `${s}:8889`;
  return s;
}

export function normalizePath(input: string) {
  return input.trim().replace(/^\/+|\/+$/g, '');
}

export const whepUrl = ({ server, path }: Relay) => `${server}/${path}/whep`;

export async function loadRelay(): Promise<Relay | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Relay) : null;
  } catch {
    return null;
  }
}

export async function saveRelay(relay: Relay) {
  await AsyncStorage.setItem(KEY, JSON.stringify(relay));
}

// MediaMTX answers OPTIONS on a WHEP endpoint with 204, which proves the server
// is reachable without opening a WebRTC session.
export async function probe(relay: Relay, timeoutMs = 4000): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(whepUrl(relay), { method: 'OPTIONS', signal: ctl.signal });
    if (res.status === 204 || res.ok) return { ok: true };
    return { ok: false, error: `Le serveur a répondu ${res.status}.` };
  } catch {
    return { ok: false, error: 'Pas de réponse à cette adresse. Vérifie l’IP, le port et que le téléphone est sur le même réseau.' };
  } finally {
    clearTimeout(timer);
  }
}
