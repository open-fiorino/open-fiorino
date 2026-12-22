import { crestName, drawnMonths, type Rule, ruleLine, sentence, signs, stateText } from './model';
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
