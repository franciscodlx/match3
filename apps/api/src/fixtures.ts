// Test fixtures: real games played by the level bot, as the app would submit them.
import { findValidSwaps, playSwap, type GameState, type Level } from '@match3/game-core';
import { playBot } from '@match3/levels/src/bot.ts';
import { loadLevels } from './levels.ts';
import type { Submission } from './verify.ts';

export const LEVELS = loadLevels();
/** Plays the first valid swap until the game ends: a cheap, deterministic finisher. */
export function finish(g: GameState): GameState {
  while (g.status === 'playing') g = playSwap(g, ...findValidSwaps(g.board)[0]).state;
  return g;
}

/** A real game the bot won / lost on `level`, as the app would submit it. */
export function botGame(level: Level, want: 'won' | 'lost', topK = 1): Submission & { score: number } {
  for (let deal = 0; deal < 200; deal++) {
    const { state } = playBot(level, deal, topK);
    if (state.status === want) return { level: level.id, deal, swaps: state.swaps, continuesAt: [], score: state.score };
  }
  throw new Error(`no ${want} game found on level ${level.id}`);
}
