import { readFileSync } from 'node:fs';
import { CannotStart } from '../common/cannot-start.js';
import type { Queryable } from '../db/db.service.js';
import { type SourceId, SOURCES } from './symbols.js';

type Env = Record<string, string | undefined>;

/** The key of a source that needs one, from `PRICE_API_KEY` or the file named by `PRICE_API_KEY_FILE`. */
function keyOf(env: Env): string {
  const file = env['PRICE_API_KEY_FILE']?.trim();
  if (!file) return env['PRICE_API_KEY']?.trim() ?? '';
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    throw new CannotStart('PRICE_API_KEY_FILE names a file that cannot be read.');
  }
}

/** What the settings say: a source, or nothing. A wrong name or a missing key stops the start with a sentence. */
export function chosenSource(env: Env = process.env): { source: SourceId | undefined; key: string } {
  const given = env['PRICE_SOURCE']?.trim();
  const key = keyOf(env);
  if (!given) return { source: undefined, key };
  const source = SOURCES.find((s) => s === given);
  if (!source)
    throw new CannotStart(`PRICE_SOURCE is "${given}". Give one of: ${SOURCES.join(', ')} (docs/prices.md).`);
  if (source === 'eodhd' && !key)
    throw new CannotStart('PRICE_SOURCE=eodhd needs your own key: set PRICE_API_KEY or PRICE_API_KEY_FILE.');
  return { source, key };
}

/** The source in use: the setting, else what the database started with (see the migration of `server_facts`). */
export async function sourceInUse(q: Queryable, env: Env = process.env) {
  const { source, key } = chosenSource(env);
  if (source) return { source, key };
  const [row] = await q.query<{ value: string }>(
    `SELECT value FROM server_facts WHERE name = 'price_source'`,
  );
  return { source: SOURCES.find((s) => s === row?.value) ?? 'off', key };
}
