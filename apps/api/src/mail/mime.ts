export interface Attachment {
  name: string;
  type: string;
  data: Buffer;
}

export interface ParsedMail {
  from: string;
  subject: string;
  date: string | null;
  messageId: string;
  attachments: Attachment[];
}

type Headers = Map<string, string>;

function decodeCharset(bytes: Buffer, charset: string): string {
  try {
    return new TextDecoder(charset.trim().toLowerCase() || 'utf-8').decode(bytes);
  } catch {
    return bytes.toString('latin1');
  }
}

function qp(text: string, header: boolean): Buffer {
  const s = (header ? text.replace(/_/g, ' ') : text).replace(/=\r?\n/g, '');
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const hex = s[i] === '=' ? /^[0-9A-Fa-f]{2}$/.exec(s.slice(i + 1, i + 3)) : null;
    if (hex) {
      out.push(parseInt(hex[0], 16));
      i += 2;
    } else out.push(s.charCodeAt(i) & 255);
  }
  return Buffer.from(out);
}

/** `=?utf-8?B?...?=` and `=?iso-8859-2?Q?...?=` words of a header (RFC 2047). */
export function decodeWords(value: string): string {
  return value
    .replace(/(=\?[^?]+\?[BbQq]\?[^?]*\?=)\s+(?==\?)/g, '$1')
    .replace(
      /=\?([^?*]+)(?:\*[^?]*)?\?([BbQq])\?([^?]*)\?=/g,
      (_, charset: string, enc: string, text: string) =>
        decodeCharset(enc.toUpperCase() === 'B' ? Buffer.from(text, 'base64') : qp(text, true), charset),
    );
}

function readHeaders(raw: string): Headers {
  const headers: Headers = new Map();
  for (const line of raw.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const name = line.slice(0, i).trim().toLowerCase();
    if (!headers.has(name)) headers.set(name, line.slice(i + 1).trim());
  }
  return headers;
}

/** Splits on `;` outside quotes; an unclosed quote runs to the end. */
function splitParams(header: string): string[] {
  const out: string[] = [];
  let part = '';
  let quoted = false;
  for (let i = 0; i < header.length; i++) {
    const c = header[i];
    if (quoted && c === '\\' && i + 1 < header.length) {
      part += c + header[++i];
      continue;
    }
    if (c === '"') quoted = !quoted;
    if (c === ';' && !quoted) {
      if (part) out.push(part);
      part = '';
    } else part += c;
  }
  if (part) out.push(part);
  return out;
}

/** `text/csv; name="a.csv"` -> value and parameters; RFC 2231 `name*=utf-8''…` and `name*0=…` too. */
export function parseParams(header: string): { value: string; params: Map<string, string> } {
  const [value = '', ...rest] = splitParams(header);
  const parts = new Map<string, { text: string; encoded: boolean }[]>();
  const params = new Map<string, string>();
  for (const p of rest) {
    const m = /^\s*([^=\s*]+)(\*\d+)?(\*)?\s*=\s*(.*)$/s.exec(p);
    if (!m) continue;
    const key = m[1].toLowerCase();
    let v = m[4].trim();
    if (v.startsWith('"')) v = v.slice(1, -1).replace(/\\(.)/g, '$1');
    if (m[2] !== undefined || m[3]) {
      const list = parts.get(key) ?? [];
      list[m[2] ? Number(m[2].slice(1)) : 0] = { text: v, encoded: Boolean(m[3]) };
      parts.set(key, list);
    } else params.set(key, decodeWords(v));
  }
  for (const [key, list] of parts) {
    const first = list.find(Boolean);
    const charset = first?.encoded ? /^([^']*)'[^']*'/.exec(first.text)?.[1] || 'utf-8' : 'utf-8';
    const bytes = list.filter(Boolean).map((p, i) => {
      const text = i === 0 && p.encoded ? p.text.replace(/^[^']*'[^']*'/, '') : p.text;
      return p.encoded
        ? Buffer.from(
            text.replace(/%([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))),
            'latin1',
          )
        : Buffer.from(text, 'latin1');
    });
    params.set(key, decodeCharset(Buffer.concat(bytes), charset));
  }
  return { value: value.trim().toLowerCase(), params };
}

function split(raw: Buffer): { headers: Headers; body: Buffer } {
  const text = raw.toString('latin1');
  const m = /\r?\n\r?\n/.exec(text);
  if (!m) return { headers: readHeaders(text), body: Buffer.alloc(0) };
  return { headers: readHeaders(text.slice(0, m.index)), body: raw.subarray(m.index + m[0].length) };
}

function decodeBody(body: Buffer, encoding: string): Buffer {
  const e = encoding.trim().toLowerCase();
  if (e === 'base64') return Buffer.from(body.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  if (e === 'quoted-printable') return qp(body.toString('latin1'), false);
  return body;
}

const MAX_DEPTH = 8;

function walk(raw: Buffer, out: Attachment[], depth: number) {
  if (depth > MAX_DEPTH) return;
  const { headers, body } = split(raw);
  const type = parseParams(headers.get('content-type') ?? 'text/plain');
  if (type.value.startsWith('multipart/')) {
    const boundary = type.params.get('boundary');
    if (!boundary) return;
    const text = body.toString('latin1');
    const marker = `--${boundary}`;
    const chunks = text.split(
      new RegExp(`(?:^|\\r?\\n)${marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?[ \\t]*(?:\\r?\\n|$)`),
    );
    for (const chunk of chunks.slice(1)) {
      if (chunk.trim()) walk(Buffer.from(chunk, 'latin1'), out, depth + 1);
    }
    return;
  }
  const data = decodeBody(body, headers.get('content-transfer-encoding') ?? '');
  if (type.value === 'message/rfc822') {
    walk(data, out, depth + 1);
    return;
  }
  const disposition = parseParams(headers.get('content-disposition') ?? '');
  const name = disposition.params.get('filename') ?? type.params.get('name');
  if (!name) return;
  out.push({ name: name.replace(/[/\\]/g, '_').slice(0, 200), type: type.value, data });
}

/** The parts of one message that matter here: who sent it, what about, and its files. */
export function parseMail(raw: Buffer): ParsedMail {
  const { headers } = split(raw);
  const attachments: Attachment[] = [];
  walk(raw, attachments, 0);
  const date = headers.get('date');
  const parsedDate = date ? new Date(date) : null;
  return {
    from: senderOf(headers.get('from') ?? ''),
    subject: decodeWords(headers.get('subject') ?? '').slice(0, 300),
    date: parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : null,
    messageId: (headers.get('message-id') ?? '').trim().slice(0, 300),
    attachments,
  };
}

/** Just the headers fetched before the body: sender, subject, date and id. */
export function parseHead(raw: Buffer): Omit<ParsedMail, 'attachments'> {
  const { attachments: _, ...rest } = parseMail(Buffer.concat([raw, Buffer.from('\r\n\r\n')]));
  return rest;
}

/** The text inside the first `<…>` that is not empty. */
function angled(s: string): string | undefined {
  let close = -1;
  for (let open = s.indexOf('<'); open >= 0; open = s.indexOf('<', open + 1)) {
    if (close <= open) close = s.indexOf('>', open + 1);
    if (close < 0) return undefined;
    if (close > open + 1) return s.slice(open + 1, close);
  }
  return undefined;
}

/** The address in `From`: `"XTB" <confirm@xtb.example>` -> `confirm@xtb.example`. */
export function senderOf(from: string): string {
  const decoded = decodeWords(from);
  const bare =
    angled(decoded) ?? decoded.split(/[\s"<>,;]+/).find((t) => t.slice(1, -1).includes('@')) ?? '';
  return bare.trim().toLowerCase();
}
