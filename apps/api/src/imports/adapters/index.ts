import type { BrokerAdapter, RawFile } from './adapter.js';
import { bossa } from './bossa/index.js';
import { ibkr } from './ibkr/index.js';
import { xtb } from './xtb/index.js';

export const ADAPTERS: readonly BrokerAdapter[] = [xtb, bossa, ibkr];

export const adapterById = (id: string) => ADAPTERS.find((a) => a.id === id);

/**
 * Adapters that fit the file, best first. A tie at the top (or none) means the person has to choose.
 */
export function detect(file: RawFile): { adapter: BrokerAdapter; score: number }[] {
  return ADAPTERS.map((adapter) => ({ adapter, score: adapter.detect(file) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
}
