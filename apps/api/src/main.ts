// Entry point: Postgres store + levels + HTTP. Config from the environment only.
import { buildApp } from './app.ts';
import { loadLevels } from './levels.ts';
import { pgStore } from './pg-store.ts';

const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://match3:match3-dev@127.0.0.1:5434/match3';
const PORT = Number(process.env.PORT ?? 8788);
const HOST = process.env.HOST ?? '0.0.0.0';

const store = await pgStore(DATABASE_URL);
const app = await buildApp({ store, levels: loadLevels(), logger: true });
app.addHook('onClose', () => store.close());
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void app.close());
await app.listen({ port: PORT, host: HOST });
