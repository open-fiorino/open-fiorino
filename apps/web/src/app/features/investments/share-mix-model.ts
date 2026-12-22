import { tr } from '../../core/i18n';
import { plural, span } from '../../ui/format';
import { type AssetClass, CLASS_NAMES, ticker } from './model';

/** The mix as the server gives it for a picture: shares only, no amounts and no names of accounts. */
export interface MixCardData {
  /** `shared`: the person has no own holdings, so the shared accounts stand in. */
  covers: 'own' | 'shared' | 'all';
  /** Whether there are accounts seen in full beyond the covered ones. */
  more: boolean;
  /** Day of the first operation. */
  since: string | null;
  plan: boolean;
  classes: { key: AssetClass; share: number; target: number | null }[];
  /** Largest first; cash is one position with an empty symbol. */
  positions: { symbol: string; name: string; assetClass: AssetClass; share: number }[];
  /** Null when the currency of some position is unknown. */
  currencies: { key: string; share: number }[] | null;
}

export type MixDetail = 'positions' | 'classes';

/** Rows of positions on a card; more become the last one, "the rest". */
export const POSITION_ROWS = 6;
/** Currencies named in the fact; the rest become one more, "other". */
const CURRENCIES = 2;

export interface MixRow {
  name: string;
  /** Beside the name, smaller; empty for none. */
  symbol: string;
  /** Null for the rest. */
  assetClass: AssetClass | null;
  percent: number;
}

export interface MixView {
  /** The largest class. */
  lead: AssetClass;
  percent: number;
  /** Plan of the largest class; null without a plan. */
  plan: number | null;
  classes: { key: AssetClass; percent: number; plan: number | null }[];
  positions: MixRow[];
  /** Whole months since the first operation; null when unknown. */
  months: number | null;
  /** Null when some currency is unknown. */
  currencies: { key: string; percent: number }[] | null;
}

/** Whole percents of shares that add up to 100 when the shares add up to 1: the largest remainders round up. */
export function wholePercents(shares: number[]): number[] {
  const exact = shares.map((s) => Math.max(0, s) * 100);
  const total = Math.round(exact.reduce((s, v) => s + v, 0));
  const out = exact.map((v) => Math.floor(v + 1e-9));
  let left = total - out.reduce((s, v) => s + v, 0);
  const order = exact.map((v, i) => ({ i, rest: v - out[i]! })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i]!++;
    left--;
  }
  return out;
}

/** Positions that fit on the card: the largest, and the rest summed into one row. */
export function fitPositions(positions: MixCardData['positions'], rows = POSITION_ROWS) {
  const sorted = [...positions].filter((p) => p.share > 0).sort((a, b) => b.share - a.share);
  if (sorted.length <= rows) return { shown: sorted, rest: null };
  const shown = sorted.slice(0, rows - 1);
  const others = sorted.slice(rows - 1);
  return { shown, rest: { count: others.length, share: others.reduce((s, p) => s + p.share, 0) } };
}

/** Whole months from one day to another, counting a month only when its day has come. */
export function monthsBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number) as [number, number, number];
  const [y2, m2, d2] = to.split('-').map(Number) as [number, number, number];
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0));
}

/** What the card and the text show. Null when nothing is held. */
export function mixView(data: MixCardData, today: string): MixView | null {
  const held = data.classes.filter((c) => c.share > 0);
  if (!held.length) return null;
  const classPercents = wholePercents(data.classes.map((c) => c.share));
  const classes = data.classes
    .map((c, i) => ({ key: c.key, percent: classPercents[i]!, plan: data.plan ? c.target : null }))
    .filter((c) => c.percent > 0 || (c.plan ?? 0) > 0);
  const lead = [...classes].sort((a, b) => b.percent - a.percent)[0]!;

  const { shown, rest } = fitPositions(data.positions);
  const percents = wholePercents([...shown.map((p) => p.share), ...(rest ? [rest.share] : [])]);
  const positions: MixRow[] = shown.map((p, i) => {
    if (p.assetClass === 'cash')
      return { name: CLASS_NAMES.cash, symbol: '', assetClass: 'cash', percent: percents[i]! };
    const symbol = ticker(p.symbol);
    const name = p.name.trim() || symbol;
    return { name, symbol: name === symbol ? '' : symbol, assetClass: p.assetClass, percent: percents[i]! };
  });
  if (rest)
    positions.push({
      name: tr('investments.shareRest'),
      symbol: plural(rest.count, 'investments.positionCount'),
      assetClass: null,
      percent: percents[shown.length]!,
    });

  return {
    lead: lead.key,
    percent: lead.percent,
    plan: lead.plan,
    classes,
    positions,
    months: data.since ? monthsBetween(data.since, today) : null,
    currencies: data.currencies && fitCurrencies(data.currencies),
  };
}

/** The largest currencies by name and the rest summed into "other", in whole percents. */
export function fitCurrencies(currencies: { key: string; share: number }[]) {
  const sorted = currencies.filter((c) => c.share > 0).sort((a, b) => b.share - a.share);
  const rows =
    sorted.length <= CURRENCIES
      ? sorted
      : [
          ...sorted.slice(0, CURRENCIES),
          {
            key: tr('investments.shareOtherCurrencies'),
            share: sorted.slice(CURRENCIES).reduce((s, c) => s + c.share, 0),
          },
        ];
  const percents = wholePercents(rows.map((c) => c.share));
  return rows.map((c, i) => ({ key: c.key, percent: percents[i]! })).filter((c) => c.percent > 0);
}

const LEADS: Record<AssetClass, string> = {
  stock: tr('investments.shareOfStock'),
  fund: tr('investments.shareOfFund'),
  bond: tr('investments.shareOfBond'),
  cash: tr('investments.shareOfCash'),
};
export const leadOf = (key: AssetClass) => LEADS[key];

/** `58% EUR, 42% PLN` */
export const currencyLine = (currencies: { key: string; percent: number }[]) =>
  currencies.map((c) => `${c.percent}% ${c.key}`).join(', ');

/** The two facts under the chart; a fact the data does not know is left out. */
export function mixFacts(view: MixView): [string, string][] {
  const facts: [string, string][] = [];
  if (view.months !== null) facts.push([tr('investments.shareInvesting'), span(view.months)]);
  if (view.currencies?.length) facts.push([tr('investments.currencies'), currencyLine(view.currencies)]);
  return facts;
}

/** The same mix as plain text for a forum: shares and the plan, no amounts and no names of people or accounts. */
export function mixText(view: MixView, detail: MixDetail): string {
  const head = mixFacts(view).map(([label, value]) => `${label}: ${value}`);
  const classes = view.classes.map((c) =>
    c.plan === null
      ? `${CLASS_NAMES[c.key]}: ${c.percent}%`
      : tr('investments.shareClassLine', { name: CLASS_NAMES[c.key], percent: c.percent, plan: c.plan }),
  );
  const positions =
    detail === 'positions'
      ? [
          '',
          `${tr('investments.sharePositions')}:`,
          ...view.positions.map((p) => `- ${p.name}${p.symbol ? ` (${p.symbol})` : ''}: ${p.percent}%`),
        ]
      : [];
  return [...head, ...(head.length ? [''] : []), ...classes, ...positions].join('\n');
}

/** What the picture shows, for a screen reader. */
export function mixAlt(view: MixView): string {
  return tr('investments.shareMixAlt', {
    classes: view.classes
      .filter((c) => c.percent > 0)
      .map((c) => `${CLASS_NAMES[c.key]} ${c.percent}%`)
      .join(', '),
  });
}
