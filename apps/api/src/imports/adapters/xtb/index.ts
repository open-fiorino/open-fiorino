import type { BrokerAdapter } from '../adapter.js';
import { parseXtbConfirmation } from './confirmation.js';
import { findCashTable, parseXtb } from './xtb-parser.js';

export const xtb: BrokerAdapter = {
  id: 'xtb',
  broker: 'xtb',
  name: 'Historia rachunku z xStation (XTB)',
  verified: true,
  hint: 'W xStation na komputerze otwórz Historia, wybierz zakres od początku konta i kliknij Eksport do Excela. Potrzebny jest arkusz operacji gotówkowych („Cash Operations”). Dla IKE i IKZE wyeksportuj osobne pliki.',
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
