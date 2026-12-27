import {
  currencyOf,
  type FileKind,
  findTable,
  nothing,
  type Parsed,
  parseNumber,
  type ReadFile,
  statement,
} from '../kit/index.js';

/** `516931******1234` or `*********1234`: the bank's cover over a card number, the whole title of a card payment. */
const MASKED_CARD = /^\d*[*xX.]{3,}\d{2,8}$/;
/** The cover earlier versions knew; they named such a payment by its kind and kept any other cover as its title. */
const EARLIER_CARD = /^\d{4,8}[*xX.]{3,}\d{2,4}$/;

const NEEDED = [
  'data ksiegowania',
  'nadawca/odbiorca',
  'rachunek zrodlowy',
  'rachunek docelowy',
  'tytulem',
  'kwota operacji',
];

/** Operations of an account, the newest first. The file has no balance. */
function parse(file: ReadFile): Parsed {
  const table = findTable(file, NEEDED);
  if (!table) return nothing();
  const out = statement();
  let own: string | null = null;
  let currency: string | null = null;
  for (const row of table.rows) {
    const { get } = row;
    // Below the operations a file may have a summary; an operation starts with its day.
    if (!/^\d/.test(get('data ksiegowania')) || !get('kwota operacji')) continue;
    const amount = parseNumber(get('kwota operacji'));
    const [mine, other] = amount < 0 ? ['zrodlowy', 'docelowy'] : ['docelowy', 'zrodlowy'];
    const [title, label] = [get('tytulem'), get('typ operacji')];
    const of = currencyOf(get('waluta'));
    const party = get('nadawca/odbiorca');
    const masked = MASKED_CARD.test(title);
    if (Number.isFinite(amount)) {
      own ??= get(`rachunek ${mine}`) || null;
      currency ??= of;
    }
    out.add(row, {
      date: get('data ksiegowania'),
      amount,
      currency: of,
      description: masked ? (party ? null : '') : title,
      ...(masked && party ? { formerly: EARLIER_CARD.test(title) ? label : title } : {}),
      label,
      party,
      other: get(`rachunek ${other}`),
      number: get('numer referencyjny'),
      category: get('kategoria'),
    });
  }
  return out.done({ number: own, currency });
}

export const account: FileKind = {
  id: 'account',
  target: 'bank',
  accept: ['.csv'],
  checked: { by: 'us', month: '2026-12' },
  detect: (file) => (findTable(file, NEEDED) ? 1 : 0),
  parse,
};
