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
  close(): Promise<void>;
}

export function memoryStore(): Store {
  const players = new Map<string, Player & { tokenHash: string }>();
  const games: (GameRecord & { at: number })[] = [];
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
    async close() {},
  };
}
