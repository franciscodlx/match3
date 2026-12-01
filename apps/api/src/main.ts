// Entry point: Postgres store + levels + HTTP. Config from the environment only.
import { buildApp } from './app.ts';
import { loadLevels } from './levels.ts';
import { pgStore } from './pg-store.ts';

const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://match3:match3-dev@127.0.0.1:5434/match3';
const PORT = Number(process.env.PORT ?? 8788);
const HOST = process.env.HOST ?? '0.0.0.0';
const PUBLIC_URL = process.env.PUBLIC_URL; // e.g. https://match3.franciscodlx.dev (else each request's own origin)
const APPLE_APP_ID = process.env.APPLE_APP_ID ?? 'Z2G8RSF85P.com.helmmxfarma.match3';
const RATE_LIMIT = Number(process.env.RATE_LIMIT_PER_MINUTE ?? 240);

const store = await pgStore(DATABASE_URL);
const app = await buildApp({ store, levels: loadLevels(), logger: true, publicUrl: PUBLIC_URL, appleAppId: APPLE_APP_ID, rateLimit: RATE_LIMIT });
app.addHook('onClose', () => store.close());
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void app.close());
await app.listen({ port: PORT, host: HOST });
