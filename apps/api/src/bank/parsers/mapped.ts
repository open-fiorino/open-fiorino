import { tr } from '../../i18n/texts.js';
import {
  clean,
  type ColumnMapping,
  type Draft,
  finish,
  parseAmount,
  parseDate,
  type Statement,
} from './common.js';

/** A statement of any other bank, by the columns the person pointed at. */
export function parseMapped(grid: string[][], m: ColumnMapping): Statement {
  const cell = (r: string[], i?: number) => (i === undefined ? '' : clean(r[i]));
  const drafts: Draft[] = grid
    .slice(m.headerRows)
    .filter((r) => cell(r, m.date) || cell(r, m.amount))
    .map((r) => {
      const [amount, balance] = [cell(r, m.amount), cell(r, m.balance)];
      return {
        date: parseDate(cell(r, m.date), m.dateFormat),
        amount: amount ? parseAmount(amount, m.decimal) : 'empty',
        description: cell(r, m.description),
        counterparty: cell(r, m.counterparty),
        counterAccount: '',
        balance: balance ? parseAmount(balance, m.decimal) : null,
      };
    });
  return finish(
    {
      bank: 'custom',
      bankName: tr('bank.otherBank'),
      format: 'csv',
      account: null,
      label: '',
      currency: 'PLN',
    },
    drafts,
  );
}
