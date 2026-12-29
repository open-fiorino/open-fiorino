import { type Checked, INTEGRATIONS } from '@openfiorino/integrations';
import { parseStatement, StatementFormatError } from '../bank/parsers/index.js';
import { brokerOf } from '../investments/brokers.js';
import { loanIn } from '../loans/history.js';
import { RawFile } from './adapters/adapter.js';
import { ADAPTERS, detect } from './adapters/index.js';
import { textsOf } from './adapters/integration.js';
import { locale } from '../i18n/texts.js';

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
    /** How to tell the right file. */
    looks: string;
    /** Who read the layout from a real file and when; null: it follows public descriptions. */
    checked: Checked | null;
  }[];
}

/** Banks and brokers in one list, by name: the import screen starts with it. */
export function sources(): Source[] {
  const brokers = new Map<string, Source>();
  for (const a of ADAPTERS) {
    const one = brokers.get(a.integration) ?? { id: a.integration, name: brokerOf(a.broker).name, kinds: [] };
    one.kinds.push({ ...a.kind, id: a.id, target: 'broker', checked: a.checked, accept: a.accept });
    brokers.set(a.integration, one);
  }
  const banks = INTEGRATIONS.filter((i) => i.kinds.some((k) => k.target !== 'broker')).map((i) => ({
    id: i.id,
    name: textsOf(i).name,
    kinds: i.kinds.map((k) => ({
      ...textsOf(i).kinds[k.id]!,
      id: `${i.id}:${k.id}`,
      target: k.target,
      accept: k.accept.join(','),
      checked: k.checked,
    })),
  }));
  return [...brokers.values(), ...banks].sort((a, b) => a.name.localeCompare(b.name, locale()));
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
