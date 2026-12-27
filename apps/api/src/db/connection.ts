import { databaseUrl } from './db.service.js';

/** How the programs of PostgreSQL find the database: in their environment, as arguments are open to every process. */
export function connection(url = databaseUrl()): Record<string, string> {
  const u = new URL(url);
  const env = {
    PGHOST: decodeURIComponent(u.hostname),
    PGPORT: u.port,
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.slice(1)),
    PGSSLMODE: u.searchParams.get('sslmode') ?? '',
  };
  return Object.fromEntries(Object.entries(env).filter(([, v]) => v));
}
