import type { BrokerAdapter } from '../adapter.js';
import { parseXtbConfirmation } from './confirmation.js';
import { findCashTable, parseXtb } from './xtb-parser.js';
import { tr } from '../../../i18n/texts.js';

export const xtb: BrokerAdapter = {
  id: 'xtb',
  broker: 'xtb',
  name: tr('imports.xtbName'),
  verified: true,
  hint: tr('imports.xtbHow'),
  accept: '.xlsx,.csv,.mhtml,.mht,.html,.htm',
  detect(file) {
    let sheets;
    try {
      sheets = file.sheets();
    } catch {
      return 0;
    }
    if (!findCashTable(sheets)) return 0;
    return Object.keys(sheets).some((n) => /cash operations/i.test(n)) ? 1 : 0.6;
  },
  read: (file) => parseXtb(file.sheets(), file.name),
  confirmation: parseXtbConfirmation,
};
