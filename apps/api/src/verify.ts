// Score validation: the client never says what it scored. It sends the level, the deal and the
// swaps it played; the server replays them with game-core (deterministic) and takes the result
// from the replay. A made-up score can't be submitted, only a game that actually happens.
import { CONTINUE_MOVES, dealLevel, replay, starsFor, type Level, type Swap } from '@match3/game-core';

export type Submission = { level: string; deal: number; swaps: Swap[]; continuesAt: number[] };

export type Verdict =
  | { ok: true; status: 'won' | 'lost'; score: number; stars: number; continues: number }
  | { ok: false; reason: 'unknown-level' | 'too-many-swaps' | 'bad-continues' | 'invalid-swap' | 'unfinished' };

export const MAX_CONTINUES = 3;

export function verifyGame(levels: ReadonlyMap<string, Level>, s: Submission): Verdict {
  const level = levels.get(s.level);
  if (!level) return { ok: false, reason: 'unknown-level' };
  const continues = s.continuesAt.length;
  if (continues > MAX_CONTINUES || s.continuesAt.some((at, i) => at < 0 || (i > 0 && at <= s.continuesAt[i - 1])))
    return { ok: false, reason: 'bad-continues' };
  if (s.swaps.length > level.moves + continues * CONTINUE_MOVES) return { ok: false, reason: 'too-many-swaps' };

  const { state, invalidAt } = replay(dealLevel(level, s.deal), s.swaps, s.continuesAt);
  if (invalidAt !== null) return { ok: false, reason: 'invalid-swap' };
  // replay() skips a continue that couldn't happen (the game wasn't lost there): that's a forged log.
  if (state.continuesAt.length !== continues) return { ok: false, reason: 'bad-continues' };
  if (state.status === 'playing') return { ok: false, reason: 'unfinished' };
  return { ok: true, status: state.status, score: state.score, stars: state.status === 'won' ? starsFor(state) : 0, continues };
}
