import pg from 'pg';
import type { Challenge, ChallengeEntry, GameRecord, Player, RankEntry, Store } from './store.ts';

// Schema changes are appended here, never edited: each runs once, in order, recorded in `migrations`.
const MIGRATIONS = [
  `create table players (
     id uuid primary key default gen_random_uuid(),
     token_hash text not null unique,
     name text not null,
     created_at timestamptz not null default now()
   );
   create table games (
     id bigserial primary key,
     player_id uuid not null references players(id) on delete cascade,
     level text not null,
     deal integer not null,
     status text not null check (status in ('won', 'lost')),
     score integer not null,
     stars smallint not null,
     continues smallint not null,
     swaps jsonb not null,
     created_at timestamptz not null default now()
   );
   create index games_ranked on games (level, player_id, score desc, created_at) where status = 'won' and continues = 0;`,
  `create table challenges (
     id text primary key,
     player_id uuid not null references players(id) on delete cascade,
     level text not null,
     deal integer not null,
     score integer not null,
     stars smallint not null,
     swaps jsonb not null,
     created_at timestamptz not null default now()
   );
   create table challenge_results (
     id bigserial primary key,
     challenge_id text not null references challenges(id) on delete cascade,
     player_id uuid not null references players(id) on delete cascade,
     status text not null check (status in ('won', 'lost')),
     score integer not null,
     stars smallint not null,
     swaps jsonb not null,
     created_at timestamptz not null default now()
   );
   create index challenge_results_by_challenge on challenge_results (challenge_id, player_id);`,
];

async function migrate(pool: pg.Pool) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock(4242)'); // two instances starting at once
    await client.query('create table if not exists migrations (n integer primary key, at timestamptz not null default now())');
    const { rows } = await client.query<{ n: number }>('select coalesce(max(n), 0) as n from migrations');
    for (let n = rows[0].n; n < MIGRATIONS.length; n++) {
      await client.query(MIGRATIONS[n]);
      await client.query('insert into migrations (n) values ($1)', [n + 1]);
    }
    await client.query('commit');
  } catch (e) {
    await client.query('rollback');
    throw e;
  } finally {
    client.release();
  }
}

// Best ranked game per player on a level, then everyone's position. Shared by both queries.
const RANKED = `
  with best as (
    select distinct on (player_id) player_id, score, stars, created_at
    from games
    where level = $1 and status = 'won' and continues = 0
    order by player_id, score desc, created_at
  )
  select row_number() over (order by b.score desc, b.created_at)::int as rank,
         b.player_id as "playerId", p.name, b.score, b.stars
  from best b join players p on p.id = b.player_id`;

export async function pgStore(connectionString: string): Promise<Store> {
  const pool = new pg.Pool({ connectionString, max: 10 });
  await migrate(pool);

  return {
    async createPlayer(tokenHash, name) {
      const { rows } = await pool.query<Player>('insert into players (token_hash, name) values ($1, $2) returning id, name', [tokenHash, name]);
      return rows[0];
    },
    async playerByToken(tokenHash) {
      const { rows } = await pool.query<Player>('select id, name from players where token_hash = $1', [tokenHash]);
      return rows[0] ?? null;
    },
    async renamePlayer(id, name) {
      await pool.query('update players set name = $2 where id = $1', [id, name]);
    },
    async addGame(g: GameRecord) {
      await pool.query(
        `insert into games (player_id, level, deal, status, score, stars, continues, swaps)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [g.playerId, g.level, g.deal, g.status, g.score, g.stars, g.continues, JSON.stringify(g.swaps)],
      );
    },
    async leaderboard(level, limit) {
      const { rows } = await pool.query<RankEntry>(`${RANKED} order by rank limit $2`, [level, limit]);
      return rows;
    },
    async rankOf(level, playerId) {
      const { rows } = await pool.query<RankEntry>(`select * from (${RANKED}) r where "playerId" = $2`, [level, playerId]);
      return rows[0] ?? null;
    },
    async createChallenge(c) {
      await pool.query(
        'insert into challenges (id, player_id, level, deal, score, stars, swaps) values ($1, $2, $3, $4, $5, $6, $7)',
        [c.id, c.playerId, c.level, c.deal, c.score, c.stars, JSON.stringify(c.swaps)],
      );
    },
    async challenge(id) {
      const { rows } = await pool.query<Challenge>(
        `select c.id, c.player_id as "playerId", p.name, c.level, c.deal, c.score, c.stars
         from challenges c join players p on p.id = c.player_id where c.id = $1`,
        [id],
      );
      return rows[0] ?? null;
    },
    async addChallengeResult(challengeId, r) {
      await pool.query(
        'insert into challenge_results (challenge_id, player_id, status, score, stars, swaps) values ($1, $2, $3, $4, $5, $6)',
        [challengeId, r.playerId, r.status, r.score, r.stars, JSON.stringify(r.swaps)],
      );
    },
    async challengeEntries(challengeId, limit) {
      const { rows } = await pool.query<ChallengeEntry>(
        `select * from (
           select distinct on (r.player_id) r.player_id as "playerId", p.name, r.status, r.score, r.stars, r.created_at
           from challenge_results r join players p on p.id = r.player_id
           where r.challenge_id = $1
           order by r.player_id, (r.status = 'won') desc, r.score desc, r.created_at
         ) best
         order by (status = 'won') desc, score desc, created_at
         limit $2`,
        [challengeId, limit],
      );
      return rows.map(({ playerId, name, status, score, stars }) => ({ playerId, name, status, score, stars }));
    },
    async close() {
      await pool.end();
    },
  };
}
