// Client for apps/api. The game never waits on the network: finished games go to a small queue
// in the key-value store and are sent in order; if the server is unreachable they stay there and
// go out on the next try (next game, app back in the foreground).
//
// The anonymous account is created lazily, on the first game sent. Its token lives in the iOS
// keychain (expo-secure-store), which also survives reinstalling the app.
import { useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import Storage from 'expo-sqlite/kv-store';
import type { Swap } from '@match3/game-core';

const BASE = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '');
export const apiEnabled = !!BASE;

// One account and one queue per server: a dev build pointed at the local API and then at
// production must not send the local token (or local games) to production.
const SERVER = (BASE ?? 'none').replace(/^https?:\/\//, '').replace(/[^a-zA-Z0-9.-]/g, '_');
const PLAYER_KEY = `match3.player.${SERVER}`;
const QUEUE_KEY = `match3.pendingGames.v1.${SERVER}`;
const MAX_QUEUE = 50;
const TIMEOUT_MS = 8000;
const keychain = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

export type PlayerAccount = { id: string; name: string; token: string };
export type GameSubmission = { level: string; deal: number; swaps: Swap[]; continuesAt: number[] };
export type Standing = { rank: number; score: number; stars: number };
export type SubmitResult = { status: 'won' | 'lost'; score: number; stars: number; ranked: boolean; best: Standing | null };
export type Leaderboard = {
  level: string;
  entries: { rank: number; name: string; score: number; stars: number; me: boolean }[];
  me: Standing | null;
};

class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(`${status} ${code}`);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      signal: ctrl.signal,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new HttpError(res.status, json.error ?? 'http');
    return json as T;
  } finally {
    clearTimeout(timer);
  }
}

// ── Account ──

let account: PlayerAccount | null = null;
let creating: Promise<PlayerAccount> | null = null;
const accountListeners = new Set<(a: PlayerAccount | null) => void>();

export function storedAccount(): PlayerAccount | null {
  if (!account) {
    try {
      const raw = SecureStore.getItem(PLAYER_KEY, keychain);
      account = raw ? (JSON.parse(raw) as PlayerAccount) : null;
    } catch {
      account = null; // keychain not readable (device locked since boot): try again later
    }
  }
  return account;
}

function saveAccount(a: PlayerAccount) {
  account = a;
  SecureStore.setItem(PLAYER_KEY, JSON.stringify(a), keychain);
  accountListeners.forEach((l) => l(a));
}

async function ensureAccount(): Promise<PlayerAccount> {
  const existing = storedAccount();
  if (existing) return existing;
  creating ??= request<PlayerAccount>('POST', '/v1/players', {})
    .then((a) => (saveAccount(a), a))
    .finally(() => (creating = null));
  return creating;
}

/** The ranking name; creates the account if there is none yet. */
export async function rename(name: string): Promise<PlayerAccount> {
  const a = await ensureAccount();
  const r = await request<{ id: string; name: string }>('PATCH', '/v1/players/me', { name }, a.token);
  const updated = { ...a, name: r.name };
  saveAccount(updated);
  return updated;
}

export function useAccount() {
  const [a, setA] = useState(storedAccount);
  useEffect(() => {
    accountListeners.add(setA);
    return () => void accountListeners.delete(setA);
  }, []);
  return a;
}

// ── Games ──

type Queued = GameSubmission & { id: string };
const readQueue = (): Queued[] => {
  try {
    return JSON.parse(Storage.getItemSync(QUEUE_KEY) ?? '[]') as Queued[];
  } catch {
    return [];
  }
};
const writeQueue = (q: Queued[]) => Storage.setItemSync(QUEUE_KEY, JSON.stringify(q.slice(-MAX_QUEUE)));

const waiting = new Map<string, (r: SubmitResult | null) => void>();
let flushing: Promise<void> | null = null;

/** Sends what's queued, oldest first. Stops at the first network failure; drops games the server rejects. */
export function flushGames(): Promise<void> {
  if (!apiEnabled) return Promise.resolve();
  flushing ??= (async () => {
    try {
      const a = await ensureAccount();
      for (let q = readQueue(); q.length > 0; q = readQueue()) {
        const { id, ...game } = q[0];
        let result: SubmitResult | null = null;
        try {
          result = await request<SubmitResult>('POST', '/v1/games', game, a.token);
        } catch (e) {
          if (!(e instanceof HttpError) || e.status >= 500 || e.status === 401) throw e; // retry later
          if (__DEV__) console.warn(`[api] game rejected: ${e.code}`, game.level, game.deal);
        }
        writeQueue(readQueue().filter((g) => g.id !== id));
        waiting.get(id)?.(result);
        waiting.delete(id);
      }
    } catch {
      // Offline or server down: the queue keeps them for next time.
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

/**
 * Queues a finished game and tries to send it. Resolves with the server's verdict (your rank),
 * or null if it couldn't be sent now or was rejected; a queued game is still sent later.
 */
export function submitGame(game: GameSubmission): Promise<SubmitResult | null> {
  if (!apiEnabled) return Promise.resolve(null);
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  writeQueue([...readQueue(), { ...game, id }]);
  const result = new Promise<SubmitResult | null>((resolve) => waiting.set(id, resolve));
  void flushGames().then(() => {
    // Still queued after this flush (offline): answer the screen now, the game goes later.
    if (waiting.has(id)) {
      waiting.get(id)?.(null);
      waiting.delete(id);
    }
  });
  return result;
}

export async function fetchLeaderboard(level: string): Promise<Leaderboard> {
  return request<Leaderboard>('GET', `/v1/levels/${encodeURIComponent(level)}/leaderboard?limit=50`, undefined, storedAccount()?.token);
}

// ── Challenges: "beat my score on this exact board" ──

export type ChallengeEntry = { name: string; status: 'won' | 'lost'; score: number; stars: number; me: boolean };
export type Challenge = {
  id: string;
  name: string; // who challenges
  level: string;
  deal: number;
  score: number;
  stars: number;
  mine: boolean;
  entries: ChallengeEntry[];
};
export type ChallengeAttempt = {
  status: 'won' | 'lost';
  score: number;
  stars: number;
  target: number;
  by: string;
  beat: boolean;
  challenge: Challenge;
};

/** Turns a clean win into a challenge link (the server re-checks the game). */
export async function createChallenge(game: GameSubmission): Promise<{ id: string; url: string; score: number }> {
  const a = await ensureAccount();
  return request('POST', '/v1/challenges', game, a.token);
}

export async function fetchChallenge(id: string): Promise<Challenge> {
  return request('GET', `/v1/challenges/${encodeURIComponent(id)}`, undefined, storedAccount()?.token);
}

export async function submitChallengeAttempt(id: string, swaps: Swap[]): Promise<ChallengeAttempt> {
  const a = await ensureAccount();
  return request('POST', `/v1/challenges/${encodeURIComponent(id)}/results`, { swaps }, a.token);
}
