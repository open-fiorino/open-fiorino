import type { BrokerAdapter } from '../adapter.js';
import { fileRows } from '../mapped.js';
import { findBossaTable, parseBossa } from './bossa-parser.js';
import { tr } from '../../../i18n/texts.js';

export const bossa: BrokerAdapter = {
  id: 'bossa',
  broker: 'bossa',
  name: tr('imports.bossaName'),
  verified: true,
  hint: tr('imports.bossaHow'),
  accept: '.csv',
  detect(file) {
    try {
      const rows = fileRows(file);
      const table = findBossaTable(rows);
      if (!table) return 0;
      const deal = /rozliczenie transakcji|dm bo[sś]|dywidend|obligacji/i;
      if (table.words)
        return rows.slice(table.header).some((r) => deal.test(String(r[1] ?? ''))) ? 0.95 : 0.7;
      const named = /bossa|dm bo[sś]|his(pw|fin)/i.test(
        `${file.name} ${rows
          .slice(0, table.header)
          .map((r) => r.join(' '))
          .join(' ')}`,
      );
      return named || table.trades ? 0.9 : 0.7;
    } catch {
      return 0;
    }
  },
  read: (file) => parseBossa(fileRows(file), file.name),
};
