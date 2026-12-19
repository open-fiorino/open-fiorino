import { extractText, getDocumentProxy } from 'unpdf';
import type { ParsedOp, XtbFile } from '../imports/xtb/xtb-parser.js';

export type PdfText =
  { kind: 'text'; text: string } | { kind: 'locked'; tried: number } | { kind: 'unreadable' };

const NEED_PASSWORD = 1;
const MAX_PAGES = 20;

/** Text of a PDF, opened with the first password that fits; `locked` when none does. */
export async function readPdf(data: Uint8Array, passwords: string[]): Promise<PdfText> {
  for (const password of [undefined, ...passwords]) {
    try {
      const doc = await getDocumentProxy(new Uint8Array(data), password === undefined ? {} : { password });
      try {
        if (doc.numPages > MAX_PAGES) return { kind: 'unreadable' };
        const { text } = await extractText(doc, { mergePages: true });
        return { kind: 'text', text };
      } finally {
        await doc.loadingTask.destroy();
      }
    } catch (e) {
      if ((e as { name?: string }).name !== 'PasswordException') return { kind: 'unreadable' };
      if (password === undefined && (e as { code?: number }).code !== NEED_PASSWORD) {
        return { kind: 'unreadable' };
      }
    }
  }
  return { kind: 'locked', tried: passwords.length };
}

/** Lower case, without Polish letters and accents, single spaces: what labels are matched on. */
export function plain(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .toLowerCase()
    .replace(/[ \t ]+/g, ' ');
}

const LABELS = {
  account: ['numer rachunku'],
  order: ['numer zlecenia'],
  symbol: ['instrument'],
  side: ['strona', 'typ'],
  time: ['data wykonania'],
  quantity: ['wolumen', 'liczba'],
  price: ['kurs', 'cena'],
  fee: ['prowizja'],
  value: ['wartosc'],
  currency: ['waluta'],
} as const;

function number(s: string | undefined): number | null {
  if (!s) return null;
  const n = Number(s.replace(/[\s ]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/**
 * The one documented layout of an XTB trade confirmation (docs/mail-import.md), trial only: invented from
 * the public description, not from real files. Null when the text is not this layout.
 */
export function parseXtbConfirmation(text: string): XtbFile | null {
  const lines = plain(text).split(/\r?\n/);
  if (!/\bxtb\b/.test(plain(text)) || !lines.some((l) => l.includes('potwierdzenie zawarcia transakcji'))) {
    return null;
  }
  const raw = text.split(/\r?\n/);
  const field = (k: keyof typeof LABELS) => {
    for (const [i, l] of lines.entries()) {
      const m = /^\s*([^:]+):\s*(.*)$/.exec(l);
      if (m && (LABELS[k] as readonly string[]).includes(m[1].trim())) {
        return raw[i].slice(raw[i].indexOf(':') + 1).trim();
      }
    }
    return undefined;
  };
  const side = plain(field('side') ?? '');
  const type =
    side.startsWith('kupno') || side === 'buy'
      ? 'buy'
      : side.startsWith('sprzedaz') || side === 'sell'
        ? 'sell'
        : null;
  const when = /^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(field('time') ?? '');
  const quantity = number(field('quantity'));
  const price = number(field('price'));
  const value = number(field('value'));
  const fee = number(field('fee')) ?? 0;
  const symbol = field('symbol')?.split(/\s+/)[0];
  const order = field('order');
  const currency = (field('currency') ?? '').toUpperCase();
  if (
    !type ||
    !when ||
    !quantity ||
    !price ||
    value === null ||
    !symbol ||
    !order ||
    !/^[A-Z]{3}$/.test(currency)
  ) {
    return null;
  }
  const [, d, mo, y, h, mi, s] = when;
  const amount = type === 'buy' ? -(value + fee) : value - fee;
  const op: ParsedOp = {
    externalId: `pdf-${order}`,
    type,
    rawType: type === 'buy' ? 'PDF: kupno' : 'PDF: sprzedaż',
    time: `${y}-${mo}-${d}T${h}:${mi}:${s ?? '00'}`,
    symbol,
    name: null,
    quantity,
    price,
    amount: Math.round(amount * 100) / 100,
    comment: `Potwierdzenie z maila, zlecenie ${order}`,
  };
  const account = field('account')?.replace(/\s/g, '') || null;
  return { account, currency, currencyGuessed: false, wrapper: null, ops: [op], warnings: [] };
}
