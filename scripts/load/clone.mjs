/**
 * Copies the invented homes of one database into thousands of homes in another: see `seed.mjs`.
 * Every id moves by a multiple of STEP, found from the foreign keys, so a new table is copied by itself.
 */
import { connect, create } from './server.mjs';

export const STEP = 100_000;
/** Homes share the shares they hold with every hundredth home, so the server knows about 1,500 of them. */
const CATALOGUES = 100;
/** Half of the homes have one person, a third two, the rest a child too. */
const HOME_OF = 'CASE WHEN k % 20 < 10 THEN 1 WHEN k % 20 < 17 THEN 2 ELSE 3 END';
/** The same in code: which of the three homes the home `k` is a copy of. */
export const templateOf = (k) => (k % 20 < 10 ? 1 : k % 20 < 17 ? 2 : 3);

/** Read by everybody, or not a part of a home. */
const SHARED = new Set([
  'migrations',
  'fx_rates',
  'price_index',
  'market_rates',
  'isin_symbols',
  'bond_rates',
]);
const CATALOGUE = new Set(['instruments', 'prices', 'splits', 'dividends']);
/** Columns with ids that no foreign key names. */
const LOOSE = {
  'category_rules.tx_ids': 'bank_tx',
  'category_rules.gone_from': 'users',
  'bills.tx_ids': 'bank_tx',
  'bills.gone_from': 'users',
  'hide_rules.hidden_from': 'users',
  'badge_awards.members': 'users',
  'badge_months.members': 'users',
};
/** Texts that must be unique on the server. A session gets the token `load-<id of the person>`. */
const UNIQUE = {
  'users.email': "'home' || k || '-' || t.email",
  'sessions.token_hash': `encode(sha256(convert_to('load-' || (t.user_id + k * ${STEP}), 'UTF8')), 'hex')`,
  'api_tokens.token_hash': 'md5(t.token_hash || k)',
  'invites.token_hash': 'md5(t.token_hash || k)',
  'app_invites.token_hash': 'md5(t.token_hash || k)',
  'public_profiles.link': 't.link || k',
  'instruments.symbol': "split_part(t.symbol, '.', 1) || k || '.' || split_part(t.symbol, '.', 2)",
};
/** Small purchases differ between homes; the same for all rows of a home, so pairs of equal amounts stay pairs. */
const VALUES = {
  'bank_tx.amount':
    'CASE WHEN t.amount < 0 AND t.amount > -600 AND NOT EXISTS (SELECT 1 FROM bank_tx_splits s WHERE s.tx_id = t.id) THEN round(t.amount * (0.7 + (k * 37 % 61) / 100.0), 2) ELSE t.amount END',
};

export async function cloneHomes(from, to, homes) {
  await create(to, from);
  const db = await connect(to);
  const rows = async (text, values) => (await db.query(text, values)).rows;
  // No triggers and no checks of foreign keys while copying.
  await db.query('SET session_replication_role = replica');
  await db.query("SET maintenance_work_mem = '1GB'; SET work_mem = '256MB'; SET synchronous_commit = off");

  const columns = await rows(`
  SELECT c.relname AS table, a.attname AS column, a.attname = 'id' AS identity, a.atttypid = 'bigint[]'::regtype AS list,
         (SELECT f.confrelid::regclass::text FROM pg_constraint f
          WHERE f.contype = 'f' AND f.conrelid = c.oid AND a.attnum = ANY (f.conkey) LIMIT 1) AS target
  FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
  WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace ORDER BY 1, a.attnum`);
  const tables = Map.groupBy(columns, (c) => c.table);

  // Indexes that keep nothing unique come back at the end, which is much faster.
  const indexes = await rows(
    `
  SELECT indexrelid::regclass::text AS name, pg_get_indexdef(indexrelid) AS definition FROM pg_index
  WHERE NOT indisunique AND indrelid::regclass::text = ANY ($1)`,
    [[...tables.keys()]],
  );
  for (const i of indexes) await db.query(`DROP INDEX ${i.name}`);

  const moved = (value, target, list) => {
    const by = CATALOGUE.has(target) ? `(k % ${CATALOGUES}) * ${STEP}` : `k * ${STEP}`;
    return list ? `ARRAY(SELECT x + ${by} FROM unnest(${value}) x)` : `${value} + ${by}`;
  };
  const value = (c) => {
    const key = `${c.table}.${c.column}`;
    if (UNIQUE[key]) return UNIQUE[key];
    if (VALUES[key]) return VALUES[key];
    const target = c.identity ? c.table : (c.target ?? LOOSE[key]);
    if (c.list && !target) throw new Error(`${key} holds ids: name their table in LOOSE`);
    return target ? moved(`t.${c.column}`, target, c.list) : `t.${c.column}`;
  };
  /** The home a row belongs to, through the foreign keys. */
  const homeOf = new Map([
    ['households', (t) => `${t}.id`],
    ['users', (t) => `${t}.household_id`],
  ]);
  for (let more = true; more;) {
    more = false;
    for (const [table, cs] of tables) {
      if (homeOf.has(table)) continue;
      const c = cs.find((x) => x.target === 'households') ?? cs.find((x) => homeOf.has(x.target));
      if (!c) continue;
      homeOf.set(table, (t) =>
        c.target === 'households'
          ? `${t}.${c.column}`
          : `(SELECT ${homeOf.get(c.target)('p' + table.length)} FROM ${c.target} p${table.length} WHERE p${table.length}.id = ${t}.${c.column})`,
      );
      more = true;
    }
  }

  const copy = async (table, from, where, order = '') => {
    const cs = tables.get(table);
    await db.query(`INSERT INTO ${table} (${cs.map((c) => c.column).join(', ')}) OVERRIDING SYSTEM VALUE
    SELECT ${cs.map(value).join(', ')} FROM ${from} ${where} ${order}`);
  };
  const started = Date.now();
  for (const table of tables.keys()) {
    if (SHARED.has(table)) continue;
    if (CATALOGUE.has(table)) {
      await copy(table, `${table} t CROSS JOIN generate_series(1, ${CATALOGUES - 1}) k`, '');
      continue;
    }
    if (!homeOf.has(table)) throw new Error(`${table} belongs to no home: name it in SHARED`);
    await db.query(
      `CREATE TEMP TABLE source AS SELECT ${homeOf.get(table)('x')} AS home, x.* FROM ${table} x`,
    );
    const from = `source t JOIN generate_series(1, ${homes}) k ON t.home = ${HOME_OF}`;
    // Statements arrive month by month from everybody, so rows of one home are not next to each other on the disk.
    if (table === 'bank_tx') {
      const months = await rows(`SELECT DISTINCT to_char(date, 'YYYY-MM') AS m FROM source ORDER BY 1`);
      for (const { m } of months)
        await copy(table, from, `WHERE to_char(t.date, 'YYYY-MM') = '${m}'`, 'ORDER BY k');
    } else await copy(table, from, '', 'ORDER BY k');
    await db.query('DROP TABLE source');
  }
  console.log(`rows copied in ${Math.round((Date.now() - started) / 1000)} s`);
  for (const i of indexes) await db.query(i.definition);
  for (const c of columns.filter((x) => x.identity))
    await db.query(
      `SELECT setval(s, (SELECT coalesce(max(id), 1) FROM ${c.table})) FROM pg_get_serial_sequence($1, 'id') s WHERE s IS NOT NULL`,
      [c.table],
    );
  await db.query('VACUUM ANALYZE');
  await checkLinks(rows);
  console.log(`ready in ${Math.round((Date.now() - started) / 1000)} s`);
  for (const t of ['households', 'users', 'bank_tx', 'broker_ops', 'prices']) {
    const [{ n }] = await rows(`SELECT count(*)::int AS n FROM ${t}`);
    console.log(`${t} ${n}`);
  }
  await db.end();
}

/** Foreign keys were not checked while copying: every one must lead to a row, which has the same offset as the home. */
async function checkLinks(rows) {
  const links = await rows(`
    SELECT f.conrelid::regclass::text AS child, a.attname AS "column", f.confrelid::regclass::text AS parent
    FROM pg_constraint f JOIN pg_attribute a ON a.attrelid = f.conrelid AND a.attnum = f.conkey[1]
    JOIN pg_attribute b ON b.attrelid = f.confrelid AND b.attnum = f.confkey[1]
    WHERE f.contype = 'f' AND b.attname = 'id'`);
  for (const l of links) {
    const [{ n }] = await rows(`SELECT count(*)::int AS n FROM ${l.child} c
      WHERE c.${l.column} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${l.parent} p WHERE p.id = c.${l.column})`);
    if (n) throw new Error(`${n} rows of ${l.child}.${l.column} lead to no ${l.parent}`);
  }
}
