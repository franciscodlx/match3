// What a finished level game does to the player's world, shared by the 2D and AR screens:
// stars and coins on a win, a life on a loss, and the game sent to the server either way.
import type { GameState } from '@match3/game-core';
import { addCoins, livesAt, loseLife, recordGame, winCoins, type GameResult } from '@match3/meta';
import { apiEnabled, submitGame, type SubmitResult } from '../net/api';
import { now } from '../store/clock';
import { getProgress, setProgress } from '../store/progress';
import { playlog } from './playlog';

export type StandingView =
  | { kind: 'sending' }
  | { kind: 'ranked'; rank: number; best: number; score: number }
  | { kind: 'unranked' } // won with a continue: kept, but not ranked
  | { kind: 'offline' };

export const standingOf = (res: SubmitResult | null): StandingView =>
  !res
    ? { kind: 'offline' }
    : res.ranked && res.best
      ? { kind: 'ranked', rank: res.best.rank, best: res.best.score, score: res.score }
      : { kind: 'unranked' };

/** A win: progress + coins now, then the server's verdict (null when there's no server). */
export function finishWin(levelId: string, deal: number, r: GameResult, final: GameState): Promise<StandingView> | null {
  setProgress((p) => addCoins(recordGame(p, levelId, r), winCoins(r.stars)));
  if (!apiEnabled) return null;
  return submitGame({ level: levelId, deal, swaps: final.swaps, continuesAt: final.continuesAt }).then(standingOf);
}

/** A final loss costs a life. A quit (mid-game) isn't a game, so it isn't sent. */
export function finishLoss(levelId: string, deal: number, r: GameResult, quit: boolean, final?: GameState) {
  setProgress((p) => loseLife(recordGame(p, levelId, r), now()));
  if (!quit && final) void submitGame({ level: levelId, deal, swaps: final.swaps, continuesAt: final.continuesAt });
  playlog({ type: 'session', event: 'life-lost', level: levelId, quit, lives: livesAt(getProgress(), now()).count });
}
