import { categories } from './categories.js';
import type { Integration } from '../kit/index.js';
import { operations } from './operations.js';
import en from './en.json' with { type: 'json' };
import pl from './pl.json' with { type: 'json' };
import { summary } from './summary.js';

/** mBank: the statement of one account, and the list of operations of all of them. */
export const mbank: Integration = {
  id: 'mbank',
  broker: '',
  kinds: [summary, operations],
  categories,
  texts: { pl, en },
};
