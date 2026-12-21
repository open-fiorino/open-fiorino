import { createServer, type Server, type ServerResponse } from 'node:http';
import { addDays, today } from '../common/dates.js';

/**
 * A pretended EODHD on the loopback address: every share costs 50 of its currency, with as many days of history and
 * calls a day as a test says. It repeats the key in its errors, as a careless provider might.
 */
export class FakeEodhd {
  /** The days it has, counted back from today. */
  days = 3000;
  /** Calls left before it answers that the limit of the day is used up. */
  left = Infinity;
  readonly unknown = new Set<string>();
  readonly outOfPlan = new Set<string>();
  /** Paths asked for, with their first day, without the key. */
  readonly asked: string[] = [];
  readonly keys = new Set<string>();
  url = '';
  private server: Server | null = null;

  async start(): Promise<void> {
    this.server = createServer((req, res) => this.answer(new URL(req.url ?? '/', 'http://x'), res));
    await new Promise<void>((done) => this.server!.listen(0, '127.0.0.1', done));
    const at = this.server.address();
    this.url = `http://127.0.0.1:${typeof at === 'object' && at ? at.port : 0}`;
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise<void>((done) => (this.server ? this.server.close(() => done()) : done()));
  }

  private answer(url: URL, res: ServerResponse) {
    const key = url.searchParams.get('api_token') ?? '';
    const [, , kind, name = ''] = url.pathname.split('/').map(decodeURIComponent);
    const from = url.searchParams.get('from') ?? '';
    const send = (status: number, body: unknown) =>
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    if (this.left <= 0) return send(402, { error: `the calls of ${key} are used up` });
    this.left--;
    this.keys.add(key);
    this.asked.push(`${kind}/${name}${from && ` ${from}`}`);
    if (this.outOfPlan.has(name)) return send(403, { error: `not in the plan of ${key}` });
    if (this.unknown.has(name)) return send(404, { error: `Ticker Not Found, ${key}` });
    if (kind === 'search') {
      const exchange = url.searchParams.get('exchange') ?? 'WAR';
      return send(200, [
        {
          Code: name.toUpperCase(),
          Exchange: exchange,
          Name: `${name} (EODHD)`,
          Type: 'Common Stock',
          Currency: exchange === 'WAR' ? 'PLN' : 'USD',
        },
      ]);
    }
    if (kind !== 'eod') return send(200, []);
    const rows = [];
    for (let i = this.days; i >= 0; i--) {
      const date = addDays(today(), -i);
      if (date >= from) rows.push({ date, close: 50, adjusted_close: 1 });
    }
    return send(200, rows);
  }
}
