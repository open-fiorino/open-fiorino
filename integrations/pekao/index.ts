import type { Integration } from '../kit/index.js';
import { account } from './account.js';
import { categories } from './categories.js';
import { loan } from './loan.js';
import en from './en.json' with { type: 'json' };
import pl from './pl.json' with { type: 'json' };

/** Bank Pekao: the history of an account and the history of a loan, each alone or both in any order. */
export const pekao: Integration = {
  id: 'pekao',
  broker: '',
  kinds: [account, loan],
  categories,
  texts: { pl, en },
};
