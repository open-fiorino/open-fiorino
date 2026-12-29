import type { FeatureId, Method } from '../core/features';
import { day, money, plain } from '../ui';
import type { NavItem } from './nav';
import { tr } from '../core/i18n';

/** What `GET /api/search` answers: only what the person may see. */
export interface Found {
  transactions: {
    id: number;
    date: string;
    amount: number;
    description: string;
    counterparty: string;
    account: string;
    currency: string;
  }[];
  instruments: { id: number; symbol: string; name: string }[];
  envelopes: { id: number; name: string }[];
  loans: { id: number; name: string }[];
  accounts: { id: number; name: string }[];
  deposits: { id: number; name: string }[];
}

export interface Hit {
  /** Unique within the results, also the element id of the option. */
  id: string;
  label: string;
  meta: string;
  path: string;
  query?: Record<string, string>;
}

export interface HitGroup {
  id: string;
  heading: string;
  /** The pillar of the screen it leads to; hidden like that screen while it is off. */
  feature?: FeatureId;
  /** The saving method its screen needs; hidden while the household does not use it. */
  method?: Method;
  hits: Hit[];
}

/** The server is asked from this many characters on; screens are matched from the first one. */
export const MIN_QUERY = 2;

/** Screens of the menu whose names hold every word typed; all of them before anything is typed. */
export function screens(q: string, items: NavItem[]): NavItem[] {
  const words = plain(q).split(/\s+/).filter(Boolean);
  const all = items.flatMap((i) => [
    i,
    ...(i.views ?? [])
      .slice(1)
      .map((t) => ({ ...i, ...t, label: `${i.label}: ${t.label}`, views: undefined })),
  ]);
  return all.filter((i) =>
    words.every((w) => plain(`${i.label} ${i.title ?? ''} ${i.also ?? ''}`).includes(w)),
  );
}

/**
 * The groups in the order they are shown and walked with the arrows. Transactions open the list filtered
 * by the same words and by their day.
 */
export function groups(
  q: string,
  items: NavItem[],
  found: Found | undefined,
  { on, uses = () => true }: { on: (f: FeatureId) => boolean; uses?: (m: Method) => boolean },
): HitGroup[] {
  const text = q.trim();
  const out: HitGroup[] = [
    {
      id: 'screens',
      heading: tr('shell.screens'),
      hits: screens(text, items).map((i) => {
        const set = Object.entries(i.query ?? {}).filter((e): e is [string, string] => e[1] !== null);
        return {
          id: ['s', i.path.slice(1), ...set.map(([, v]) => v)].join('-'),
          label: i.title ?? i.label,
          meta: '',
          path: i.path,
          ...(set.length ? { query: Object.fromEntries(set) } : {}),
        };
      }),
    },
  ];
  if (found && text.length >= MIN_QUERY) {
    out.push(
      {
        id: 'transactions',
        feature: 'saving',
        heading: tr('common.transactions'),
        hits: found.transactions.map((t) => ({
          id: `t-${t.id}`,
          label: t.description || t.counterparty || tr('shell.noDescription'),
          meta: `${day(t.date)} · ${money(t.amount, { sign: true, currency: t.currency })} · ${t.account}`,
          path: '/transactions',
          query: { q: text, from: t.date, to: t.date },
        })),
      },
      {
        id: 'instruments',
        feature: 'investing',
        heading: tr('shell.instruments'),
        hits: found.instruments.map((i) => ({
          id: `i-${i.id}`,
          label: i.name,
          meta: i.symbol,
          path: `/investments/assets/${i.id}`,
        })),
      },
      {
        id: 'envelopes',
        feature: 'saving',
        method: 'budget',
        heading: tr('common.envelopes'),
        hits: found.envelopes.map((e) => ({
          id: `e-${e.id}`,
          label: e.name,
          meta: '',
          path: '/envelopes',
          query: { envelope: String(e.id) },
        })),
      },
      {
        id: 'loans',
        feature: 'loans',
        heading: tr('common.loans'),
        hits: found.loans.map((l) => ({
          id: `l-${l.id}`,
          label: l.name,
          meta: '',
          path: `/loans/${l.id}`,
        })),
      },
      {
        id: 'accounts',
        feature: 'saving',
        heading: tr('common.accounts'),
        hits: found.accounts.map((a) => ({
          id: `a-${a.id}`,
          label: a.name,
          meta: '',
          path: `/accounts/${a.id}`,
        })),
      },
      {
        id: 'deposits',
        feature: 'saving',
        heading: tr('deposits.heading'),
        hits: found.deposits.map((d) => ({
          id: `d-${d.id}`,
          label: d.name,
          meta: '',
          path: `/accounts/deposits/${d.id}`,
        })),
      },
    );
  }
  return out.filter((g) => g.hits.length && (!g.feature || on(g.feature)) && (!g.method || uses(g.method)));
}
