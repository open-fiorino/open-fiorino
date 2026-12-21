/**
 * Three invented homes with every pillar and add-on filled in, made through the API like a person would.
 * `clone.mjs` copies them into thousands.
 */
import { serial, writeXlsx } from '../../apps/api/src/testing/xlsx.ts';

let base = '';
const PASSWORD = 'correct-horse';
const MONTHS = 24;

type Row = [day: string, title: string, who: string, amount: number, number?: string];
type Cell = string | number | null;

/** A repeatable source of random numbers, so every run makes the same homes. */
let state = 20_261_224;
const random = () => {
  state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
  return state / 2_147_483_648;
};
const between = (a: number, b: number) => a + random() * (b - a);
const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
const cents = (n: number) => Math.round(n * 100) / 100;

const now = new Date();
const TODAY = now.toISOString().slice(0, 10);
/** `YYYY-MM-DD` of a day in the month `back` months ago, never after today. */
function day(back: number, d: number): string {
  const x = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, d)).toISOString().slice(0, 10);
  return x > TODAY ? TODAY : x;
}
const month = (back: number) => day(back, 1).slice(0, 7);

class Person {
  private cookie = '';
  id = 0;

  async call<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const form = body instanceof FormData;
    const r = await fetch(`${base}/api${path}`, {
      method,
      headers: { cookie: this.cookie, ...(body && !form ? { 'content-type': 'application/json' } : {}) },
      body: form ? body : body ? JSON.stringify(body) : undefined,
    });
    const set = r.headers.getSetCookie()[0];
    if (set) this.cookie = set.split(';')[0]!;
    const text = await r.text();
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text}`);
    return (text ? JSON.parse(text) : undefined) as T;
  }
  get = <T = any,>(path: string) => this.call<T>('GET', path);
  post = <T = any,>(path: string, body: unknown = {}) => this.call<T>('POST', path, body);
  put = <T = any,>(path: string, body: unknown) => this.call<T>('PUT', path, body);
  patch = <T = any,>(path: string, body: unknown) => this.call<T>('PATCH', path, body);

  send(path: string, name: string, data: string | Uint8Array, fields: Record<string, string> = {}) {
    const form = new FormData();
    form.set('file', new Blob([data as BlobPart]), name);
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    return this.post(path, form);
  }
}

const zl = (x: number) => x.toFixed(2).replace('.', ',');
/** A statement in the layout of mBank, newest first like the bank. */
function statement(rows: Row[], account: string, start: number): string {
  let balance = start;
  const lines = [...rows]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([d, title, who, amount, number = '']) => {
      balance = cents(balance + amount);
      return `${d};${d};OPERACJA;${title};${who};${number};${zl(amount)};${zl(balance)};`;
    });
  return `${[
    'mBank S.A. Bankowość Detaliczna;',
    '#Numer rachunku;',
    `${account};`,
    '#Waluta;',
    'PLN;',
    '#Data operacji;#Data księgowania;#Opis operacji;#Tytuł;#Nadawca/Odbiorca;#Numer konta;#Kwota;#Saldo po operacji;',
    ...lines.reverse(),
  ].join('\n')}\n`;
}

const SHOPS: [name: string, low: number, high: number, weight: number][] = [
  ['BIEDRONKA 1234 WARSZAWA', 18, 240, 14],
  ['LIDL 0456 WARSZAWA', 25, 260, 9],
  ['ZABKA Z8765 K.1', 6, 48, 12],
  ['ROSSMANN 112', 15, 160, 4],
  ['ORLEN STACJA 4411', 120, 340, 4],
  ['UBER *TRIP', 14, 62, 5],
  ['JAKDOJADE BILET', 4, 20, 5],
  ['PYSZNE.PL', 38, 120, 5],
  ['RESTAURACJA POD LIPA', 45, 260, 3],
  ['ALLEGRO', 20, 420, 6],
  ['APTEKA CENTRUM', 12, 130, 3],
  ['EMPIK', 25, 150, 2],
  ['DECATHLON', 40, 390, 1],
  ['IKEA', 60, 800, 1],
  ['CINEMA CITY', 28, 90, 2],
];
const WEIGHTED = SHOPS.flatMap((s) => Array<typeof s>(s[3]).fill(s));

function spending(purchases: number, salary: number, regular: [string, number, number][]): Row[] {
  const rows: Row[] = [];
  for (let back = MONTHS - 1; back >= 0; back--) {
    if (salary)
      rows.push([
        day(back, 1),
        'Wynagrodzenie',
        'Firma Przykład sp. z o.o.',
        cents(salary * between(0.97, 1.06)),
      ]);
    for (const [who, amount, d] of regular) rows.push([day(back, d), who, who, -amount]);
    for (let i = 0; i < purchases; i++) {
      const [name, low, high] = pick(WEIGHTED);
      rows.push([day(back, 1 + Math.floor(random() * 28)), name, '', -cents(between(low, high))]);
    }
  }
  return rows;
}

const TITLES = {
  deposit: 'Deposit',
  buy: 'Stock purchase',
  sell: 'Stock sell',
  dividend: 'Dividend',
  tax: 'Withholding tax',
};
/** Four years of a portfolio in the layout of XTB: monthly deposits and purchases, some sales and dividends. */
function broker(symbols: string[], account: string, months: number, monthly: number): Uint8Array {
  const rows: Cell[][] = [];
  let id = 500;
  const add = (type: string, symbol: string | null, time: string, amount: number, comment: string) =>
    rows.push([
      type,
      symbol,
      symbol,
      symbol && 'STOCK',
      serial(time),
      cents(amount),
      String(++id),
      comment,
      'My Trades',
      null,
    ]);
  const held = new Map<string, number>();
  for (let back = months; back >= 1; back--) {
    add(TITLES.deposit, null, `${day(back, 2)}T08:00:00`, monthly, 'Blik');
    for (let n = 0; n < 2; n++) {
      const s = pick(symbols);
      const price = cents(between(90, 130));
      const quantity = Math.max(1, Math.floor((monthly * 0.45) / price / (s.endsWith('.PL') ? 1 : 4)));
      add(
        TITLES.buy,
        s,
        `${day(back, 3 + n * 9)}T10:0${n}:00`,
        -quantity * price * (s.endsWith('.PL') ? 1 : 4),
        `OPEN BUY ${quantity} @ ${price.toFixed(2)}`,
      );
      held.set(s, (held.get(s) ?? 0) + quantity);
    }
    const [s, q] = pick([...held]);
    if (back % 3 === 0) {
      add(TITLES.dividend, s, `${day(back, 20)}T09:00:00`, q * 1.6, `${s} PLN 1.6000/ SHR`);
      add(TITLES.tax, s, `${day(back, 20)}T09:00:01`, -q * 0.3, `${s} WHT 19%`);
    }
    if (back % 7 === 0 && q > 2) {
      const sold = Math.floor(q / 2);
      add(
        TITLES.sell,
        s,
        `${day(back, 24)}T11:00:00`,
        sold * 121 * (s.endsWith('.PL') ? 1 : 4),
        `CLOSE BUY ${sold} @ 121.00`,
      );
      held.set(s, q - sold);
    }
  }
  return writeXlsx({
    'Cash Operations': [
      ['Account number', account],
      ['Cash Operations'],
      [
        'Type',
        'Instrument',
        'Ticker',
        'Category',
        'Time',
        'Amount',
        'ID',
        'Comment',
        'Product',
        'Position ID',
      ],
      ...rows,
    ],
    'Open Positions': [
      ['Product', 'Metric', 'Amount', 'Currency'],
      ['My Trades', 'Value', 0, 'PLN'],
    ],
  });
}

const ENVELOPES: [name: string, amount: number][] = [
  ['Jedzenie', 2200],
  ['Transport', 700],
  ['Rachunki', 1800],
  ['Zdrowie', 300],
  ['Rozrywka', 500],
  ['Dom', 600],
  ['Ubrania', 400],
  ['Wakacje', 800],
];

interface Shape {
  label: string;
  people: { name: string; role: 'owner' | 'importer' | 'viewer' | 'child' }[];
  purchases: number;
  symbols: string[];
  loan: boolean;
  business: boolean;
}

async function home(shape: Shape, n: number) {
  const owner = new Person();
  const { label } = shape;
  await owner.post('/auth/register', {
    email: `${label}@load.example.com`,
    password: PASSWORD,
    name: shape.people[0]!.name,
  });
  await owner.patch('/auth/me', { name: shape.people[0]!.name, household: `Dom ${label}` });
  owner.id = (await owner.get('/auth/me')).id;
  const others: Person[] = [];
  for (const [i, p] of shape.people.slice(1).entries()) {
    const invite = await owner.post('/household/invites', {
      email: `${label}-${i + 2}@load.example.com`,
      role: p.role,
    });
    const person = new Person();
    person.id = (
      await person.post('/auth/join', { token: invite.token, name: p.name, password: PASSWORD })
    ).id;
    person.id ||= (await person.get('/auth/me')).id;
    others.push(person);
  }

  // Bank: a main account, a second one, savings with transfers between them, and own ones of the other adults.
  const number = (k: number) =>
    `11 1140 2004 0000 3002 ${String(n).padStart(4, '0')} ${String(k).padStart(4, '0')}`;
  const regular: [string, number, number][] = [
    ['NETFLIX', 49, 5],
    ['SPOTIFY', 23.99, 7],
    ['ORANGE POLSKA', 65, 10],
    ['TAURON SPRZEDAZ', 214.3, 12],
    ['CZYNSZ WSPOLNOTA', 780, 10],
    ['MULTISPORT', 139, 3],
    ['RATA KREDYTU HIPOTECZNEGO', 2808.4, 15],
    ['RATA KREDYTU SAMOCHODOWEGO', 1001.06, 10],
  ];
  const main = spending(shape.purchases, 11_400, regular);
  const savings: Row[] = [];
  for (let back = MONTHS - 1; back >= 0; back--) {
    main.push([
      day(back, 4),
      'Przelew na oszczędności',
      'Konto oszczędnościowe',
      -900,
      number(2).replaceAll(' ', ''),
    ]);
    savings.push([
      day(back, 4),
      'Przelew na oszczędności',
      'Konto główne',
      900,
      number(1).replaceAll(' ', ''),
    ]);
  }
  // Month by month, like a person who uploads a statement now and then.
  const upload = async (who: Person, rows: Row[], account: string, start: number, name: string) => {
    for (let q = 0; q < MONTHS / 3; q++) {
      const from = month(MONTHS - 1 - q * 3);
      const to = q === MONTHS / 3 - 1 ? '9999' : month(MONTHS - 4 - q * 3);
      const part = rows.filter((r) => r[0] >= `${from}-01` && r[0].slice(0, 7) < to);
      if (part.length)
        await who.send('/bank/import', `${name}-${from}.csv`, statement(part, account, start + q * 1500));
    }
  };
  await upload(owner, main, number(1), 9000, 'konto');
  await upload(owner, savings, number(2), 20_000, 'oszczednosci');
  for (const [i, p] of others.entries())
    if (shape.people[i + 1]!.role === 'importer')
      await upload(
        p,
        spending(Math.round(shape.purchases / 2), 8200, [
          ['PLAY', 45, 8],
          ['SILOWNIA FIT', 119, 2],
        ]),
        number(3 + i),
        4000,
        'konto',
      );

  const categories: { id: number; name: string }[] = await owner.get('/bank/categories');
  const list = async (q: string) =>
    (await owner.get(`/bank/transactions?pageSize=50&q=${encodeURIComponent(q)}`)).items as {
      id: number;
      amount: number;
      accountId: number;
    }[];
  for (const [i, shop] of ['PYSZNE', 'EMPIK', 'CINEMA', 'DECATHLON', 'IKEA', 'MULTISPORT'].entries()) {
    const [tx] = await list(shop);
    if (tx)
      await owner.patch(`/bank/transactions/${tx.id}`, {
        categoryId: categories[(i * 3) % categories.length]!.id,
        rule: shop.toLowerCase(),
      });
  }
  const [split, tagged] = await list('ALLEGRO');
  if (split)
    await owner.patch(`/bank/transactions/${split.id}`, {
      split: [
        { categoryId: categories[1]!.id, amount: cents(split.amount / 2) },
        { categoryId: categories[2]!.id, amount: cents(split.amount - cents(split.amount / 2)) },
      ],
    });
  if (tagged)
    await owner.patch(`/bank/transactions/${tagged.id}`, { tags: ['prezent'], note: 'Na urodziny' });

  // Envelopes of a year with an amount changed every month and money moved, jars, methods.
  const envelopes: { id: number }[] = [];
  for (const [name, amount] of ENVELOPES)
    envelopes.push(await owner.post('/envelopes', { month: month(11), name, amount }));
  for (let back = 10; back >= 0; back--) {
    await owner.put('/envelopes/amounts', {
      month: month(back),
      following: false,
      envelopes: envelopes.map((e, i) => ({ id: e.id, amount: ENVELOPES[i]![1] + back * 10 })),
    });
    if (back === 0) continue;
    // Any envelope with something left gives a little to the next one.
    const { envelopes: now } = await owner.get(`/envelopes?month=${month(back)}`);
    const from = now.find((e: { left: number }) => e.left >= 20);
    const to = now.find((e: { id: number }) => e.id !== from?.id);
    if (from && to)
      await owner.post('/envelopes/moves', {
        month: month(back),
        from: { envelope: from.id },
        to: { envelope: to.id },
        amount: 20,
      });
  }
  await owner.put('/savings', {
    jars: true,
    payFirst: true,
    payFirstDay: 1,
    week52: true,
    week52Start: `${month(6)}-01`,
  });
  for (const [name, target] of [
    ['Wakacje w górach', 6000],
    ['Nowy rower', 4500],
  ] as const) {
    const jar = await owner.post('/savings/jars', {
      name,
      target,
      monthly: 300,
      due: `${now.getUTCFullYear() + 2}-06`,
      initial: 200,
    });
    const id =
      jar.id ?? (await owner.get('/savings/jars')).jars?.find((j: { name: string }) => j.name === name)?.id;
    for (let back = 5; back >= 0; back--)
      if (id) await owner.post(`/savings/jars/${id}/deposits`, { amount: 300, date: day(back, 6) });
  }
  for (const [name, amount, cycle] of [
    ['Ubezpieczenie auta', 1240, 'yearly'],
    ['Woda', 180, 'quarterly'],
    ['Prąd', 214.3, 'monthly'],
    ['Netflix', 49, 'monthly'],
  ] as const)
    await owner.post('/bills', { name, kind: 'payment', amount, cycle, anchor: day(0, 28) });

  // Investments: a regular account and IKE, a plan, notes about shares, taxes.
  await owner.send('/imports/broker', 'historia.xlsx', broker(shape.symbols, `100${n}001`, 48, 2400), {
    wrapper: 'regular',
  });
  await owner.send('/imports/broker', 'ike.xlsx', broker(shape.symbols.slice(0, 5), `100${n}002`, 30, 1200), {
    wrapper: 'ike',
  });
  await owner.post('/investments/operations', {
    newAccount: { name: 'IKZE w banku', broker: 'other', wrapper: 'ikze' },
    items: [{ type: 'deposit', date: `${month(3)}-01`, amount: 4000 }],
  });
  const { items: bought } = await owner.get('/investments/operations?type=buy&pageSize=5');
  await owner.put(`/investments/instruments/${bought[0].instrumentId}/note`, {
    assetClass: 'stock',
    region: 'pl',
  });
  await owner.post('/auth/tokens', { name: 'Agent', scope: 'read', password: PASSWORD });
  await owner.put('/investments/plan', { stock: 50, fund: 35, bond: 10, cash: 5 });
  const year = now.getUTCFullYear();
  await owner.put(`/tax/losses/${year - 2}`, { amount: 1800, deducted: 0 });
  await owner.put(`/tax/pit38/${year - 1}/pit8c`, { revenue: 5200, cost: 4100 });

  if (shape.loan) {
    const account = (await owner.get('/bank/accounts')).find?.((a: { name: string }) => a.name)?.id;
    const loan = await owner.post('/loans', {
      payer: owner.id,
      ...(account ? { accountId: account } : {}),
      dueDay: 15,
      name: 'Kredyt hipoteczny',
      bank: 'Bank Przykład',
      amount: 420_000,
      firstDue: `${year - 4}-10-15`,
      months: 360,
      rate: 7.05,
      kind: 'equal',
      rateType: 'periodic',
      fixedUntil: `${year + 1}-09-30`,
      indexName: 'WIBOR 6M',
      indexRate: 3.97,
      margin: 2.1,
      homeValue: 690_000,
    });
    for (const [d, amount] of [
      [`${year - 2}-03-20`, 10_000],
      [`${year - 1}-05-20`, 8000],
      [`${year}-02-20`, 5000],
    ] as const)
      await owner.post(`/loans/${loan.id}/events`, {
        type: 'overpayment',
        date: d,
        amount,
        effect: 'shorter',
      });
    await owner.post('/loans', {
      payer: owner.id,
      name: 'Kredyt na auto',
      bank: 'Bank Przykład',
      amount: 48_000,
      firstDue: `${year - 1}-04-10`,
      months: 60,
      rate: 9.2,
      kind: 'equal',
      rateType: 'fixed',
    });
  }
  if (shape.business) {
    const firm = await owner.post('/bank/accounts', { name: 'Konto firmowe' });
    await owner.patch(`/bank/accounts/${firm.id}`, { balance: 28_400, balanceDate: TODAY });
    for (let back = 11; back >= 0; back--) {
      await owner.post('/bank/transactions', {
        accountId: firm.id,
        date: day(back, 8),
        amount: 14_500,
        description: 'Faktura klient',
      });
      await owner.post('/bank/transactions', {
        accountId: firm.id,
        date: day(back, 18),
        amount: -321.5,
        description: 'Biuro rachunkowe',
      });
    }
    const b = await owner.post('/businesses', {
      name: 'Usługi Przykład',
      accountId: firm.id,
      tax: 'lump',
      lumpRate: 8.5,
      zus: 'full',
      vat: 'monthly',
    });
    await owner.post(`/businesses/${b.id}/leases`, {
      name: 'Auto',
      lessor: 'Leasing Przykład',
      firstDue: `${year - 1}-03-15`,
      months: 36,
      installment: 1450,
      buyout: 9800,
    });
  }

  // Privacy inside the home: a child sees one balance, another adult does not see one account and one purchase.
  const accounts: { id: number; name: string }[] = await owner
    .get('/bank/accounts')
    .then((r) => r.items ?? r.accounts ?? r);
  for (const [i, p] of others.entries()) {
    const role = shape.people[i + 1]!.role;
    await owner.put('/household/visibility', {
      kind: 'bank',
      id: accounts[0]!.id,
      userId: p.id,
      level: role === 'child' ? 'balance' : 'full',
    });
    if (role !== 'child') {
      if (shape.people.length > 2)
        await owner.put('/household/visibility', {
          kind: 'bank',
          id: accounts[1]!.id,
          userId: p.id,
          level: 'hidden',
        });
      const [gift] = await list('EMPIK');
      if (gift) await owner.put(`/bank/transactions/${gift.id}/privacy`, { hiddenFrom: [p.id], until: null });
    }
  }

  for (const p of [owner, ...others]) {
    await p.post('/reminders', { title: 'Sprawdzić budżet', day: day(-1, 3) });
    await p.get('/badges');
  }
  await owner.patch('/profile', {
    nickname: `Dom ${label}`,
    crest: true,
    badges: true,
    homeBadges: true,
    streaks: true,
  });
  await owner.post('/profile/link');
  await owner.post('/feedback', {
    kind: 'idea',
    title: `Pomysł od ${label}`,
    body: 'Przydałby się widok tygodnia.',
    public: true,
  });
  await owner.post('/chat/consent');
  await owner.post('/chat/ask', { question: 'Jakie mamy salda kont?' });
  await owner.get('/dashboard');
  console.log(`${label}: ready`);
}

const S = [
  'AAA.PL',
  'BBB.PL',
  'CCC.PL',
  'DDD.PL',
  'EEE.PL',
  'FFF.PL',
  'ETFA.PL',
  'ETFB.PL',
  'VWCE.DE',
  'IWDA.UK',
  'AAPL.US',
  'MSFT.US',
  'KKK.US',
  'LLL.US',
  'EIMI.UK',
];
const shapes: Shape[] = [
  {
    label: 'solo',
    people: [{ name: 'Ola', role: 'owner' }],
    purchases: 62,
    symbols: S.slice(0, 10),
    loan: true,
    business: false,
  },
  {
    label: 'para',
    people: [
      { name: 'Ewa', role: 'owner' },
      { name: 'Jan', role: 'importer' },
    ],
    purchases: 70,
    symbols: S.slice(3, 13),
    loan: true,
    business: true,
  },
  {
    label: 'rodzina',
    people: [
      { name: 'Iga', role: 'owner' },
      { name: 'Adam', role: 'importer' },
      { name: 'Kuba', role: 'child' },
    ],
    purchases: 85,
    symbols: S.slice(5),
    loan: true,
    business: true,
  },
];
/** Makes the three homes in the app at `address`. */
export async function makeHomes(address: string) {
  base = address;
  for (const [i, s] of shapes.entries()) await home(s, i + 1);
}
