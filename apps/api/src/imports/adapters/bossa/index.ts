import type { BrokerAdapter } from '../adapter.js';
import { fileRows } from '../mapped.js';
import { findBossaTable, parseBossa } from './bossa-parser.js';

export const bossa: BrokerAdapter = {
  id: 'bossa',
  broker: 'bossa',
  name: 'Historia rachunku z Bossy (DM BOŚ)',
  verified: false,
  hint: 'Na bossa.pl zaloguj się do rachunku i wybierz Portfel → Historia finansowa. Ustaw zakres od otwarcia rachunku, zaznacz „Eksportuj do CSV” i kliknij Wykonaj. Sam eksport z Historii papierów ma tylko transakcje, bez dywidend i wpłat.',
  accept: '.csv',
  detect(file) {
    try {
      const rows = fileRows(file);
      const table = findBossaTable(rows);
      if (!table) return 0;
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
