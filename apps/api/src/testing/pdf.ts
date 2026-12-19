import { createHash, randomBytes } from 'node:crypto';
import { constants, deflateRawSync } from 'node:zlib';

const MB = 1024 * 1024;

const PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');

function rc4(key: Buffer, data: Buffer): Buffer {
  const s = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
  }
  const out = Buffer.alloc(data.length);
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
    out[n] = data[n] ^ s[(s[i] + s[j]) & 255];
  }
  return out;
}

const md5 = (...parts: Buffer[]) => createHash('md5').update(Buffer.concat(parts)).digest();
const padded = (pw: string) => Buffer.concat([Buffer.from(pw, 'latin1'), PAD]).subarray(0, 32);

/** Standard security handler, revision 3, 128-bit RC4: what PDF readers ask a password for. */
function security(password: string, id: Buffer) {
  let ownerKey = md5(padded(password));
  for (let i = 0; i < 50; i++) ownerKey = md5(ownerKey);
  let o = rc4(ownerKey, padded(password));
  for (let i = 1; i <= 19; i++) o = rc4(Buffer.from(ownerKey.map((b) => b ^ i)), o);
  const p = Buffer.alloc(4);
  p.writeInt32LE(-4);
  let key = md5(padded(password), o, p, id);
  for (let i = 0; i < 50; i++) key = md5(key);
  let u = rc4(key, md5(PAD, id));
  for (let i = 1; i <= 19; i++) u = rc4(Buffer.from(key.map((b) => b ^ i)), u);
  u = Buffer.concat([u, Buffer.alloc(16)]);
  const objectKey = (n: number) =>
    md5(key, Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, 0, 0])).subarray(0, 16);
  return { o, u, objectKey };
}

const ascii = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L');

/**
 * One-page PDF with lines of text in Helvetica, optionally behind a password. Invented documents for tests;
 * Polish letters lose their accents because the built-in font has none.
 */
export function writePdf(lines: string[], password?: string): Uint8Array {
  const id = randomBytes(16);
  const sec = password === undefined ? null : security(password, id);
  const content = Buffer.from(
    `BT /F1 11 Tf 14 TL 50 790 Td ${lines
      .map((l) => `(${ascii(l).replace(/[\\()]/g, '\\$&')}) Tj T*`)
      .join(' ')} ET`,
    'latin1',
  );
  const stream = sec ? rc4(sec.objectKey(4), content) : content;
  const objects: PdfObject[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    { dict: '', data: stream },
    FONT,
  ];
  if (sec) {
    objects.push(
      `<< /Filter /Standard /V 2 /R 3 /Length 128 /P -4 /O <${sec.o.toString('hex')}> /U <${sec.u.toString('hex')}> >>`,
    );
  }
  return assemble(objects, id, sec ? ` /Encrypt ${objects.length} 0 R` : '');
}

type PdfObject = string | { dict: string; data: Buffer };

const FONT = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';

function assemble(objects: PdfObject[], id = randomBytes(16), trailer = ''): Uint8Array {
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  const offsets: number[] = [];
  let size = parts[0].length;
  objects.forEach((body, i) => {
    offsets.push(size);
    const chunk =
      typeof body === 'string'
        ? Buffer.from(`${i + 1} 0 obj\n${body}\nendobj\n`, 'latin1')
        : Buffer.concat([
            Buffer.from(`${i + 1} 0 obj\n<< /Length ${body.data.length} ${body.dict} >>\nstream\n`, 'latin1'),
            body.data,
            Buffer.from('\nendstream\nendobj\n', 'latin1'),
          ]);
    parts.push(chunk);
    size += chunk.length;
  });
  const xref = [
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`),
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /ID [<${id.toString('hex')}> <${id.toString('hex')}>]`,
    trailer,
    ` >>\nstartxref\n${size}\n%%EOF\n`,
  ].join('');
  parts.push(Buffer.from(xref, 'latin1'));
  return new Uint8Array(Buffer.concat(parts));
}

const PAGE = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources RES >>';

/** Small PDF whose page content inflates to `size` bytes of zeros. */
export function bombPdf(size: number): Uint8Array {
  const block = deflateRawSync(Buffer.alloc(MB), { level: 9, finishFlush: constants.Z_SYNC_FLUSH });
  const adler = Buffer.alloc(4);
  adler.writeUInt32BE((((size % 65521) << 16) | 1) >>> 0);
  const data = Buffer.concat([
    Buffer.from([0x78, 0xda]),
    ...Array<Buffer>(Math.ceil(size / MB)).fill(block),
    Buffer.from([0x03, 0x00]),
    adler,
  ]);
  return assemble([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    PAGE.replace('RES', '<< >>'),
    { dict: '/Filter /FlateDecode', data },
  ]);
}

/** Small PDF whose text takes `fanout ** depth` steps to read: each form draws the next one `fanout` times. */
export function slowPdf(depth: number, fanout = 10): Uint8Array {
  const draws = Buffer.from('/X Do '.repeat(fanout), 'latin1');
  const form = (next: number) =>
    `/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << /XObject << /X ${next} 0 R >> >>`;
  const objects: PdfObject[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    PAGE.replace('RES', '<< /XObject << /X 5 0 R >> >>'),
    { dict: '', data: draws },
  ];
  for (let level = 0; level < depth; level++) objects.push({ dict: form(objects.length + 2), data: draws });
  objects.push({
    dict: form(1).replace(/\/Resources.*/, `/Resources << /Font << /F1 ${objects.length + 2} 0 R >> >>`),
    data: Buffer.from('BT /F1 1 Tf (x) Tj ET', 'latin1'),
  });
  objects.push(FONT);
  return assemble(objects);
}

/** Lines of the documented XTB trade confirmation (docs/mail-import.md), with invented values. */
export function xtbConfirmation(o: {
  order: string;
  symbol: string;
  side?: 'Kupno' | 'Sprzedaż';
  time: string;
  quantity: string;
  price: string;
  fee?: string;
  value: string;
  currency?: string;
  account?: string;
}): string[] {
  return [
    'XTB S.A.',
    'Potwierdzenie zawarcia transakcji',
    `Numer rachunku: ${o.account ?? '1000001'}`,
    `Numer zlecenia: ${o.order}`,
    `Instrument: ${o.symbol}`,
    `Strona: ${o.side ?? 'Kupno'}`,
    `Data wykonania: ${o.time}`,
    `Wolumen: ${o.quantity}`,
    `Kurs: ${o.price}`,
    `Prowizja: ${o.fee ?? '0,00'}`,
    `Wartość: ${o.value}`,
    `Waluta: ${o.currency ?? 'PLN'}`,
  ];
}
