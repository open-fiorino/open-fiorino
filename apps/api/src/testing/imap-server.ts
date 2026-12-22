import { createServer, type Server, type Socket } from 'node:net';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

interface Stored {
  uid: number;
  raw: Buffer;
  date: Date;
}

/**
 * An IMAP server for tests: one folder, plain TCP, the commands OpenFiorino uses. Every command is kept in
 * `commands` (without the login line), so tests can prove the folder is only read.
 */
export class FakeImap {
  readonly commands: string[] = [];
  readonly logins: string[] = [];
  uidValidity = 7001;
  private readonly messages: Stored[] = [];
  private nextUid = 1;
  private server: Server | null = null;
  private readonly sockets = new Set<Socket>();

  constructor(
    private readonly user = 'ola@example.com',
    private readonly password = 'haslo-aplikacji',
    private readonly folder = 'INBOX',
  ) {}

  add(raw: Buffer | string, date = new Date()): number {
    const uid = this.nextUid++;
    this.messages.push({ uid, raw: Buffer.from(raw), date });
    return uid;
  }

  async start(): Promise<number> {
    this.server = createServer((s) => this.session(s));
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
    const address = this.server.address();
    return typeof address === 'object' && address ? address.port : 0;
  }

  async stop(): Promise<void> {
    for (const s of this.sockets) s.destroy();
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }

  private session(socket: Socket) {
    this.sockets.add(socket);
    socket.on('close', () => this.sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    let buf = Buffer.alloc(0);
    let parts: Buffer[] = [];
    let need = 0;
    let authed = false;
    socket.write('* OK fake IMAP ready\r\n');
    socket.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        if (need) {
          if (buf.length < need) return;
          parts.push(buf.subarray(0, need));
          buf = buf.subarray(need);
          need = 0;
          continue;
        }
        const end = buf.indexOf('\r\n');
        if (end < 0) return;
        const line = buf.subarray(0, end);
        buf = buf.subarray(end + 2);
        const lit = /\{(\d+)\+?\}$/.exec(line.toString('latin1'));
        if (lit) {
          parts.push(Buffer.from(line.toString('latin1').slice(0, lit.index)), Buffer.from('\0'));
          need = Number(lit[1]);
          socket.write('+ go on\r\n');
          continue;
        }
        parts.push(line);
        const command = Buffer.concat(parts);
        parts = [];
        authed = this.answer(socket, command, authed);
      }
    });
  }

  /** Arguments of a command: atoms, quoted strings and literals (marked by NUL). */
  private args(text: Buffer): string[] {
    const out: string[] = [];
    const s = text.toString('utf8');
    const re = /"((?:[^"\\]|\\.)*)"|\0|(\S+)/g;
    const chunks = s.split('\0');
    if (chunks.length > 1) {
      // Literal values sit between NUL markers: "LOGIN " NUL user " " NUL pass.
      const lits: string[] = [];
      for (let i = 1; i < chunks.length; i++) {
        const m = /^([^]*?)( |$)/.exec(chunks[i]);
        lits.push(m ? m[1] : chunks[i]);
      }
      return [...chunks[0].trim().split(/\s+/), ...lits];
    }
    for (const m of s.matchAll(re)) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[0]);
    return out;
  }

  private answer(socket: Socket, command: Buffer, authed: boolean): boolean {
    const [tag, verb, ...rest] = this.args(command);
    const name = (verb ?? '').toUpperCase();
    const ok = (text = 'done') => socket.write(`${tag} OK ${text}\r\n`);
    if (name !== 'LOGIN') this.commands.push(command.toString('utf8').slice(tag.length + 1));
    if (name === 'LOGIN') {
      this.logins.push(rest[0]);
      if (rest[0] === this.user && rest[1] === this.password) {
        ok('logged in');
        return true;
      }
      socket.write(`${tag} NO [AUTHENTICATIONFAILED] invalid credentials\r\n`);
      return false;
    }
    if (name === 'LOGOUT') {
      socket.write(`* BYE\r\n${tag} OK bye\r\n`);
      socket.end();
      return authed;
    }
    if (!authed) {
      socket.write(`${tag} NO log in first\r\n`);
      return authed;
    }
    if (name === 'EXAMINE') {
      if (rest[0] !== this.folder) {
        socket.write(`${tag} NO no such folder\r\n`);
        return authed;
      }
      socket.write(`* ${this.messages.length} EXISTS\r\n* OK [UIDVALIDITY ${this.uidValidity}] ok\r\n`);
      ok('[READ-ONLY] examined');
      return authed;
    }
    if (name === 'UID' && rest[0]?.toUpperCase() === 'SEARCH') {
      socket.write(`* SEARCH ${this.search(rest.slice(1)).join(' ')}\r\n`);
      ok();
      return authed;
    }
    if (name === 'UID' && rest[0]?.toUpperCase() === 'FETCH') {
      const uids = rest[1].split(',').map(Number);
      const what = rest.slice(2).join(' ').toUpperCase();
      for (const uid of uids) {
        const i = this.messages.findIndex((m) => m.uid === uid);
        if (i < 0) continue;
        const m = this.messages[i];
        if (what.includes('HEADER.FIELDS')) {
          const end = m.raw.indexOf('\r\n\r\n');
          const head = Buffer.concat([
            m.raw.subarray(0, end < 0 ? m.raw.length : end),
            Buffer.from('\r\n\r\n'),
          ]);
          socket.write(
            `* ${i + 1} FETCH (UID ${uid} RFC822.SIZE ${m.raw.length} BODY[HEADER.FIELDS (FROM SUBJECT DATE MESSAGE-ID)] {${head.length}}\r\n`,
          );
          socket.write(head);
          socket.write(')\r\n');
        } else {
          socket.write(`* ${i + 1} FETCH (UID ${uid} BODY[] {${m.raw.length}}\r\n`);
          socket.write(m.raw);
          socket.write(')\r\n');
        }
      }
      ok();
      return authed;
    }
    socket.write(`${tag} BAD not supported here\r\n`);
    return authed;
  }

  private search(criteria: string[]): number[] {
    const [key, value] = criteria;
    if (key?.toUpperCase() === 'UID') {
      const from = Number(value.split(':')[0]);
      const found = this.messages.filter((m) => m.uid >= from).map((m) => m.uid);
      // `n:*` always matches the last message, even below n (RFC 3501).
      return found.length || !this.messages.length ? found : [this.messages.at(-1)!.uid];
    }
    if (key?.toUpperCase() === 'SINCE') {
      const [d, mon, y] = value.split('-');
      const since = Date.UTC(Number(y), MONTHS.indexOf(mon.toLowerCase()), Number(d));
      return this.messages.filter((m) => m.date.getTime() >= since).map((m) => m.uid);
    }
    return [];
  }
}
