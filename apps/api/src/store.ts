// Persistence behind an interface: Postgres in production (pg-store.ts), memory in tests.
export type Player = { id: string; name: string };

export type GameRecord = {
  playerId: string;
  level: string;
  deal: number;
  status: 'won' | 'lost';
  score: number;
  stars: number;
  continues: number;
  swaps: unknown; // the replay log, kept so a ranked game can be re-checked later
};

export type RankEntry = { rank: number; playerId: string; name: string; score: number; stars: number };

/** "Beat my score on this exact board": a verified win, shared by link. */
export type Challenge = { id: string; playerId: string; name: string; level: string; deal: number; score: number; stars: number };
export type ChallengeResult = { playerId: string; status: 'won' | 'lost'; score: number; stars: number; swaps: unknown };
/** Best attempt per player on a challenge (wins first, then score). */
export type ChallengeEntry = { playerId: string; name: string; status: 'won' | 'lost'; score: number; stars: number };

/**
 * Ranking rule: a player's best score on a level, counting only wins without "continue"
 * (continues are bought with coins, and a ranking shouldn't be bought). Ties go to whoever got
 * there first.
 */
export interface Store {
  createPlayer(tokenHash: string, name: string): Promise<Player>;
  playerByToken(tokenHash: string): Promise<Player | null>;
  renamePlayer(id: string, name: string): Promise<void>;
  addGame(game: GameRecord): Promise<void>;
  leaderboard(level: string, limit: number): Promise<RankEntry[]>;
  rankOf(level: string, playerId: string): Promise<RankEntry | null>;
  createChallenge(c: Omit<Challenge, 'name'> & { swaps: unknown }): Promise<void>;
  challenge(id: string): Promise<Challenge | null>;
  addChallengeResult(challengeId: string, r: ChallengeResult): Promise<void>;
  challengeEntries(challengeId: string, limit: number): Promise<ChallengeEntry[]>;
  close(): Promise<void>;
}

export function memoryStore(): Store {
  const players = new Map<string, Player & { tokenHash: string }>();
  const games: (GameRecord & { at: number })[] = [];
  const challenges = new Map<string, Omit<Challenge, 'name'>>();
  const results: (ChallengeResult & { challengeId: string; at: number })[] = [];
  let clock = 0; // insertion order stands in for time: deterministic ties in tests

  const ranking = (level: string): RankEntry[] => {
    const best = new Map<string, GameRecord & { at: number }>();
    for (const g of games) {
      if (g.level !== level || g.status !== 'won' || g.continues > 0) continue;
      const b = best.get(g.playerId);
      if (!b || g.score > b.score) best.set(g.playerId, g);
    }
    return [...best.values()]
      .sort((a, b) => b.score - a.score || a.at - b.at)
      .map((g, i) => ({ rank: i + 1, playerId: g.playerId, name: players.get(g.playerId)!.name, score: g.score, stars: g.stars }));
  };

  return {
    async createPlayer(tokenHash, name) {
      const player = { id: crypto.randomUUID(), name };
      players.set(player.id, { ...player, tokenHash });
      return player;
    },
    async playerByToken(tokenHash) {
      for (const p of players.values()) if (p.tokenHash === tokenHash) return { id: p.id, name: p.name };
      return null;
    },
    async renamePlayer(id, name) {
      const p = players.get(id);
      if (p) p.name = name;
    },
    async addGame(game) {
      games.push({ ...game, at: clock++ });
    },
    async leaderboard(level, limit) {
      return ranking(level).slice(0, limit);
    },
    async rankOf(level, playerId) {
      return ranking(level).find((e) => e.playerId === playerId) ?? null;
    },
    async createChallenge({ swaps: _swaps, ...c }) {
      challenges.set(c.id, c);
    },
    async challenge(id) {
      const c = challenges.get(id);
      return c ? { ...c, name: players.get(c.playerId)!.name } : null;
    },
    async addChallengeResult(challengeId, r) {
      results.push({ ...r, challengeId, at: clock++ });
    },
    async challengeEntries(challengeId, limit) {
      const best = new Map<string, ChallengeResult & { at: number }>();
      for (const r of results) {
        if (r.challengeId !== challengeId) continue;
        const b = best.get(r.playerId);
        if (!b || betterAttempt(r, b)) best.set(r.playerId, r);
      }
      return [...best.values()]
        .sort((a, b) => (betterAttempt(a, b) ? -1 : betterAttempt(b, a) ? 1 : a.at - b.at))
        .slice(0, limit)
        .map((r) => ({ playerId: r.playerId, name: players.get(r.playerId)!.name, status: r.status, score: r.score, stars: r.stars }));
    },
    async close() {},
  };
}

/** Winning beats losing; then more points. */
const betterAttempt = (a: { status: string; score: number }, b: { status: string; score: number }) =>
  a.status !== b.status ? a.status === 'won' : a.score > b.score;
