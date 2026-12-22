import { tr } from '../../core/i18n';
import {
  type CardFrame,
  type CardGoal,
  inMonthNamed,
  longMonth,
  money,
  monthsApart,
  percent,
  plural,
  short,
  shortMonth,
  valueAt,
} from '../../ui';

/** A jar with a goal as the server gives it for a picture; `amounts` only when asked for. */
export interface GoalCardData {
  name: string;
  /** `YYYY-MM` of the start, of now and of the due month. */
  start: string;
  month: string;
  due: string | null;
  /** Share of the goal now, at the start and at the end of every month since. */
  share: number;
  shares: number[];
  done: boolean;
  /** The month of the goal at this pace; null once reached and without a pace. */
  finish: string | null;
  /** The month the goal was first reached; null until then. */
  reached: string | null;
  amounts: { target: number; saved: number; path: number[]; left: number | null } | null;
}

export interface GoalView {
  frame: CardFrame;
  goal: CardGoal;
  alt: string;
  /** The number while a film draws the way up to `progress`. */
  count: (progress: number) => string;
}

/** `wrz 2027` */
const shortWithYear = (month: string) => `${shortMonth(month)} ${month.slice(0, 4)}`;
/** `we wrześniu 2027` */
const inMonth = (month: string) => `${inMonthNamed(Number(month.slice(5, 7)) - 1)} ${month.slice(0, 4)}`;
const whole = (x: number) => money(x, { digits: 0 });

/** The goal card; `name` is the one typed for the picture, the jar keeps its own. */
export function goalView(data: GoalCardData, name: string): GoalView {
  const a = data.amounts;
  // A share is cut down, so a goal not yet reached never reads 100%.
  const share = data.done ? data.share : Math.floor(data.share * 100) / 100;
  const number = a ? whole(a.saved) : percent(share, { digits: 0 });
  const note = a
    ? tr('savings.shareOfTarget', { target: whole(a.target) })
    : data.due
      ? tr('savings.shareOfGoalDue', { due: longMonth(data.due) })
      : tr('savings.shareOfGoal');
  const months = monthsApart(data.start, data.month);
  const since = months > 0 ? plural(months, 'savings.shareMonthsAgo') : tr('savings.shareThisMonth');
  const second: [string, string] = data.done
    ? [tr('savings.shareReached'), data.reached ? inMonth(data.reached) : '']
    : data.finish
      ? [tr('savings.shareFinish'), inMonth(data.finish)]
      : [tr('savings.shareLeft'), a ? whole(a.left ?? 0) : percent(Math.max(0, 1 - share), { digits: 0 })];
  const pace = !data.done && data.finish ? data.finish : null;
  const title = name.trim() || data.name;
  const values = a ? a.path : data.shares;
  const count = (p: number) => {
    if (p >= 1) return number;
    const v = valueAt(values, (values.length - 1) * p);
    return a ? whole(v) : percent(Math.floor(v * 100) / 100, { digits: 0 });
  };
  return {
    frame: {
      title,
      lead: tr('savings.shareSaved'),
      number,
      note,
      facts: [[tr('savings.shareSavingSince'), since], second],
    },
    goal: {
      values,
      goal: a ? a.target : 1,
      start: shortWithYear(data.start),
      now: shortWithYear(data.month),
      ahead: pace ? { months: monthsApart(data.month, pace), label: shortWithYear(pace) } : undefined,
      axis: a ? (x) => (x ? short(x) : whole(0)) : (x) => percent(x, { digits: 0 }),
    },
    alt: tr('savings.shareGoalAlt', { name: title, number, note, fact: second.join(' ').trim() }),
    count,
  };
}
