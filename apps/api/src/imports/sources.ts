import { INTEGRATIONS } from '@bilans/integrations';
import { PLAIN_BANKS } from '../bank/parsers/banks.js';
import { parseStatement, StatementFormatError } from '../bank/parsers/index.js';
import { tr } from '../i18n/texts.js';
import { brokerOf } from '../investments/brokers.js';
import { loanIn } from '../loans/history.js';
import { RawFile } from './adapters/adapter.js';
import { ADAPTERS, detect } from './adapters/index.js';

export interface Source {
  id: string;
  name: string;
  kinds: {
    id: string;
    target: 'broker' | 'bank' | 'loan';
    name: string;
    brings: string;
    steps: string[];
    accept: string;
    verified: boolean;
  }[];
}

/** Banks and brokers in one list, by name: the import screen starts with it. */
export function sources(): Source[] {
  const brokers = new Map<string, Source>();
  for (const a of ADAPTERS) {
    const one = brokers.get(a.integration) ?? { id: a.integration, name: brokerOf(a.broker).name, kinds: [] };
    one.kinds.push({ ...a.kind, id: a.id, target: 'broker', verified: a.verified, accept: a.accept });
    brokers.set(a.integration, one);
  }
  const banks = INTEGRATIONS.filter((i) => i.kinds.some((k) => k.target !== 'broker')).map((i) => ({
    id: i.id,
    name: i.texts.name,
    kinds: i.kinds.map((k) => ({
      ...i.texts.kinds[k.id]!,
      id: `${i.id}:${k.id}`,
      target: k.target,
      accept: k.accept.join(','),
      verified: k.verified,
    })),
  }));
  const plain = PLAIN_BANKS.map((b): Source => ({
    ...b,
    kinds: [
      {
        id: `${b.id}:account`,
        target: 'bank',
        name: tr('imports.bankKind'),
        brings: tr('imports.bankBrings'),
        steps: [tr('imports.bankStep1'), tr('imports.bankStep2'), tr('imports.bankStep3')],
        accept: '.csv',
        verified: true,
      },
    ],
  }));
  return [...brokers.values(), ...banks, ...plain].sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}

/** Whether a bank or a broker wrote the file; null when neither is known. */
export function recognise(file: { name: string; data: Uint8Array }): 'bank' | 'broker' | null {
  if (loanIn(file)) return 'bank';
  try {
    parseStatement(file.data);
    return 'bank';
  } catch (e) {
    // A known layout without operations is still a statement: its import says what is wrong.
    if (!(e instanceof StatementFormatError)) throw e;
    if (!e.unknownLayout && file.data.length) return 'bank';
  }
  return detect(new RawFile(file.name, file.data)).length ? 'broker' : null;
}
