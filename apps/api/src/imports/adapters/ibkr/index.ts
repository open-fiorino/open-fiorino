import type { BrokerAdapter } from '../adapter.js';
import { csvRows, isFlexCsvHeader, isFlexXml, parseFlex, readFlexCsv, readFlexXml } from './ibkr-parser.js';

export const ibkr: BrokerAdapter = {
  id: 'ibkr',
  broker: 'ibkr',
  name: 'Raport Flex Query z Interactive Brokers (XML lub CSV)',
  verified: false,
  hint: 'W Client Portal wybierz Performance & Reports → Flex Queries i utwórz Activity Flex Query z sekcjami Account Information, Trades (Executions), Cash Transactions i Corporate Actions. Ustaw okres od otwarcia rachunku, format XML albo CSV i datę yyyyMMdd, uruchom zapytanie i wgraj pobrany plik.',
  accept: '.xml,.csv',
  detect(file) {
    try {
      const text = file.text();
      if (isFlexXml(text)) return 1;
      return csvRows(text.slice(0, 20_000)).slice(0, 20).some(isFlexCsvHeader) ? 0.95 : 0;
    } catch {
      return 0;
    }
  },
  read(file) {
    const text = file.text();
    return parseFlex(isFlexXml(text) ? readFlexXml(text) : readFlexCsv(text));
  },
};
