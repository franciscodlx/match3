// HTTP API, built from its dependencies so tests run it in memory (app.inject) with no network.
//
//   POST  /v1/players                  → new anonymous player { id, name, token }
//   PATCH /v1/players/me               → rename                         (auth)
//   POST  /v1/games                    → submit a finished game, verified by replay (auth)
//   GET   /v1/levels/:id/leaderboard   → top scores, plus your own rank when authenticated
//   POST  /v1/challenges               → turn a verified win into a shareable challenge (auth)
//   GET   /v1/challenges/:id           → the challenge and everyone's best attempt
//   POST  /v1/challenges/:id/results   → play it: same level, same deal, no continues (auth)
//   GET   /r/:id                       → the link people share: a small page that opens the app
//
// Auth: `Authorization: Bearer <token>`. The token is the only credential of an anonymous account
// (kept in the device keychain); the database stores only its SHA-256.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import Fastify, { type FastifyRequest } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import type { Level, Swap } from '@match3/game-core';
import type { Player, Store } from './store.ts';
import { MAX_CONTINUES, verifyGame } from './verify.ts';
import { challengePage } from './page.ts';

export type Deps = {
  store: Store;
  levels: ReadonlyMap<string, Level>;
  logger?: boolean;
  /** Origin used in share links, e.g. https://match3.franciscodlx.dev. Default: the request's own. */
  publicUrl?: string;
  /** Team ID + bundle ID of the iOS app, for universal links (apple-app-site-association). */
  appleAppId?: string;
  /** Requests per minute per client; off when not set (tests). */
  rateLimit?: number;
};

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const defaultName = () => `Jugador ${1000 + Math.floor(Math.random() * 9000)}`;
const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0/O, 1/l/I
const challengeId = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const CHALLENGE_ID = '^[2-9a-zA-Z]{8}$';

const name = { type: 'string', minLength: 1, maxLength: 20, pattern: '^[^<>\\n\\r\\t]+$' } as const;
const cell = {
  type: 'object',
  required: ['r', 'c'],
  additionalProperties: false,
  properties: { r: { type: 'integer', minimum: 0, maximum: 7 }, c: { type: 'integer', minimum: 0, maximum: 7 } },
} as const;

const swapsSchema = { type: 'array', maxItems: 200, items: { type: 'array', minItems: 2, maxItems: 2, items: cell } } as const;
const gameSchema = {
  type: 'object',
  required: ['level', 'deal', 'swaps'],
  additionalProperties: false,
  properties: {
    level: { type: 'string', maxLength: 32 },
    deal: { type: 'integer', minimum: 0, maximum: 2_147_483_647 },
    swaps: swapsSchema,
    continuesAt: { type: 'array', maxItems: MAX_CONTINUES, items: { type: 'integer', minimum: 0 } },
  },
} as const;
type GameBody = { level: string; deal: number; swaps: Swap[]; continuesAt?: number[] };

export async function buildApp({ store, levels, logger = false, publicUrl, appleAppId, rateLimit: perMinute }: Deps) {
  // removeAdditional off: a body with fields we don't know (say, a claimed score) is refused, not cleaned.
  const app = Fastify({ logger, bodyLimit: 64 * 1024, ajv: { customOptions: { removeAdditional: false } } });

  async function playerOf(req: FastifyRequest): Promise<Player | null> {
    const h = req.headers.authorization;
    if (!h?.startsWith('Bearer ')) return null;
    return store.playerByToken(hashToken(h.slice(7)));
  }

  if (perMinute)
    await app.register(rateLimit, {
      max: perMinute,
      timeWindow: '1 minute',
      // Behind Cloudflare Tunnel every request comes from cloudflared: key on the visitor's IP.
      keyGenerator: (req) => (req.headers['cf-connecting-ip'] as string | undefined) ?? req.ip,
    });

  app.get('/health', { config: { rateLimit: false } }, async () => ({ ok: true }));

  // Universal links: iOS fetches this (through Apple's CDN) to let the app open /r/<id> links.
  if (appleAppId)
    app.get('/.well-known/apple-app-site-association', async (_req, reply) =>
      reply.type('application/json').send({
        applinks: { details: [{ appIDs: [appleAppId], components: [{ '/': '/r/*', comment: 'retos' }] }] },
      }),
    );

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

  app.post<{ Body: GameBody }>(
    '/v1/games',
    { schema: { body: gameSchema } },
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

  // ── Challenges ──

  const origin = (req: FastifyRequest) => publicUrl ?? `${req.protocol}://${req.host}`;
  const challengeView = async (id: string, me: Player | null) => {
    const c = await store.challenge(id);
    if (!c) return null;
    const entries = await store.challengeEntries(id, 50);
    const { playerId, ...rest } = c;
    return {
      ...rest,
      mine: playerId === me?.id,
      entries: entries.map(({ playerId: p, ...e }) => ({ ...e, me: p === me?.id })),
    };
  };

  app.post<{ Body: GameBody }>('/v1/challenges', { schema: { body: gameSchema } }, async (req, reply) => {
    const me = await playerOf(req);
    if (!me) return reply.code(401).send({ error: 'unauthorized' });
    const { level, deal, swaps, continuesAt = [] } = req.body;
    const v = verifyGame(levels, { level, deal, swaps, continuesAt });
    if (!v.ok) return reply.code(422).send({ error: v.reason });
    // Only a clean win sets a target: no losses, no extra moves (the friend can't buy them either).
    if (v.status !== 'won' || v.continues > 0) return reply.code(422).send({ error: 'not-a-clean-win' });
    const id = challengeId();
    await store.createChallenge({ id, playerId: me.id, level, deal, score: v.score, stars: v.stars, swaps });
    return reply.code(201).send({ id, url: `${origin(req)}/r/${id}`, level, score: v.score, stars: v.stars });
  });

  app.get<{ Params: { id: string } }>(
    '/v1/challenges/:id',
    { schema: { params: { type: 'object', properties: { id: { type: 'string', pattern: CHALLENGE_ID } } } } },
    async (req, reply) => {
      const view = await challengeView(req.params.id, await playerOf(req));
      return view ?? reply.code(404).send({ error: 'unknown-challenge' });
    },
  );

  app.post<{ Params: { id: string }; Body: { swaps: Swap[] } }>(
    '/v1/challenges/:id/results',
    {
      schema: {
        params: { type: 'object', properties: { id: { type: 'string', pattern: CHALLENGE_ID } } },
        body: { type: 'object', required: ['swaps'], additionalProperties: false, properties: { swaps: swapsSchema } },
      },
    },
    async (req, reply) => {
      const me = await playerOf(req);
      if (!me) return reply.code(401).send({ error: 'unauthorized' });
      const c = await store.challenge(req.params.id);
      if (!c) return reply.code(404).send({ error: 'unknown-challenge' });
      const v = verifyGame(levels, { level: c.level, deal: c.deal, swaps: req.body.swaps, continuesAt: [] });
      if (!v.ok) return reply.code(422).send({ error: v.reason });
      await store.addChallengeResult(c.id, { playerId: me.id, status: v.status, score: v.score, stars: v.stars, swaps: req.body.swaps });
      return {
        status: v.status,
        score: v.score,
        stars: v.stars,
        target: c.score,
        by: c.name,
        beat: v.status === 'won' && v.score > c.score,
        challenge: await challengeView(c.id, me),
      };
    },
  );

  app.get<{ Params: { id: string } }>('/r/:id', async (req, reply) => {
    const view = new RegExp(CHALLENGE_ID).test(req.params.id) ? await challengeView(req.params.id, null) : null;
    return reply
      .code(view ? 200 : 404)
      .type('text/html; charset=utf-8')
      .header('cache-control', 'no-store')
      .send(challengePage(view, `${origin(req)}/r/${req.params.id}`));
  });

  return app;
}
