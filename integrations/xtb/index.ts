import type { Integration } from '../kit/index.js';
import { findCashTable, readCash } from './cash.js';
import en from './en.json' with { type: 'json' };
import pl from './pl.json' with { type: 'json' };

/** XTB: the account history exported from xStation. */
export const xtb: Integration = {
  id: 'xtb',
  broker: 'xtb',
  kinds: [
    {
      id: 'cash',
      accept: ['.xlsx', '.csv', '.mhtml', '.mht', '.html', '.htm'],
      target: 'broker',
      checked: { by: 'us', month: '2026-12' },
      detect(file) {
        if (!findCashTable(file.sheets)) return 0;
        return Object.keys(file.sheets).some((n) => /cash operations/i.test(n)) ? 1 : 0.6;
      },
      parse: readCash,
    },
  ],
  texts: { pl, en },
};
