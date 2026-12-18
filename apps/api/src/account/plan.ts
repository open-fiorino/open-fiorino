/** A foreign key with ON DELETE CASCADE: `table.column` points at `parent.key`. */
export interface Link {
  table: string;
  column: string;
  parent: string;
  key: string;
}

/** Sign-in sessions only make sense on this server. */
const SKIP = new Set(['sessions']);

/**
 * Which rows of which table belong to user `$1`: tables that cascade from `users`, then tables
 * that cascade from those, and so on. Each `where` is a SQL condition on alias `t`.
 */
export function exportPlan(links: Link[]): { table: string; where: string }[] {
  const owned = new Map<string, (alias: string, depth: number) => string>([['users', () => '']]);
  const sorted = [...links].sort((a, b) => Number(b.parent === 'users') - Number(a.parent === 'users'));
  const plan: { table: string; where: string }[] = [];
  for (let grew = true; grew;) {
    grew = false;
    for (const l of sorted) {
      if (owned.has(l.table) || SKIP.has(l.table) || !owned.has(l.parent)) continue;
      const parent = owned.get(l.parent)!;
      const cond =
        l.parent === 'users'
          ? (a: string) => `${a}.${l.column} = $1`
          : (a: string, d: number) =>
              `${a}.${l.column} IN (SELECT p${d}.${l.key} FROM ${l.parent} p${d} WHERE ${parent(`p${d}`, d + 1)})`;
      owned.set(l.table, cond);
      plan.push({ table: l.table, where: cond('t', 0) });
      grew = true;
    }
  }
  return plan;
}
