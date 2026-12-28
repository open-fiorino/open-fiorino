import { describe, expect, it } from 'vitest';
import { withOccurrence } from './engine.js';
import { type Held, matchRows } from './match.js';

let next = 1;
interface Given {
  date: string;
  amount: number;
  description: string;
  ref?: string;
  booked?: string;
  formerly?: string;
}
const row = (date: string, amount: number, description = 'Sklep', more: Partial<Given> = {}): Given => ({
  date,
  amount,
  description,
  ...more,
});
const coming = (rows: Given[]) => withOccurrence(rows.map((r) => ({ ...r, counterparty: '' })));
const held = (rows: Given[], more: Partial<Held> = {}): Held[] =>
  coming(rows).map((r) => ({ ...r, id: next++, ref: r.ref ?? null, synced: false, manual: false, ...more }));
/** Which held row each coming one is, by its place; null for a new one. */
const places = (rows: Given[], all: Held[], fromBank: boolean) =>
  matchRows(coming(rows), all, fromBank).map((m) => m.held && all.indexOf(m.held));

const FILE = [row('2026-12-03', -20, 'ZAKUP KARTĄ SKLEP'), row('2026-12-04', -35, 'BLIK KAWA')];
const BANK = [
  row('2026-12-03', -20, 'Sklep Przykład', { ref: 'a' }),
  row('2026-12-04', -35, 'Kawiarnia', { ref: 'b' }),
];

describe('rows an account already has', () => {
  it('a file first, then the bank in other words: by the day and the amount', () => {
    expect(places(BANK, held(FILE), true)).toEqual([0, 1]);
  });

  it('the bank first, then a file', () => {
    expect(places(FILE, held(BANK, { synced: true }), false)).toEqual([0, 1]);
  });

  it('two files in other words are not joined, as before', () => {
    expect(places(BANK, held(FILE), false)).toEqual([null, null]);
  });

  it('two equal payments of a day stay two, each found once', () => {
    const one = row('2026-12-03', -9, 'Kawa');
    const two = [
      { ...one, ref: 'x' },
      { ...one, ref: 'y' },
    ];
    expect(places(two, held([one, one]), true)).toEqual([0, 1]);
    const [first, second] = matchRows(coming(two), held([row('2026-12-03', -9, 'BLIK')]), true);
    expect(first!.held).not.toBeNull();
    expect(second).toMatchObject({ held: null, distinct: true });
  });

  it('days fetched again are known by their number, whatever the text says now', () => {
    const saved = held(BANK, { synced: true });
    const again = [
      row('2026-12-04', -35, 'Kawiarnia Przykład', { ref: 'b' }),
      row('2026-12-04', -35, 'Kawiarnia', { ref: 'c' }),
    ];
    expect(places(again, saved, true)).toEqual([1, null]);
  });

  it('another payment with the same text gets a place of its own', () => {
    const kept = held([row('2026-12-04', -5, 'Bilet', { ref: 'two' })], { synced: true });
    const both = [
      row('2026-12-04', -5, 'Bilet', { ref: 'one' }),
      row('2026-12-04', -5, 'Bilet', { ref: 'two' }),
    ];
    const [one, two] = matchRows(coming(both), kept, true);
    expect(one).toMatchObject({ held: null, occurrence: 2, distinct: true });
    expect(two!.held).toBe(kept[0]);
  });

  it('a number that changed does not double a row with the same text', () => {
    const saved = held([row('2026-12-04', -5, 'Bilet', { ref: 'old' })], { synced: true });
    expect(places([row('2026-12-04', -5, 'Bilet', { ref: 'new' })], saved, true)).toEqual([0]);
  });

  it('a bank without numbers is matched by count', () => {
    const saved = held([row('2026-12-04', -5, 'A')], { synced: true });
    expect(places([row('2026-12-04', -5, 'B'), row('2026-12-04', -5, 'C')], saved, true)).toEqual([0, null]);
  });

  it('the day of booking helps when the file has only that one, but the same day goes first', () => {
    const card = row('2026-12-03', -20, 'Sklep', { ref: 'a', booked: '2026-12-05' });
    expect(places([card], held([row('2026-12-05', -20, 'KARTA')]), true)).toEqual([0]);
    expect(places([row('2026-12-05', -20, 'KARTA')], held([card], { synced: true }), false)).toEqual([0]);
    expect(
      places([card], held([row('2026-12-05', -20, 'KARTA'), row('2026-12-03', -20, 'KARTA 2')]), true),
    ).toEqual([1]);
  });

  it('a removed row stays removed, also without its day', () => {
    const gone = held(BANK, { synced: true, id: null });
    expect(places(FILE, gone, false)).toEqual([0, 1]);
    const old = held(FILE, { id: null, date: null, amount: 0 });
    expect(places(FILE, old, false)).toEqual([0, 1]);
    expect(places(BANK, old, true)).toEqual([null, null]);
  });

  it('a payment typed by hand is not taken for one of the bank and leaves the question to the person', () => {
    const typed = held([row('2026-12-03', -20, 'Zakupy')], { manual: true });
    expect(matchRows(coming(BANK.slice(0, 1)), typed, true)).toEqual([
      { held: null, occurrence: 1, distinct: false },
    ]);
  });

  it('a file read anew finds rows under their former text', () => {
    const former = held([row('2026-12-03', -20, '')]);
    expect(places([row('2026-12-03', -20, 'Sklep', { formerly: '' })], former, false)).toEqual([0]);
    expect(places([row('2026-12-03', -20, 'Sklep', { formerly: 'inny' })], former, false)).toEqual([null]);
  });

  it('a file beside rows of the bank adds only what the bank did not give', () => {
    const saved = held([row('2026-12-03', -20, 'Sklep Przykład', { ref: 'a' })], { synced: true });
    const rows = [row('2026-12-03', -20, 'KARTA 1'), row('2026-12-03', -20, 'KARTA 2')];
    const found = matchRows(coming(rows), saved, false);
    expect(found.map((f) => [!!f.held, f.distinct])).toEqual([
      [true, false],
      [false, true],
    ]);
  });
});
