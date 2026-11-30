// HTTP API, built from its dependencies so tests run it in memory (app.inject) with no network.
//
//   POST  /v1/players                  → new anonymous player { id, name, token }
//   PATCH /v1/players/me               → rename                         (auth)
//   POST  /v1/games                    → submit a finished game, verified by replay (auth)
//   GET   /v1/levels/:id/leaderboard   → top scores, plus your own rank when authenticated
//
// Auth: `Authorization: Bearer <token>`. The token is the only credential of an anonymous account
// (kept in the device keychain); the database stores only its SHA-256.
import { createHash, randomBytes } from 'node:crypto';
import Fastify, { type FastifyRequest } from 'fastify';
import type { Level, Swap } from '@match3/game-core';
import type { Player, Store } from './store.ts';
import { MAX_CONTINUES, verifyGame } from './verify.ts';

export type Deps = { store: Store; levels: ReadonlyMap<string, Level>; logger?: boolean };

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const defaultName = () => `Jugador ${1000 + Math.floor(Math.random() * 9000)}`;

const name = { type: 'string', minLength: 1, maxLength: 20, pattern: '^[^<>\\n\\r\\t]+$' } as const;
const cell = {
  type: 'object',
  required: ['r', 'c'],
  additionalProperties: false,
  properties: { r: { type: 'integer', minimum: 0, maximum: 7 }, c: { type: 'integer', minimum: 0, maximum: 7 } },
} as const;

export async function buildApp({ store, levels, logger = false }: Deps) {
  // removeAdditional off: a body with fields we don't know (say, a claimed score) is refused, not cleaned.
  const app = Fastify({ logger, bodyLimit: 64 * 1024, ajv: { customOptions: { removeAdditional: false } } });

  async function playerOf(req: FastifyRequest): Promise<Player | null> {
    const h = req.headers.authorization;
    if (!h?.startsWith('Bearer ')) return null;
    return store.playerByToken(hashToken(h.slice(7)));
  }

  app.get('/health', async () => ({ ok: true }));

  app.post<{ Body: { name?: string } | undefined }>(
    '/v1/players',
    { schema: { body: { type: ['object', 'null'], additionalProperties: false, properties: { name } } } },
    async (req, reply) => {
      const token = randomBytes(32).toString('base64url');
      const player = await store.createPlayer(hashToken(token), req.body?.name?.trim() || defaultName());
      return reply.code(201).send({ ...player, token });
    },
  );

  app.patch<{ Body: { name: string } }>(
    '/v1/players/me',
    { schema: { body: { type: 'object', required: ['name'], additionalProperties: false, properties: { name } } } },
    async (req, reply) => {
      const me = await playerOf(req);
      if (!me) return reply.code(401).send({ error: 'unauthorized' });
      const newName = req.body.name.trim();
      await store.renamePlayer(me.id, newName);
      return { id: me.id, name: newName };
    },
  );

  app.post<{ Body: { level: string; deal: number; swaps: Swap[]; continuesAt?: number[] } }>(
    '/v1/games',
    {
      schema: {
        body: {
          type: 'object',
          required: ['level', 'deal', 'swaps'],
          additionalProperties: false,
          properties: {
            level: { type: 'string', maxLength: 32 },
            deal: { type: 'integer', minimum: 0, maximum: 2_147_483_647 },
            swaps: { type: 'array', maxItems: 200, items: { type: 'array', minItems: 2, maxItems: 2, items: cell } },
            continuesAt: { type: 'array', maxItems: MAX_CONTINUES, items: { type: 'integer', minimum: 0 } },
          },
        },
      },
    },
    async (req, reply) => {
      const me = await playerOf(req);
      if (!me) return reply.code(401).send({ error: 'unauthorized' });
      const { level, deal, swaps, continuesAt = [] } = req.body;
      const v = verifyGame(levels, { level, deal, swaps, continuesAt });
      if (!v.ok) return reply.code(422).send({ error: v.reason });
      await store.addGame({ playerId: me.id, level, deal, status: v.status, score: v.score, stars: v.stars, continues: v.continues, swaps });
      const ranked = v.status === 'won' && v.continues === 0;
      return {
        status: v.status,
        score: v.score,
        stars: v.stars,
        ranked,
        best: await store.rankOf(level, me.id), // your standing after this game (null if never ranked)
      };
    },
  );

  app.get<{ Params: { id: string }; Querystring: { limit?: number } }>(
    '/v1/levels/:id/leaderboard',
    { schema: { querystring: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } } } } },
    async (req, reply) => {
      if (!levels.has(req.params.id)) return reply.code(404).send({ error: 'unknown-level' });
      const me = await playerOf(req);
      const entries = await store.leaderboard(req.params.id, req.query.limit ?? 50);
      return {
        level: req.params.id,
        entries: entries.map(({ playerId, ...e }) => ({ ...e, me: playerId === me?.id })),
        me: me ? await store.rankOf(req.params.id, me.id).then((r) => r && { rank: r.rank, score: r.score, stars: r.stars }) : null,
      };
    },
  );

  return app;
}
