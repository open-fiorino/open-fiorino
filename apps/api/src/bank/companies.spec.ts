import { describe, expect, it } from 'vitest';
import { BANK_CATEGORIES, kindOfBank } from './bank-categories.js';
import { afterRules, afterUpdate, categorizer } from './categorizer.js';
import { COMPANIES, findCompany, isOffice, KINDS, type Kind, readEntry } from './companies.js';
import list from './companies.json' with { type: 'json' };
import { normalizeText, STARTING_CATEGORIES } from './engine.js';
import { phraseFinder } from './phrases.js';

const kindOf = (text: string, amount = -10) => findCompany(normalizeText(text), amount)?.kind ?? null;
const income = (kind: Kind) => KINDS[kind].only === 'income';

describe('the list of companies', () => {
  it('has enough of them, in every kind, and every kind leads to a starting category', () => {
    expect(COMPANIES.length).toBeGreaterThanOrEqual(250);
    // Offices are told by their accounts, so their kind has no names.
    expect(new Set([...COMPANIES.map((c) => c.kind), 'taxes'])).toEqual(new Set(Object.keys(KINDS)));
    for (const { category } of Object.values(KINDS)) expect(STARTING_CATEGORIES).toHaveProperty(category);
  });
  it('has no spelling twice and none empty', () => {
    const all = COMPANIES.flatMap((c) => c.spellings);
    expect(all.filter((s, i) => all.indexOf(s) !== i)).toEqual([]);
    expect(all.filter((s) => !s)).toEqual([]);
  });
  it('finds every spelling as a bank writes it, and no other company in it', () => {
    const wrong = COMPANIES.flatMap((c) =>
      c.spellings
        .map((s) => `PLATNOSC KARTA ${s.toUpperCase()} 1234 PRZYKLADOWO`)
        .filter((text) => findCompany(normalizeText(text), income(c.kind) ? 10 : -10) !== c),
    );
    expect(wrong).toEqual([]);
  });
  it('reads an entry: a name, more spellings, a name too common to look for', () => {
    expect(readEntry('Lidl')).toEqual({ name: 'Lidl', spellings: ['lidl'] });
    expect(readEntry('Żabka|zabka nano')).toEqual({ name: 'Żabka', spellings: ['zabka', 'zabka nano'] });
    expect(readEntry('Play: p4')).toEqual({ name: 'Play', spellings: ['p4'] });
  });
});

describe('descriptions as banks write them', () => {
  it.each<[string, Kind]>([
    ['JMP S.A. BIEDRONKA 1234 WARSZAWA PL', 'groceries'],
    ['ZABKA Z5678 K.1 KRAKOW', 'groceries'],
    ["McDonald's 123 Łódź", 'restaurants'],
    ['mcdonald s', 'restaurants'],
    ['UBER *EATS HELP.UBER.COM', 'delivery'],
    ['UBER *TRIP HELP.UBER.COM', 'taxi'],
    ['PayU*pyszne.pl', 'delivery'],
    ['ORLEN STACJA NR 1234', 'fuel'],
    ['BP-SMOK 456 POZNAN', 'fuel'],
    ['www.jakdojade.pl', 'cityTransport'],
    ['PKP INTERCITY BILET', 'rail'],
    ['e-TOLL doładowanie', 'parking'],
    ['APTEKA POD LWEM', 'pharmacy'],
    ['ROSSMANN 77', 'drugstore'],
    ['Lux Med Sp. z o.o.', 'doctor'],
    ['TAURON SPRZEDAZ FAKTURA 12/2026', 'energy'],
    ['PGNiG Obrót Detaliczny', 'gas'],
    ['Zakład Wodociągów, Wodociągi Miejskie', 'water'],
    ['P4 SP. Z O.O. FAKTURA', 'phone'],
    ['PZU SA składka', 'insurance'],
    ['Czynsz grudzień', 'housing'],
    ['IKEA RETAIL', 'furniture'],
    ['LEROY-MERLIN 12', 'building'],
    ['RTV EURO AGD 7', 'electronics'],
    ['H&M 0123', 'clothes'],
    ['SMYK 55', 'children'],
    ['Gabinet weterynaryjny Azor', 'pets'],
    ['CINEMA CITY ARKADIA', 'cinema'],
    ['MEDICOVER SPORT', 'sport'],
    ['EMPIK SA', 'books'],
    ['PAYPAL *STEAM GAMES', 'games'],
    ['GOOGLE *PLAY APPS', 'games'],
    ['NETFLIX.COM', 'streaming'],
    ['OPENAI *CHATGPT SUBSCR', 'software'],
    ['RYANAIR 224000', 'travel'],
    ['Przelewy24 ALLEGRO', 'onlineShops'],
    ['ORLEN PACZKA', 'onlineShops'],
    ['Kwiaciarnia Róża', 'flowers'],
  ])('%s is %s', (text, kind) => expect(kindOf(text)).toBe(kind));

  it('takes a shop out of a payment operator, and nothing out of the operator alone', () => {
    for (const text of [
      'PayU S.A.',
      'PRZELEWY24',
      'Tpay.com płatność',
      'BLIK P2P',
      'PAYPAL *JKOWALSKI',
      'PAYPRO',
    ])
      expect(kindOf(text), text).toBeNull();
  });

  it('is not misled by everyday words', () => {
    for (const text of [
      'Przelew na konto PKO BP',
      'Zwrot, kwota netto 120',
      'Wspólne PLAY i zabawa',
      'zakupy plus dostawa',
      'Kurs shell script',
      'sok ORANGE',
      'gra planszowa dinozaury',
      'Na warta uwagi',
      'Przelew Damian Kowalski',
      'Claude Dubois',
      'NUTSHELL BOOKS',
      'ZABKAXYZ',
      'jubilat 50 lat',
      'house music',
    ])
      expect(kindOf(text), text).toBeNull();
    expect(kindOf('PKO BP ZABKA Z1')).toBe('groceries');
    expect(kindOf('Dino Park Szklarska')).toBe('cinema');
    expect(kindOf('DINO KROTOSZYN 12')).toBe('groceries');
  });

  it('gives salary and benefits to money coming in only, and housing to money going out', () => {
    expect(kindOf('Wynagrodzenie za grudzień', 5000)).toBe('salary');
    expect(kindOf('Wynagrodzenie dla niani', -500)).toBeNull();
    expect(kindOf('Świadczenie 800 plus', 800)).toBe('benefits');
    expect(kindOf('ZUS składki', -1600)).toBeNull();
    expect(kindOf('Czynsz od najemcy', 2000)).toBeNull();
    for (const c of COMPANIES.filter((x) => income(x.kind)))
      for (const s of c.spellings) expect(findCompany(s, -1)?.kind ?? 'none').not.toMatch(/salary|benefits/);
  });
});

describe('categorizer', () => {
  const starting = new Map([
    ['food', 1],
    ['income', 2],
  ]);
  const choose = categorizer([{ id: 1, pattern: 'zabka', categoryId: 9 }], starting);
  const tx = (description: string, amount = -5) => ({ description, counterparty: '', amount });

  it('asks a rule of the home first, even a shorter one, then the list', () => {
    expect(choose(tx('ZABKA NANO'))).toEqual({ categoryId: 9, by: 'rule' });
    expect(choose(tx('LIDL'))).toEqual({ categoryId: 1, by: 'company' });
    expect(choose(tx('Cokolwiek'))).toBeNull();
    // A home without that starting category gets nothing.
    expect(choose(tx('NETFLIX'))).toBeNull();
  });
  it('a change of rules moves what rules gave and leaves what the list gave', () => {
    const rule = { categoryId: 9, by: 'rule' as const };
    const company = { categoryId: 1, by: 'company' as const };
    expect(afterRules({ categoryId: 5, categoryBy: 'company' }, rule)).toEqual({
      categoryId: 9,
      categoryBy: 'rule',
    });
    expect(afterRules({ categoryId: 5, categoryBy: 'company' }, company).categoryId).toBe(5);
    expect(afterRules({ categoryId: 9, categoryBy: 'rule' }, company)).toEqual({
      categoryId: 1,
      categoryBy: 'company',
    });
    expect(afterRules({ categoryId: 9, categoryBy: 'rule' }, null)).toEqual({
      categoryId: null,
      categoryBy: null,
    });
    expect(afterRules({ categoryId: null, categoryBy: null }, company).categoryId).toBe(1);
  });
  it('a new list fills only what is empty and renames the origin of a rule that is gone', () => {
    const company = { categoryId: 1, by: 'company' as const };
    expect(afterUpdate({ categoryId: null, categoryBy: null }, company).categoryId).toBe(1);
    expect(afterUpdate({ categoryId: null, categoryBy: null }, null).categoryId).toBeNull();
    expect(afterUpdate({ categoryId: 7, categoryBy: 'rule' }, company)).toEqual({
      categoryId: 7,
      categoryBy: 'company',
    });
    expect(afterUpdate({ categoryId: 7, categoryBy: 'rule' }, { categoryId: 7, by: 'rule' }).categoryBy).toBe(
      'rule',
    );
    expect(afterUpdate({ categoryId: 7, categoryBy: 'company' }, null).categoryId).toBe(7);
  });
});

describe('categories written by banks', () => {
  it('each means a kind of ours, and the useless ones mean nothing', () => {
    expect(Object.keys(BANK_CATEGORIES)).toEqual(['Pekao', 'mBank']);
    for (const table of Object.values(BANK_CATEGORIES))
      for (const kind of Object.values(table)) expect(KINDS).toHaveProperty(kind);
    expect(kindOfBank('mBank', 'Żywność i chemia domowa', -5)).toBe('groceries');
    expect(kindOfBank('mBank', 'WYNAGRODZENIE', 5)).toBe('salary');
    expect(kindOfBank('mBank', 'Wynagrodzenie', -5)).toBeNull();
    expect(kindOfBank('Pekao', 'Transport', -5)).toBe('cityTransport');
    for (const name of ['Zakupy', 'Inne', 'Nieistotne', 'Bez kategorii', '', 'constructor'])
      expect(kindOfBank('mBank', name, -5), name).toBeNull();
    expect(kindOfBank('Inny bank', 'Paliwo', -5)).toBeNull();
  });
  it('count last', () => {
    const choose = categorizer(
      [{ id: 1, pattern: 'bar', categoryId: 9 }],
      new Map([
        ['food', 1],
        ['transport', 2],
      ]),
      new Map([['pracownia roza', 7]]),
    );
    const at = (description: string) =>
      choose({ description, counterparty: '', amount: -5, bank: 'mBank', bankCategory: 'Paliwo' });
    expect(at('Nieznane')).toEqual({ categoryId: 2, by: 'bank' });
    expect(at('LIDL')).toEqual({ categoryId: 1, by: 'company' });
    expect(at('PRACOWNIA ROZA')).toEqual({ categoryId: 7, by: 'learned' });
    expect(at('BAR')).toEqual({ categoryId: 9, by: 'rule' });
  });
});

describe('phraseFinder', () => {
  it('takes the longest, then the later one, and only what fits', () => {
    const find = phraseFinder([
      { words: 'ab', value: 1 },
      { words: 'cd', value: 2 },
      { words: 'ab ef', value: 3 },
      { words: '', value: 4 },
    ]);
    expect(find('ab cd')).toBe(2);
    expect(find('cd ab ef')).toBe(3);
    expect(find('cd ab ef', (v) => v < 3)).toBe(2);
    expect(find('')).toBeNull();
  });
});

it('the names of the kinds in the file and in the code are the same', () =>
  expect(Object.keys(list).sort()).toEqual([...Object.keys(KINDS), 'none'].sort()));

describe('accounts of offices', () => {
  // Invented: the check digits and the number of the person at the end are not real.
  const TAX = '12101000712221' + '0'.repeat(12);
  const ZUS = '34600000020260' + '1'.repeat(12);
  it('are known by the fixed part, with or without spaces and the country', () => {
    expect([TAX, ZUS].map((a) => a.length)).toEqual([26, 26]);
    for (const a of [TAX, ZUS, `PL${TAX}`, `PL ${ZUS.replace(/(.{4})/g, '$1 ')}`])
      expect(isOffice(a, -10)).toBe(true);
  });
  it('are not known by the same digits elsewhere, in a shorter number or when money comes in', () => {
    expect(isOffice(`1210${TAX.slice(2, 24)}`, -10)).toBe(false);
    expect(isOffice(TAX.slice(0, -1), -10)).toBe(false);
    expect(isOffice(`12${'0'.repeat(13)}10100071222`, -10)).toBe(false);
    expect(isOffice('', -10)).toBe(false);
    expect(isOffice(TAX, 10)).toBe(false);
  });
  const starting = new Map([
    ['fixed', 1],
    ['shopping', 2],
  ]);
  const tax = { description: 'PIT 10100071222', counterparty: '', counterAccount: TAX, amount: -500 };
  it('give the kind of taxes, and digits in a description do not', () => {
    const choose = categorizer([], starting);
    expect(choose(tax)).toEqual({ categoryId: 1, by: 'company' });
    expect(choose({ ...tax, counterAccount: '' })).toBeNull();
    expect(choose({ ...tax, amount: 500 })).toBeNull();
  });
});

describe('kinds a home sends elsewhere', () => {
  const zara = { description: 'ZARA 12', counterparty: '', amount: -100 };
  const starting = new Map([['shopping', 2]]);
  it('lead where it chose, nowhere when taken out, and to the starting category without a choice', () => {
    const by = (choices: Map<string, number | null>) => categorizer([], starting, undefined, choices)(zara);
    expect(by(new Map([['clothes', 9]]))).toEqual({ categoryId: 9, by: 'company' });
    expect(by(new Map([['clothes', null]]))).toBeNull();
    expect(by(new Map([['pets', 9]]))).toEqual({ categoryId: 2, by: 'company' });
  });
  it('give way to a word of the home and to what was learned', () => {
    const choices = new Map([['clothes', 9]]);
    const rule = { id: 1, pattern: 'zara', categoryId: 5 };
    expect(categorizer([rule], starting, undefined, choices)(zara)).toEqual({ categoryId: 5, by: 'rule' });
    const learned = new Map([['zara', 6]]);
    expect(categorizer([], starting, learned, choices)(zara)).toEqual({ categoryId: 6, by: 'learned' });
  });
});
