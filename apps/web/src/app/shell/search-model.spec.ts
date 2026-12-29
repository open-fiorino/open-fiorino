import { describe, expect, it } from 'vitest';
import { plain } from '../ui';
import { type Found, groups, screens } from './search-model';
import { ASIDE, NAV, type NavItem } from './nav';

const ITEMS: NavItem[] = [
  { path: '/dashboard', label: 'Pulpit', icon: 'dashboard' },
  { path: '/savings', label: 'Oszczędzanie', icon: 'split' },
  { path: '/loans', label: 'Kredyty', icon: 'home' },
];

const FOUND: Found = {
  transactions: [
    {
      id: 7,
      date: '2026-12-03',
      amount: -42.5,
      description: 'Kino Luna',
      counterparty: '',
      account: 'Konto',
      currency: 'PLN',
    },
  ],
  instruments: [{ id: 2, symbol: 'AAA.PL', name: 'Akcje A' }],
  envelopes: [{ id: 3, name: 'Kino i wyjścia' }],
  loans: [{ id: 4, name: 'Kredyt na kino' }],
  accounts: [{ id: 5, name: 'Konto na kino' }],
  deposits: [{ id: 6, name: 'Bank na kino' }],
};

const ALL = { on: () => true };

describe('plain', () => {
  it('drops case and Polish marks', () => {
    expect(plain('Oszczędzanie ŁÓDŹ')).toBe('oszczedzanie lodz');
  });
});

describe('screens', () => {
  it('lists every screen before anything is typed', () => {
    expect(screens('', ITEMS)).toHaveLength(3);
  });
  it('finds a screen by its other words too', () => {
    const items: NavItem[] = [{ path: '/ideas', label: 'Pomysły', also: 'uwagi', icon: 'help' }];
    for (const q of ['pomysly', 'Uwagi']) expect(screens(q, items)).toHaveLength(1);
  });
  it('matches without Polish marks', () => {
    expect(screens('oszczedz', ITEMS).map((i) => i.path)).toEqual(['/savings']);
  });
});

describe('groups', () => {
  it('keeps the order', () => {
    const g = groups('kino', ITEMS, FOUND, ALL);
    expect(g.map((x) => x.id)).toEqual([
      'transactions',
      'instruments',
      'envelopes',
      'loans',
      'accounts',
      'deposits',
    ]);
    expect(g.at(-1)!.hits[0]).toMatchObject({ path: '/accounts/deposits/6' });
  });

  it('opens a window of a screen by its address', () => {
    const items: NavItem[] = [
      { path: '/settings/account', query: { open: 'agent' }, label: 'Agent AI (MCP)', icon: 'key' },
    ];
    expect(groups('mcp', items, undefined, ALL)[0].hits[0]).toMatchObject({
      id: 's-settings/account-agent',
      path: '/settings/account',
      query: { open: 'agent' },
    });
  });

  it('opens the transaction list filtered by the words and the day', () => {
    const [t] = groups('kino', ITEMS, FOUND, ALL)[0].hits;
    expect(t.query).toEqual({ q: 'kino', from: '2026-12-03', to: '2026-12-03' });
  });

  it('leads to the right screens', () => {
    const hits = groups('kino', ITEMS, FOUND, ALL).flatMap((g) => g.hits);
    expect(hits.map((h) => [h.path, h.query])).toContainEqual(['/investments/assets/2', undefined]);
    expect(hits.map((h) => [h.path, h.query])).toContainEqual(['/envelopes', { envelope: '3' }]);
    expect(hits.map((h) => h.path)).toContain('/loans/4');
    expect(hits.map((h) => h.path)).toContain('/accounts/5');
  });

  it('leaves out the groups of a pillar that is off', () => {
    const g = groups('kino', ITEMS, FOUND, { on: (f) => f !== 'saving' });
    expect(g.map((x) => x.id)).toEqual(['instruments', 'loans']);
  });

  it('leaves out envelopes without a budget, but keeps transactions', () => {
    const g = groups('kino', ITEMS, FOUND, { ...ALL, uses: (m) => m !== 'budget' });
    expect(g.map((x) => x.id)).not.toContain('envelopes');
    expect(g.map((x) => x.id)).toContain('transactions');
  });

  it('labels a transaction by its description, then the counterparty, then a placeholder', () => {
    const t = FOUND.transactions[0];
    const found = {
      ...FOUND,
      transactions: [
        t,
        { ...t, id: 8, description: '', counterparty: 'Ola' },
        { ...t, id: 9, description: '' },
      ],
    };
    const hits = groups('kino', ITEMS, found, ALL)[0].hits;
    expect(hits.map((h) => h.label)).toEqual(['Kino Luna', 'Ola', 'Bez opisu']);
    expect(hits[0].meta).toBe('3\u00a0gru\u00a02026 · −42,50\u00a0zł · Konto');
  });

  it('shows only screens below two characters', () => {
    expect(groups('k', ITEMS, FOUND, ALL).map((x) => x.id)).toEqual(['screens']);
    expect(groups('', ITEMS, FOUND, ALL).map((x) => x.id)).toEqual(['screens']);
  });
});

describe('the agent in the search', () => {
  it.each(['MCP', 'agent', 'agenta'])('is found under "%s"', (q) => {
    expect(screens(q, ASIDE).map((i) => i.query)).toContainEqual({ open: 'agent' });
  });
});

describe('the settings of Saving in the search', () => {
  const items = NAV.flatMap((g) => g.items);

  it.each(['metody', 'koperty', 'kategorie', 'ustawienia oszczędzania'])('are found under "%s"', (q) => {
    expect(screens(q, items).map((i) => i.path)).toContain('/savings');
  });

  it('are named with their pillar, not as the settings of the app', () => {
    const hit = groups('kategorie', items, undefined, ALL)[0].hits.find((h) => h.path === '/savings');
    expect(hit?.label).toBe('Ustawienia oszczędzania');
  });
});
