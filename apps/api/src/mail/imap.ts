import { connect as netConnect, type Socket } from 'node:net';
import { connect as tlsConnect } from 'node:tls';

export interface MailboxLogin {
  host: string;
  /** Resolved address to connect to; `host` stays the name checked by TLS. */
  address: string;
  port: number;
  tls: boolean;
  username: string;
  password: string;
}

export interface MessageHead {
  uid: number;
  size: number;
  header: Buffer;
}

/** A mailbox folder opened read-only. */
export interface MailFolder {
  uidValidity: number;
  exists: number;
  /** UIDs above `after`, or of messages since `since` (YYYY-MM-DD) when `after` is 0. */
  search(after: number, since: string): Promise<number[]>;
  heads(uids: number[]): Promise<MessageHead[]>;
  body(uid: number): Promise<Buffer | null>;
  close(): Promise<void>;
}

/** Where mail comes from. The real one speaks IMAP; tests run it against a fake server. */
export abstract class MailSource {
  abstract open(login: MailboxLogin, folder: string): Promise<MailFolder>;
}

export class MailError extends Error {}

interface Response {
  text: string;
  literals: Buffer[];
}

const CONNECT_MS = 10_000;
const COMMAND_MS = 60_000;
const MAX_RESPONSE = 40 * 1024 * 1024;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Folder name in IMAP's modified UTF-7 (RFC 3501, 5.1.3), e.g. `Wyciągi` -> `Wyci&AQU-gi`. */
export function encodeFolder(name: string): string {
  return name.replace(/&|[^\x20-\x7e]+/g, (s) => {
    if (s === '&') return '&-';
    const utf16 = Buffer.from(s, 'utf16le').swap16();
    return `&${utf16.toString('base64').replace(/=+$/, '').replace(/\//g, ',')}-`;
  });
}

function quote(s: string): string | null {
  return /^[\x20-\x7e]*$/.test(s) ? `"${s.replace(/[\\"]/g, '\\$&')}"` : null;
}

/** Reads one response at a time; a line ending in `{n}` is followed by n bytes of a literal. */
class Reader {
  private buf: Buffer = Buffer.alloc(0);
  private waiting: ((r: Response | Error) => void) | null = null;
  private queue: Response[] = [];
  private failure: Error | null = null;

  push(chunk: Buffer) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    if (this.buf.length > MAX_RESPONSE)
      return this.fail(new MailError('Serwer poczty przysłał za dużo danych.'));
    for (let r = this.take(); r; r = this.take()) this.queue.push(r);
    this.deliver();
  }

  fail(e: Error) {
    this.failure ??= e;
    this.deliver();
  }

  next(): Promise<Response> {
    return new Promise((resolve, reject) => {
      this.waiting = (r) => (r instanceof Error ? reject(r) : resolve(r));
      this.deliver();
    });
  }

  private deliver() {
    if (!this.waiting) return;
    const w = this.waiting;
    const r = this.queue.shift() ?? this.failure;
    if (!r) return;
    this.waiting = null;
    w(r);
  }

  private take(): Response | null {
    let pos = 0;
    let text = '';
    const literals: Buffer[] = [];
    for (;;) {
      const end = this.buf.indexOf('\r\n', pos);
      if (end < 0) return null;
      const line = this.buf.toString('latin1', pos, end);
      const lit = /\{(\d+)\+?\}$/.exec(line);
      if (!lit) {
        text += line;
        this.buf = this.buf.subarray(end + 2);
        return { text, literals };
      }
      const size = Number(lit[1]);
      if (this.buf.length < end + 2 + size) return null;
      text += `${line.slice(0, lit.index)}\0${literals.length}\0`;
      literals.push(Buffer.from(this.buf.subarray(end + 2, end + 2 + size)));
      pos = end + 2 + size;
    }
  }
}

class ImapFolder implements MailFolder {
  private tag = 0;
  uidValidity = 0;
  exists = 0;

  constructor(
    private readonly socket: Socket,
    private readonly reader: Reader,
  ) {}

  /** Sends a command and gathers the untagged answers until the tagged one; literals wait for `+`. */
  async run(parts: (string | Buffer)[]): Promise<Response[]> {
    const tag = `A${++this.tag}`;
    const untagged: Response[] = [];
    const timer = setTimeout(
      () => this.reader.fail(new MailError('Serwer poczty nie odpowiada.')),
      COMMAND_MS,
    );
    try {
      this.socket.write(`${tag} `);
      for (const part of parts) {
        if (typeof part === 'string') {
          this.socket.write(part);
          continue;
        }
        this.socket.write(`{${part.length}}\r\n`);
        for (;;) {
          const r = await this.reader.next();
          if (r.text.startsWith('+')) break;
          if (r.text.startsWith(`${tag} `)) throw new MailError(this.refusal(r.text));
          untagged.push(r);
        }
        this.socket.write(part);
      }
      this.socket.write('\r\n');
      for (;;) {
        const r = await this.reader.next();
        if (r.text.startsWith(`${tag} `)) {
          if (!/^\S+ OK/i.test(r.text)) throw new MailError(this.refusal(r.text));
          return untagged;
        }
        if (r.text.startsWith('*')) untagged.push(r);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  private refusal(text: string): string {
    const said = text.replace(/^\S+ (NO|BAD) /i, '').slice(0, 200);
    return `Serwer poczty odmówił: ${said}`;
  }

  async examine(folder: string) {
    const name = encodeFolder(folder);
    const untagged = await this.run([`EXAMINE ${quote(name) ?? `"${name}"`}`]);
    for (const r of untagged) {
      const v = /\[UIDVALIDITY (\d+)\]/i.exec(r.text);
      if (v) this.uidValidity = Number(v[1]);
      const e = /^\* (\d+) EXISTS/i.exec(r.text);
      if (e) this.exists = Number(e[1]);
    }
  }

  async search(after: number, since: string): Promise<number[]> {
    const [y, m, d] = since.split('-').map(Number);
    const query = after > 0 ? `UID ${after + 1}:*` : `SINCE ${d}-${MONTHS[m - 1]}-${y}`;
    const untagged = await this.run([`UID SEARCH ${query}`]);
    const uids = untagged
      .filter((r) => /^\* SEARCH/i.test(r.text))
      .flatMap((r) =>
        r.text
          .replace(/^\* SEARCH/i, '')
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .map(Number),
      );
    return [...new Set(uids)].filter((u) => u > after).sort((a, b) => a - b);
  }

  async heads(uids: number[]): Promise<MessageHead[]> {
    if (!uids.length) return [];
    const untagged = await this.run([
      `UID FETCH ${uids.join(',')} (UID RFC822.SIZE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE MESSAGE-ID)])`,
    ]);
    return untagged.flatMap((r) => {
      const uid = /\bUID (\d+)/i.exec(r.text);
      if (!/^\* \d+ FETCH/i.test(r.text) || !uid) return [];
      const size = /RFC822\.SIZE (\d+)/i.exec(r.text);
      return [
        { uid: Number(uid[1]), size: size ? Number(size[1]) : 0, header: r.literals[0] ?? Buffer.alloc(0) },
      ];
    });
  }

  async body(uid: number): Promise<Buffer | null> {
    const untagged = await this.run([`UID FETCH ${uid} (UID BODY.PEEK[])`]);
    const r = untagged.find(
      (x) => /^\* \d+ FETCH/i.test(x.text) && new RegExp(`\\bUID ${uid}\\b`).test(x.text),
    );
    return r?.literals[0] ?? null;
  }

  async close() {
    try {
      await this.run(['LOGOUT']);
    } catch {
      // The server may hang up first; the socket is closed anyway.
    } finally {
      this.socket.destroy();
    }
  }
}

/** A small IMAP4rev1 client: LOGIN, EXAMINE (read-only), UID SEARCH and UID FETCH. Nothing is changed. */
export class ImapSource extends MailSource {
  async open(login: MailboxLogin, folder: string): Promise<MailFolder> {
    const reader = new Reader();
    const socket = await new Promise<Socket>((resolve, reject) => {
      const timer = setTimeout(() => {
        s.destroy();
        reject(new MailError('Nie mogę połączyć się z serwerem poczty. Sprawdź adres i port.'));
      }, CONNECT_MS);
      const done = () => {
        clearTimeout(timer);
        resolve(s);
      };
      const s: Socket = login.tls
        ? tlsConnect({ host: login.address, port: login.port, servername: login.host }, done)
        : netConnect({ host: login.address, port: login.port }, done);
      s.once('error', (e: NodeJS.ErrnoException) => {
        clearTimeout(timer);
        reject(
          new MailError(
            /CERT|SSL|TLS/i.test(e.code ?? e.message)
              ? 'Serwer poczty ma nieprawidłowy certyfikat albo nie obsługuje szyfrowania na tym porcie.'
              : 'Nie mogę połączyć się z serwerem poczty. Sprawdź adres i port.',
          ),
        );
      });
    });
    socket.on('data', (c: Buffer) => reader.push(c));
    socket.on('error', () => reader.fail(new MailError('Połączenie z serwerem poczty zostało przerwane.')));
    socket.on('close', () => reader.fail(new MailError('Serwer poczty zakończył połączenie.')));
    const f = new ImapFolder(socket, reader);
    try {
      const greeting = await reader.next();
      if (!/^\* (OK|PREAUTH)/i.test(greeting.text)) throw new MailError('To nie jest serwer IMAP.');
      const user = quote(login.username) ?? Buffer.from(login.username, 'utf8');
      const pass = quote(login.password) ?? Buffer.from(login.password, 'utf8');
      try {
        await f.run(
          typeof user === 'string' && typeof pass === 'string'
            ? [`LOGIN ${user} ${pass}`]
            : ['LOGIN ', user, ' ', pass],
        );
      } catch (e) {
        if (e instanceof MailError && e.message.startsWith('Serwer poczty odmówił')) {
          throw new MailError('Serwer poczty nie przyjął loginu albo hasła.');
        }
        throw e;
      }
      await f.examine(folder);
      return f;
    } catch (e) {
      socket.destroy();
      throw e;
    }
  }
}
