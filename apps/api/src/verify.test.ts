import { test } from 'node:test';
import assert from 'node:assert/strict';
import { continueGame, dealLevel, newGame, playSwap } from '@match3/game-core';
import { LEVELS, botGame, finish } from './fixtures.ts';
import { verifyGame } from './verify.ts';

const L1 = LEVELS.get('1')!;

test('a real win is accepted with the score the replay computes', () => {
  const g = botGame(L1, 'won');
  const v = verifyGame(LEVELS, g);
  assert.ok(v.ok);
  assert.equal(v.status, 'won');
  assert.equal(v.score, g.score);
  assert.ok(v.stars >= 1);
});

test('a loss is accepted as lost, with no stars', () => {
  const g = botGame(LEVELS.get('9')!, 'lost', 8);
  const v = verifyGame(LEVELS, g);
  assert.ok(v.ok && v.status === 'lost' && v.stars === 0);
});

test('the same swaps on another deal are not the same game', () => {
  const g = botGame(L1, 'won');
  const v = verifyGame(LEVELS, { ...g, deal: g.deal + 1 });
  assert.ok(!v.ok || v.score !== g.score);
});

test('forged logs are rejected', () => {
  const g = botGame(L1, 'won');
  assert.deepEqual(verifyGame(LEVELS, { ...g, level: 'nope' }), { ok: false, reason: 'unknown-level' });
  const long = botGame(LEVELS.get('9')!, 'lost', 8); // ~34 swaps: half of it is a game still going
  assert.deepEqual(verifyGame(LEVELS, { ...long, swaps: long.swaps.slice(0, 10) }), { ok: false, reason: 'unfinished' });
  const bogus = [...g.swaps];
  bogus[1] = [{ r: 0, c: 0 }, { r: 7, c: 7 }];
  assert.deepEqual(verifyGame(LEVELS, { ...g, swaps: bogus }), { ok: false, reason: 'invalid-swap' });
  const tooMany = Array.from({ length: L1.moves + 1 }, () => g.swaps[0]);
  assert.deepEqual(verifyGame(LEVELS, { ...g, swaps: tooMany }), { ok: false, reason: 'too-many-swaps' });
  // A "continue" claimed while the game was still going never happened.
  assert.deepEqual(verifyGame(LEVELS, { ...g, continuesAt: [1] }), { ok: false, reason: 'bad-continues' });
  assert.deepEqual(verifyGame(LEVELS, { ...g, continuesAt: [5, 3] }), { ok: false, reason: 'bad-continues' });
});

test('a game revived with a continue replays, and reports it', () => {
  const lost = botGame(LEVELS.get('9')!, 'lost', 8);
  const level = dealLevel(LEVELS.get('9')!, lost.deal);
  let g = newGame(level);
  for (const [a, b] of lost.swaps) g = playSwap(g, a, b).state;
  g = finish(continueGame(g)!);
  const v = verifyGame(LEVELS, { level: '9', deal: lost.deal, swaps: g.swaps, continuesAt: g.continuesAt });
  assert.ok(v.ok);
  assert.equal(v.continues, 1);
  assert.equal(v.score, g.score);
});
