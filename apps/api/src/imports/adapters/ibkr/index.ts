import type { BrokerAdapter } from '../adapter.js';
import { csvRows, isFlexCsvHeader, isFlexXml, parseFlex, readFlexCsv, readFlexXml } from './ibkr-parser.js';
import { tr } from '../../../i18n/texts.js';

export const ibkr: BrokerAdapter = {
  id: 'ibkr',
  integration: 'ibkr',
  broker: 'ibkr',
  get name() {
    return tr('imports.ibkrName');
  },
  kind: {
    id: 'flex',
    get name() {
      return tr('imports.ibkrKind');
    },
    get brings() {
      return tr('imports.ibkrBrings');
    },
    get steps() {
      return [
        tr('imports.ibkrStep1'),
        tr('imports.ibkrStep2'),
        tr('imports.ibkrStep3'),
        tr('imports.ibkrStep4'),
      ];
    },
    get looks() {
      return tr('imports.ibkrLooks');
    },
  },
  checked: null,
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
