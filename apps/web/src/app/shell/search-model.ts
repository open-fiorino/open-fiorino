import type { FeatureId } from '../core/features';
import { day, money } from '../ui';
import type { NavItem } from './nav';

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
  hits: Hit[];
}

/** The server is asked from this many characters on; screens are matched from the first one. */
export const MIN_QUERY = 2;

/** Lower case without Polish marks, so "kredyty" finds "Kredyty" and "oszczedzanie" finds "Oszczędzanie". */
export function plain(text: string): string {
  return text
    .toLocaleLowerCase('pl')
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** Screens of the menu whose name holds every word typed; all of them before anything is typed. */
export function screens(q: string, items: NavItem[]): NavItem[] {
  const words = plain(q).split(/\s+/).filter(Boolean);
  return items.filter((i) => words.every((w) => plain(i.label).includes(w)));
}

/**
 * The groups in the order they are shown and walked with the arrows. Transactions open the list filtered
 * by the same words and by their day; the question to the chat comes last.
 */
export function groups(
  q: string,
  items: NavItem[],
  found: Found | undefined,
  { on, chat }: { on: (f: FeatureId) => boolean; chat: boolean },
): HitGroup[] {
  const text = q.trim();
  const out: HitGroup[] = [
    {
      id: 'screens',
      heading: 'Ekrany',
      hits: screens(text, items).map((i) => ({
        id: `s-${i.path.slice(1)}`,
        label: i.label,
        meta: '',
        path: i.path,
      })),
    },
  ];
  if (found && text.length >= MIN_QUERY) {
    out.push(
      {
        id: 'transactions',
        feature: 'saving',
        heading: 'Transakcje',
        hits: found.transactions.map((t) => ({
          id: `t-${t.id}`,
          label: t.description || t.counterparty || 'Bez opisu',
          meta: `${day(t.date)} · ${money(t.amount, { sign: true, currency: t.currency })} · ${t.account}`,
          path: '/transakcje',
          query: { q: text, from: t.date, to: t.date },
        })),
      },
      {
        id: 'instruments',
        feature: 'investing',
        heading: 'Walory',
        hits: found.instruments.map((i) => ({
          id: `i-${i.id}`,
          label: i.name,
          meta: i.symbol,
          path: '/inwestycje',
          query: { walor: String(i.id) },
        })),
      },
      {
        id: 'envelopes',
        feature: 'saving',
        heading: 'Koperty',
        hits: found.envelopes.map((e) => ({
          id: `e-${e.id}`,
          label: e.name,
          meta: '',
          path: '/koperty',
          query: { koperta: String(e.id) },
        })),
      },
      {
        id: 'loans',
        feature: 'loans',
        heading: 'Kredyty',
        hits: found.loans.map((l) => ({
          id: `l-${l.id}`,
          label: l.name,
          meta: '',
          path: `/kredyty/${l.id}`,
        })),
      },
    );
  }
  if (chat && text.length >= MIN_QUERY) {
    out.push({
      id: 'chat',
      heading: 'Zapytaj Bilans',
      hits: [
        { id: 'ask', label: `Zapytaj: „${text}”`, meta: '', path: '/zapytaj', query: { pytanie: text } },
      ],
    });
  }
  return out.filter((g) => g.hits.length && (!g.feature || on(g.feature)));
}
