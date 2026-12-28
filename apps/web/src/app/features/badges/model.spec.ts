import {
  crestName,
  drawnMonths,
  type News,
  newsRow,
  type Rule,
  ruleLine,
  sentence,
  type SignId,
  signs,
  type SignsOn,
  signView,
  stateText,
} from './model';
import { momentName } from './texts';

const rule = (more: Partial<Rule>): Rule => ({
  id: 'patience',
  met: null,
  now: { known: false },
  closest: false,
  ...more,
});
/** Spaces that do not break, as plain ones. */
const plain = (text: string) => text.replace(/\s/g, ' ');
const all = (...met: boolean[]) =>
  (['safetyCushion', 'regularity', 'futureAccount', 'spreadRisk', 'patience'] as const).map((id, i) =>
    rule({ id, met: met[i] ? '2026-01-01' : null }),
  );

describe('the crest on its screen', () => {
  it('names the level by the rules met', () => {
    expect([1, 2, 3, 4, 5, 6].map(crestName)).toEqual([
      'Na starcie',
      'Początkujący inwestor',
      'Początkujący inwestor',
      'Rozważny inwestor',
      'Rozważny inwestor',
      'Dobry inwestor',
    ]);
  });

  it('makes one sentence of the rules met', () => {
    expect(sentence(all(true, true, true))).toBe(
      'Masz poduszkę, kupujesz regularnie i odkładasz na emeryturę.',
    );
    expect(sentence(all(false, false, false, false, true))).toBe('Trzymasz inwestycje latami.');
    expect(sentence(all())).toBe('Każda spełniona zasada dokłada kawałek herbu.');
    expect(sentence(all(true, true, true, true, true))).toBe('Spełniasz wszystkie pięć zasad.');
  });

  it('says what is missing from the data of the person', () => {
    const now = { known: true as const, met: false, share: 0.5 };
    expect(plain(stateText(rule({ id: 'safetyCushion', now: { ...now, months: 1.6, missing: 4200 } })))).toBe(
      '1 miesiąc wydatków w banku, brakuje 4 200 zł',
    );
    expect(plain(stateText(rule({ id: 'regularity', now: { ...now, quarters: 2 } })))).toBe(
      'Zakupy w 2 z 4 kwartałów',
    );
    expect(plain(stateText(rule({ id: 'futureAccount', now: { ...now, last: null } })))).toBe(
      'Jeszcze bez wpłaty',
    );
    expect(plain(stateText(rule({ id: 'spreadRisk', now: { ...now, kinds: 2, biggest: 0.14 } })))).toBe(
      'Największa spółka to 14% portfela, zasada mówi o 10%',
    );
    expect(plain(stateText(rule({ id: 'spreadRisk', now: { ...now, kinds: 1, biggest: 0 } })))).toBe(
      'Na razie 1 rodzaj aktywów',
    );
    expect(plain(stateText(rule({ id: 'patience', now: { ...now, months: 20 } })))).toBe(
      'Najstarszy zakup trzymasz 1 rok i 8 miesięcy',
    );
  });

  it('says plainly what is not known, marks the closest one and a rule not met now', () => {
    expect(plain(ruleLine(rule({})))).toMatch(/^Nie wiadomo/);
    const now = { known: true as const, met: false, share: 0.5, months: 20 };
    expect(plain(ruleLine(rule({ now, closest: true })))).toBe(
      'Najbliżej: najstarszy zakup trzymasz 1 rok i 8 miesięcy',
    );
    expect(plain(ruleLine(rule({ now, met: '2025-01-01' })))).toBe(
      'Teraz nie: najstarszy zakup trzymasz 1 rok i 8 miesięcy',
    );
  });

  it('says how a rule met now stands', () => {
    const met = { known: true as const, met: true, share: 1 };
    const line = (more: Partial<Rule>) => plain(stateText(rule(more)));
    expect(line({ id: 'safetyCushion', now: { ...met, months: 4.2 } })).toBe('4 miesiące wydatków w banku');
    expect(line({ id: 'safetyCushion', now: { known: true, met: false, share: 0 } })).toMatch(/^0 miesięcy/);
    expect(line({ id: 'regularity', now: { ...met, quarters: 5 } })).toBe('5 kwartałów z rzędu z zakupem');
    expect(line({ id: 'regularity', now: { known: true, met: false, share: 0 } })).toBe(
      'Zakupy w 0 z 4 kwartałów',
    );
    expect(line({ id: 'futureAccount', now: { ...met, last: '2026-03-01' } })).toBe(
      'Ostatnia wpłata 1 mar 2026',
    );
    expect(line({ id: 'futureAccount', now: { ...met, met: false, last: '2024-03-01' } })).toBe(
      'Ostatnia wpłata 1 mar 2024, ponad rok temu',
    );
    expect(line({ id: 'spreadRisk', now: { ...met, kinds: 3, biggest: 0.06 } })).toBe(
      '3 rodzaje aktywów, największa spółka 6%',
    );
    expect(line({ id: 'spreadRisk', now: { ...met, met: false } })).toBe('Jeszcze bez inwestycji');
    expect(line({ id: 'patience', now: { ...met, met: false, share: 0 } })).toBe('Jeszcze bez inwestycji');
    expect(plain(ruleLine(rule({ met: '2023-01-01', now: { ...met, months: 40 } })))).toBe(
      'Najstarszy zakup trzymasz 3 lata i 4 miesiące',
    );
    expect(plain(ruleLine(rule({ met: '2023-01-01' })))).toMatch(/^Nie wiadomo/);
    expect(plain(ruleLine(rule({ now: { ...met, met: false, months: 2 } })))).toBe(
      'Najstarszy zakup trzymasz 2 miesiące',
    );
  });

  it('names who sees a moment', () => {
    expect(signs({ home: true, private: true })).toEqual(['Wspólna dla domu', 'Tylko dla domowników']);
    expect(signs({ home: false, private: true })).toEqual(['Tylko dla Ciebie']);
    expect(signs({ home: false, private: false })).toEqual([]);
  });

  it('names a moment with its level', () => {
    expect(momentName({ id: 'investingYears', level: 2 })).toBe('Staż inwestora: 5 lat');
    expect(momentName({ id: 'firstPurchase', level: 1 })).toBe('Pierwsza inwestycja');
  });
});

describe('streaks', () => {
  it('draws the last three years that have a month, the rest on demand', () => {
    const s = { count: 60, missed: Array.from({ length: 12 }, (_, i) => 12 + i) };
    expect(drawnMonths(s)).toEqual({ count: 36, missed: [], more: true });
    expect(drawnMonths(s, true).count).toBe(48);
  });
});

describe('signs on the screens', () => {
  const state = (over: Partial<SignsOn> = {}): SignsOn => ({
    off: false,
    rules: [
      {
        id: 'futureAccount',
        met: '2026-12-01',
        now: { known: true, met: true, share: 0, last: '2026-12-01' },
        hidden: false,
      },
      {
        id: 'spreadRisk',
        met: null,
        now: { known: true, met: false, share: 0.7, kinds: 3, biggest: 0.14 },
        hidden: false,
      },
      {
        id: 'patience',
        met: '2023-01-02',
        now: { known: true, met: false, share: 0.5, months: 18 },
        hidden: true,
      },
      { id: 'regularity', met: null, now: { known: false }, hidden: false },
      { id: 'safetyCushion', met: '2025-03-31', now: { known: false }, hidden: true },
    ],
    streaks: [
      {
        id: 'orchard',
        home: false,
        private: false,
        from: '2026-01',
        count: 11,
        missed: [],
        done: 11,
        hidden: false,
      },
      { id: 'city', home: false, private: false, from: null, count: 0, missed: [], done: 0, hidden: false },
      {
        id: 'bridge',
        home: true,
        private: true,
        from: '2026-01',
        count: 11,
        missed: [],
        done: 11,
        hidden: true,
      },
    ],
    closest: null,
    ...over,
  });
  const none = new Set<SignId>();

  it('shows a met rule with its first day and an "x"', () => {
    const v = signView(state(), 'futureAccount', none)!;
    expect(v).toMatchObject({
      kind: 'met',
      name: 'Konto na przyszłość',
      picture: { kind: 'rule', name: 'futureAccount' },
    });
    expect(plain(v.line)).toBe('Dobra zasada, spełniona 1 gru 2026');
  });

  it('says what is missing for a rule not met, hidden or not, and nothing where the data do not tell', () => {
    expect(plain(signView(state(), 'spreadRisk', none)!.line)).toBe(
      'Największa spółka to 14% portfela, zasada mówi o 10%',
    );
    expect(signView(state(), 'spreadRisk', none)!.kind).toBe('missing');
    expect(signView(state(), 'patience', none)!.kind).toBe('missing');
    expect(signView(state(), 'regularity', none)).toBeNull();
  });

  it('leaves out a hidden one, or offers to undo it when hidden a moment ago', () => {
    expect(signView(state(), 'safetyCushion', none)).toBeNull();
    expect(signView(state(), 'safetyCushion', new Set(['safetyCushion']))!.kind).toBe('gone');
    expect(signView(state(), 'bridge', none)).toBeNull();
    expect(signView(state(), 'bridge', new Set(['bridge']))!.kind).toBe('gone');
  });

  it('shows a streak once it has a month', () => {
    expect(signView(state(), 'orchard', none)).toMatchObject({
      kind: 'streak',
      name: 'Sad',
      picture: { kind: 'streak', name: 'orchard', months: 11 },
    });
    expect(plain(signView(state(), 'orchard', none)!.line)).toBe('11 miesięcy z zakupem inwestycji');
    expect(signView(state(), 'city', none)).toBeNull();
  });

  it('shows nothing with the crest hidden, for a child or before the answer', () => {
    expect(signView({ off: true }, 'futureAccount', none)).toBeNull();
    expect(signView(state({ rules: null, streaks: [] }), 'futureAccount', none)).toBeNull();
    expect(signView(null, 'orchard', none)).toBeNull();
  });
});

describe('news of the crest at the bottom of things to do', () => {
  const news = (items: News['items'], first = false): News => ({ first, level: 2, items });

  it('is one strip for one rule or moment, which opens it on the screen of the crest', () => {
    expect(newsRow(news([{ kind: 'rule', id: 'futureAccount', level: 1, home: false }]))).toEqual({
      title: 'Konto na przyszłość',
      line: 'Spełniona zasada',
      picture: { kind: 'rule', name: 'futureAccount' },
      open: 'futureAccount',
    });
    expect(newsRow(news([{ kind: 'moment', id: 'firstPurchase', level: 1, home: false }]))).toMatchObject({
      title: 'Pierwsza inwestycja',
      line: 'Nowe osiągnięcie',
      open: 'firstPurchase-1',
    });
  });

  it('is one strip with their number for several, the levels of one moment counted once', () => {
    const row = newsRow(
      news([
        { kind: 'moment', id: 'investingYears', level: 1, home: false },
        { kind: 'moment', id: 'investingYears', level: 2, home: false },
        { kind: 'rule', id: 'patience', level: 1, home: false },
      ]),
    );
    expect(row).toEqual({
      title: 'Nowe w herbie: 2',
      line: 'Zasady i ważne chwile',
      picture: { kind: 'rule', name: 'patience' },
      open: null,
    });
  });

  it('says it quietly the first time, and nothing without news', () => {
    expect(newsRow(news([{ kind: 'rule', id: 'patience', level: 1, home: false }], true))).toMatchObject({
      title: 'Twój herb jest gotowy',
      line: 'Zasady i ważne chwile z Twoich danych',
    });
    expect(newsRow(news([]))).toBeNull();
    expect(newsRow(undefined)).toBeNull();
  });
});
