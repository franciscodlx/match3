// HTTP behavior against both stores: memory always; Postgres too when TEST_DATABASE_URL is set
// (`pnpm db`, then `pnpm test:pg`). It wipes that database: never point it at real data.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './app.ts';
import { pgStore } from './pg-store.ts';
import { memoryStore, type Store } from './store.ts';
import { LEVELS, botGame } from './fixtures.ts';

const stores: [string, () => Promise<Store>][] = [['memory', async () => memoryStore()]];
const PG = process.env.TEST_DATABASE_URL;
if (PG)
  stores.push([
    'postgres',
    async () => {
      const s = await pgStore(PG);
      // Fresh data per run, schema kept.
      const { default: pg } = await import('pg');
      const c = new pg.Client(PG);
      await c.connect();
      await c.query('truncate players cascade');
      await c.end();
      return s;
    },
  ]);

for (const [kind, make] of stores)
  describe(`api (${kind})`, async () => {
    const store = await make();
    const app = await buildApp({ store, levels: LEVELS });
    after(() => app.close().then(() => store.close()));

    const newPlayer = async (name?: string) => {
      const r = await app.inject({ method: 'POST', url: '/v1/players', payload: name ? { name } : {} });
      assert.equal(r.statusCode, 201);
      return r.json() as { id: string; name: string; token: string };
    };
    const submit = (token: string, body: object) =>
      app.inject({ method: 'POST', url: '/v1/games', headers: { authorization: `Bearer ${token}` }, payload: body });
    const board = (level: string, token?: string) =>
      app
        .inject({ method: 'GET', url: `/v1/levels/${level}/leaderboard`, headers: token ? { authorization: `Bearer ${token}` } : {} })
        .then((r) => r.json());

    const L1 = LEVELS.get('1')!;
    const win = botGame(L1, 'won');
    const otherWin = botGame(L1, 'won', 3);
    const { score: _s, ...winBody } = win;
    const { score: _o, ...otherBody } = otherWin;

    test('anonymous players get a token and a default name', async () => {
      const p = await newPlayer();
      assert.match(p.name, /^Jugador \d{4}$/);
      assert.ok(p.token.length >= 40);
      const named = await newPlayer('Amado');
      assert.equal(named.name, 'Amado');
    });

    test('submitting needs a valid token', async () => {
      assert.equal((await submit('nope', winBody)).statusCode, 401);
    });

    test('a verified win is ranked; the score is the server’s, not the client’s', async () => {
      const p = await newPlayer('Ana');
      const r = await submit(p.token, { ...winBody });
      assert.equal(r.statusCode, 200);
      const body = r.json();
      assert.equal(body.score, win.score);
      assert.equal(body.ranked, true);
      assert.equal(body.best.rank, 1);
      // Extra fields (a claimed score) are refused outright.
      assert.equal((await submit(p.token, { ...winBody, score: 999999 })).statusCode, 400);
    });

    test('a forged game is rejected with the reason', async () => {
      const p = await newPlayer();
      const { score: _l, ...long } = botGame(LEVELS.get('9')!, 'lost', 8);
      const r = await submit(p.token, { ...long, swaps: long.swaps.slice(0, 10) });
      assert.equal(r.statusCode, 422);
      assert.equal(r.json().error, 'unfinished');
    });

    test('leaderboard: best per player, sorted, with my own rank', async () => {
      const [hi, lo] = win.score >= otherWin.score ? [winBody, otherBody] : [otherBody, winBody];
      const a = await newPlayer('Beto');
      const b = await newPlayer('Caro');
      await submit(a.token, lo);
      await submit(a.token, hi); // a's best is the higher one
      await submit(b.token, lo);
      const lb = await board('1', b.token);
      const scores = lb.entries.map((e: { score: number }) => e.score);
      assert.deepEqual(scores, [...scores].sort((x, y) => y - x));
      assert.equal(lb.entries.filter((e: { name: string }) => e.name === 'Beto').length, 1);
      assert.equal(lb.me.score, Math.min(win.score, otherWin.score));
      assert.equal(lb.entries.find((e: { me: boolean }) => e.me).name, 'Caro');
      assert.equal((await board('1')).me, null);
    });

    test('losses and continued games are kept but not ranked', async () => {
      const p = await newPlayer('Dani');
      const { score: _l, ...lost } = botGame(LEVELS.get('9')!, 'lost', 8);
      const r = await submit(p.token, lost);
      assert.equal(r.json().ranked, false);
      assert.equal(r.json().best, null);
      assert.ok(!(await board('9')).entries.some((e: { name: string }) => e.name === 'Dani'));
    });

    test('rename and unknown level', async () => {
      const p = await newPlayer();
      const r = await app.inject({ method: 'PATCH', url: '/v1/players/me', headers: { authorization: `Bearer ${p.token}` }, payload: { name: 'Eli' } });
      assert.equal(r.json().name, 'Eli');
      const bad = await app.inject({ method: 'PATCH', url: '/v1/players/me', headers: { authorization: `Bearer ${p.token}` }, payload: { name: '<b>' } });
      assert.equal(bad.statusCode, 400);
      assert.equal((await app.inject({ method: 'GET', url: '/v1/levels/nope/leaderboard' })).statusCode, 404);
    });
  });
