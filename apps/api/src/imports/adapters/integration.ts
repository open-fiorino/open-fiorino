import {
  type Change,
  type FileKind,
  type Integration,
  type Operation,
  type Parsed,
  type ReadFile,
} from '@openfiorino/integrations';
import { round2 } from '../../common/money.js';
import { language, tr } from '../../i18n/texts.js';
import type { BrokerId } from '../../investments/brokers.js';
import { catalystName } from '../../prices/catalyst.js';
import { readCsv } from '../sheets.js';
import {
  type BrokerAdapter,
  type BrokerFile,
  BrokerFormatError,
  type OpType,
  type ParsedOp,
  type RawFile,
} from './adapter.js';
import { symbolOf } from './common.js';

/** What the parser gets: cells, with a text file decoded as UTF-8 or Windows-1250. Throws on an unreadable one. */
export function readFile(file: RawFile): ReadFile {
  const sheets = file.sheets();
  const names = Object.keys(sheets);
  return {
    name: file.name,
    sheets: names.length === 1 && names[0] === 'csv' ? { csv: readCsv(file.text()) } : sheets,
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2})?$/;
const isDate = (s: string) => {
  const at = new Date(s.length === 10 ? s : `${s}Z`);
  return DATE.test(s) && !Number.isNaN(at.getTime()) && at.toISOString().startsWith(s);
};
const units = (c: Change) => 'asset' in c;

/** A parser is code from the community, so nothing it says is saved before this check. */
export function checkParsed(p: Parsed): string[] {
  const wrong: string[] = [];
  const refs = new Set<string>();
  const say = (o: Operation, what: string) => wrong.push(`${o.source}: ${what}`);
  for (const o of p.operations) {
    if (!isDate(o.date)) say(o, `date ${o.date}`);
    if (!o.ref || refs.has(`${o.type}|${o.ref}`)) say(o, `ref ${o.ref} is empty or repeated`);
    refs.add(`${o.type}|${o.ref}`);
    for (const x of [...o.changes.map((c) => c.amount), o.price ?? 0, o.fee ?? 0, o.tax ?? 0]) {
      if (!Number.isFinite(x)) say(o, 'a number is not finite');
    }
    if ((o.price ?? 0) < 0 || (o.fee ?? 0) < 0 || (o.tax ?? 0) < 0)
      say(o, 'price, fee and tax are not signed');
    if (!o.changes.some((c) => 'currency' in c)) say(o, 'no change of money');
    for (const key of [...o.changes.flatMap((c) => ('asset' in c ? [c.asset] : [])), o.about]) {
      if (key !== undefined && !Object.hasOwn(p.assets, key)) say(o, `asset ${key} is not described`);
    }
    const moved = o.changes.filter(units);
    if ((o.type === 'buy' || o.type === 'sell') && moved.length !== 1) say(o, 'a trade moves one asset');
    if (o.type === 'buy' && moved.some((c) => c.amount <= 0)) say(o, 'a purchase takes units away');
    if (o.type === 'sell' && moved.some((c) => c.amount >= 0)) say(o, 'a sale adds units');
  }
  return wrong;
}

/** Listed bonds are quoted in percent; the price of one bond follows from what was paid. */
function bondPrice(price: number, quantity: number, paid: number): number {
  const times = 10 ** Math.max(0, Math.round(Math.log10(Math.abs(paid) / (quantity * price))));
  return Number.isFinite(times) ? round2(price * times) : price;
}

/** Kinds of a bank account say nothing on a brokerage one; an exchange is two flows of money. */
const TYPES: Partial<Record<Operation['type'], OpType>> = {
  redemption: 'sell',
  exchange: 'other',
  income: 'other',
  expense: 'other',
  payout: 'other',
  installment: 'other',
};

function toOps(p: Parsed): ParsedOp[] {
  return p.operations.flatMap((o) => {
    const money = o.changes.flatMap((c) => ('currency' in c ? [c] : []));
    const moved = o.changes.find(units);
    const asset = p.assets[(moved && 'asset' in moved ? moved.asset : o.about) ?? ''];
    const symbol = !asset
      ? null
      : (asset.symbol ?? (asset.name ? symbolOf(asset.name, asset.isin, o.priceCurrency) : null));
    const fee = o.fee ?? 0;
    const tax = o.tax ?? 0;
    const dayOnly = o.date.length === 10;
    const base = {
      externalId: o.ref,
      rawType: o.label,
      time: dayOnly ? `${o.date}T00:00:00` : o.date,
      symbol,
      name: asset?.name ?? null,
      isin: asset?.isin ?? null,
      quantity: null,
      price: null,
      comment: o.description ?? '',
      ...(dayOnly ? { dayOnly } : {}),
    };
    const count = moved ? Math.abs(moved.amount) : null;
    const flow = (amount: number, i = 0): ParsedOp => ({
      ...base,
      externalId: i ? `${o.ref}|${i}` : o.ref,
      type: TYPES[o.type] ?? (o.type as OpType),
      quantity: count,
      price:
        count && o.price && symbol && catalystName(symbol)
          ? bondPrice(o.price, count, amount)
          : (o.price ?? null),
      ...(o.priceCurrency ? { priceCurrency: o.priceCurrency } : {}),
      amount: round2(amount),
      ...(o.type === 'redemption' ? { redemption: true } : {}),
    });
    const part = (type: OpType, amount: number, rawType: string): ParsedOp[] =>
      amount ? [{ ...base, externalId: `${o.ref}|${type}`, type, rawType, amount: -round2(amount) }] : [];
    return [
      ...money.map((c, i) => flow(c.amount + (i ? 0 : fee + tax), i)),
      ...part('fee', fee, tr('imports.commission')),
      ...part('tax', tax, tr('imports.withheldTax')),
    ];
  });
}

/** Assets whose units counted from the operations differ from the ones the file says are held. */
function different(p: Parsed): string[] {
  const left = new Map<string, number>();
  const add = (c: Change, sign: number) => {
    if ('asset' in c) left.set(c.asset, (left.get(c.asset) ?? 0) + sign * c.amount);
  };
  if (!p.balances.some(units)) return [];
  for (const b of p.balances) add(b, -1);
  for (const o of p.operations) for (const c of o.changes) add(c, 1);
  return [...left]
    .filter(([, n]) => Math.abs(n) > 1e-4)
    .map(([k]) => p.assets[k]?.symbol ?? p.assets[k]?.name ?? k);
}

/** Money the operations add up to against the balance the file gives for the same currency. */
function moneyGap(p: Parsed): { currency: string; file: number; counted: number }[] {
  const last = new Map<string, number>();
  for (const b of p.balances) if ('currency' in b) last.set(b.currency, b.amount);
  return [...last].flatMap(([currency, file]) => {
    const counted = p.operations
      .flatMap((o) => o.changes)
      .reduce((s, c) => s + ('currency' in c && c.currency === currency ? c.amount : 0), 0);
    return Math.abs(counted - file) >= 0.01 ? [{ currency, file, counted: round2(counted) }] : [];
  });
}

/** Everything the person should know about a file that was read. */
function warningsOf(p: Parsed): string[] {
  const out: string[] = [];
  if (p.unrecognized.length) {
    out.push(
      tr('imports.unreadRows', {
        count: p.unrecognized.length,
        example: p.unrecognized[0].text.slice(0, 80),
      }),
    );
  }
  const names = different(p);
  if (names.length) {
    out.push(
      tr('imports.positionsDiffer', {
        names: names.slice(0, 5).join(', '),
        more: names.length > 5 ? tr('imports.andOthers') : '',
      }),
    );
  }
  for (const g of moneyGap(p)) out.push(tr('imports.moneyDiffers', { ...g }));
  const unknown = new Map<string, number>();
  for (const o of p.operations) if (o.type === 'other') unknown.set(o.label, (unknown.get(o.label) ?? 0) + 1);
  for (const [kind, n] of unknown) out.push(tr('imports.unknownKind', { kind, n }));
  const foreign = new Set(p.operations.flatMap((o) => (o.priceCurrency ? [o.priceCurrency] : [])));
  foreign.delete(p.account.currency ?? 'PLN');
  if (foreign.size) out.push(tr('imports.foreignCurrency', { currencies: [...foreign].join(', ') }));
  if (!p.account.currency) out.push(tr('imports.currencyAssumed'));
  return out;
}

/** Operations of an integration as the import saves them. */
export function toBrokerFile(p: Parsed): BrokerFile {
  const wrong = checkParsed(p);
  if (wrong.length) throw new Error(`integration: ${wrong.slice(0, 3).join('; ')}`);
  return {
    account: p.account.number,
    currency: p.account.currency ?? 'PLN',
    currencyGuessed: !p.account.currency,
    ops: toOps(p).sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0)),
    warnings: warningsOf(p),
    unrecognized: p.unrecognized,
  };
}

/** Texts of an integration in the language of the work in progress. */
export const textsOf = (integration: Integration) => integration.texts[language()];

/** One kind of file of an integration behind the interface of the import. */
export function adapterOf(integration: Integration, kind: FileKind): BrokerAdapter {
  const texts = () => textsOf(integration).kinds[kind.id]!;
  return {
    id: `${integration.id}:${kind.id}`,
    integration: integration.id,
    broker: integration.broker as BrokerId,
    get name() {
      return `${textsOf(integration).name}: ${texts().name}`;
    },
    get kind() {
      const { name, brings, steps, looks } = texts();
      return { id: kind.id, name, brings, steps, looks };
    },
    checked: kind.checked,
    accept: kind.accept.join(','),
    detect(file) {
      try {
        return kind.detect(readFile(file));
      } catch {
        return 0;
      }
    },
    read(file) {
      const input = readFile(file);
      const parsed = kind.parse(input);
      if (!parsed.operations.length) {
        const { name, steps } = texts();
        throw new BrokerFormatError(
          tr(kind.detect(input) ? 'imports.emptyFile' : 'imports.notThisFile', {
            name,
            steps: steps.join(' '),
          }),
        );
      }
      return toBrokerFile(parsed);
    },
  };
}
