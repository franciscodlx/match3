// The same level file the app ships, validated the same way. Read with fs because the levels
// package imports its JSON the bundler way (Metro), which plain Node doesn't do.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Level } from '@match3/game-core';
import { validateLevels } from '@match3/levels/src/validate.ts';

export function loadLevels(): Map<string, Level> {
  const dir = dirname(createRequire(import.meta.url).resolve('@match3/levels/package.json'));
  const raw = JSON.parse(readFileSync(join(dir, 'src', 'levels.json'), 'utf8'));
  return new Map(validateLevels(raw).map((l) => [l.id, l]));
}
