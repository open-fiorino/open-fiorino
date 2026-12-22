import { INTEGRATIONS } from '@openfiorino/integrations';
import type { BrokerAdapter, BrokerFile, RawFile } from './adapter.js';
import { ibkr } from './ibkr/index.js';
import { adapterOf } from './integration.js';
import { parseXtbConfirmation } from './xtb/confirmation.js';

export const ADAPTERS: readonly BrokerAdapter[] = [
  ...INTEGRATIONS.flatMap((i) => i.kinds.filter((k) => k.target === 'broker').map((k) => adapterOf(i, k))),
  ibkr,
];

/** By the kind of a file (`bossa:financial`) or by the broker's integration (`bossa`), all its kinds. */
export const adaptersById = (id: string) => ADAPTERS.filter((a) => a.id === id || a.integration === id);

/** Trade confirmations that brokers mail as PDF, read from its text; null: not this layout. */
export const CONFIRMATIONS: readonly {
  adapter: string;
  broker: string;
  read: (text: string) => BrokerFile | null;
}[] = [{ adapter: 'xtb', broker: 'xtb', read: parseXtbConfirmation }];

/**
 * Adapters that fit the file, best first. A tie at the top (or none) means the person has to choose.
 */
export function detect(file: RawFile, among = ADAPTERS): { adapter: BrokerAdapter; score: number }[] {
  return among
    .map((adapter) => ({ adapter, score: adapter.detect(file) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
}
