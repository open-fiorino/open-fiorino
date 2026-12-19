import type { Integration } from '../kit/index.js';
import { findCashTable, readCash } from './cash.js';
import texts from './pl.json' with { type: 'json' };

/** XTB: the account history exported from xStation. */
export const xtb: Integration = {
  id: 'xtb',
  target: 'broker',
  broker: 'xtb',
  kinds: [
    {
      id: 'cash',
      accept: ['.xlsx', '.csv', '.mhtml', '.mht', '.html', '.htm'],
      verified: true,
      detect(file) {
        if (!findCashTable(file.sheets)) return 0;
        return Object.keys(file.sheets).some((n) => /cash operations/i.test(n)) ? 1 : 0.6;
      },
      parse: readCash,
    },
  ],
  texts,
};
