import { round2 } from '../../../common/money.js';
import type { BrokerFile, ParsedOp } from '../adapter.js';
import { parseTime } from '../common.js';
import { tr } from '../../../i18n/texts.js';

/** Lower case, without Polish letters and accents, single spaces: what labels are matched on. */
function plain(s: string): string {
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
export function parseXtbConfirmation(text: string): BrokerFile | null {
  const lines = plain(text).split(/\r?\n/);
  if (!/\bxtb\b/.test(plain(text)) || !lines.some((l) => l.includes('potwierdzenie zawarcia transakcji'))) {
    return null;
  }
  const raw = text.split(/\r?\n/);
  const field = (k: keyof typeof LABELS) => {
    for (const [i, l] of lines.entries()) {
      const colon = l.indexOf(':');
      if (colon > 0 && (LABELS[k] as readonly string[]).includes(l.slice(0, colon).trim())) {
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
  const at = (field('time') ?? '').replace(/\s+/g, ' ');
  const time = /^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}(?::\d{2})?$/.test(at) ? parseTime(at) : null;
  const quantity = number(field('quantity'));
  const price = number(field('price'));
  const value = number(field('value'));
  const fee = number(field('fee')) ?? 0;
  const symbol = field('symbol')?.split(/\s+/)[0];
  const order = field('order');
  const currency = (field('currency') ?? '').toUpperCase();
  if (
    !type ||
    !time ||
    !quantity ||
    !price ||
    value === null ||
    !symbol ||
    !order ||
    !/^[A-Z]{3}$/.test(currency)
  ) {
    return null;
  }
  const amount = type === 'buy' ? -(value + fee) : value - fee;
  const op: ParsedOp = {
    externalId: `pdf-${order}`,
    type,
    rawType: type === 'buy' ? 'PDF: kupno' : tr('imports.pdfSale'),
    time,
    symbol,
    name: null,
    quantity,
    price,
    amount: round2(amount),
    comment: tr('imports.pdfComment', { order }),
  };
  const account = field('account')?.replace(/\s/g, '') || null;
  return { account, currency, currencyGuessed: false, wrapper: null, ops: [op], warnings: [] };
}
