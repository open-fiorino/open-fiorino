import { tr } from '../../core/i18n';
import { type CardBars, type CardFrame, money, monthsOf, percent, valueAt } from '../../ui';

/** The change of net wealth in a year as the server gives it for a picture; `amounts` only when asked for. */
export interface WealthCardData {
  covers: 'own' | 'shared' | 'all';
  more: boolean;
  year: number;
  /** `net`: the change of net wealth; `loan`: how much of the loans is gone; null: nothing sensible to show. */
  kind: 'net' | 'loan' | null;
  /** The first day with every balance known and the last day counted. */
  start: string | null;
  end: string | null;
  /** Share of net wealth (or of the loans) at the start, at the end and at the end of each month from January. */
  change: number | null;
  months: (number | null)[];
  /** Part of savings and investments that is invested. */
  invested: number | null;
  /** Left of the loans for each 100 zł of savings and investments; null without loans. */
  perHundred: number | null;
  loans: boolean;
  amounts: {
    change: number;
    months: (number | null)[];
    base: number;
    total: number;
    debt: number;
  } | null;
}

export interface WealthView {
  frame: CardFrame;
  bars: CardBars;
  alt: string;
  /** The number while a film raises the bars up to `progress`. */
  count: (progress: number) => string;
}

const whole = (x: number, sign = false) => money(x, { digits: 0, sign });
/** `31 marca` */
const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))} ${monthsOf()[Number(iso.slice(5, 7)) - 1]}`;

/** The net wealth card; null when the covered accounts have nothing sensible to show. */
export function wealthView(data: WealthCardData, today: string): WealthView | null {
  if (!data.kind || data.change === null || !data.start) return null;
  const a = data.amounts;
  const net = data.kind === 'net';
  const shown = (x: number) => (a ? whole(x, net) : percent(x, { sign: net, digits: 1 }));
  const period =
    data.start !== `${data.year - 1}-12-31`
      ? tr('reports.shareSince', { day: dayMonth(data.start) })
      : String(data.year) === today.slice(0, 4)
        ? tr('reports.shareThisYear')
        : tr('reports.shareInYear', { year: data.year });
  const lead = tr(net ? 'reports.shareNetLead' : 'reports.shareLoanLead', { period });
  const note = net
    ? tr(data.loans ? 'reports.shareNetNote' : 'reports.shareNetNoteNoLoans')
    : a
      ? tr('reports.shareLoanNoteAmount', { base: whole(a.base) })
      : tr('reports.shareLoanNote');
  const facts: [string, string][] = [];
  if (a) {
    facts.push([tr('reports.shareOwned'), whole(a.total)]);
    if (data.loans) facts.push([tr('reports.shareLoan'), whole(a.debt)]);
  } else {
    if (data.invested !== null)
      facts.push([
        tr('reports.shareInvested'),
        tr('reports.shareInvestedParts', {
          invested: percent(data.invested, { digits: 0 }),
          saved: percent(1 - data.invested, { digits: 0 }),
        }),
      ]);
    if (data.perHundred !== null)
      facts.push([tr('reports.sharePerHundred'), money(data.perHundred, { digits: 0 })]);
  }
  const values = a ? a.months : data.months;
  const number = shown(a ? a.change : data.change);
  const path = [0, ...values.filter((v): v is number => v !== null)];
  const title = tr('reports.shareWealthTitle');
  return {
    frame: { title, lead, number, note, facts },
    bars: {
      values,
      axis: a
        ? (x) => (x ? whole(x, true).replace(/\s\S+$/, '') : whole(0))
        : (x) => percent(x, { digits: Number.isInteger(Math.round(x * 1e6) / 1e4) ? 0 : 1, sign: true }),
    },
    alt: tr('reports.shareWealthAlt', { title, lead, number, note }),
    count: (p) => (p >= 1 ? number : shown(valueAt(path, (path.length - 1) * p))),
  };
}
