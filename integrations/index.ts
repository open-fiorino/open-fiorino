import { alior } from './alior/index.js';
import { bnp } from './bnp/index.js';
import { bossa } from './bossa/index.js';
import { erste } from './erste/index.js';
import { ing } from './ing/index.js';
import type { FileKind, Integration, ReadFile } from './kit/index.js';
import { mbank } from './mbank/index.js';
import { millennium } from './millennium/index.js';
import { pekao } from './pekao/index.js';
import { pko } from './pko/index.js';
import { revolut } from './revolut/index.js';
import { xtb } from './xtb/index.js';

export * from './kit/index.js';

/** Every integration of the app. A new one is a folder like `bossa/` and a line here. */
export const INTEGRATIONS: readonly Integration[] = [
  xtb,
  bossa,
  pekao,
  mbank,
  pko,
  ing,
  millennium,
  alior,
  erste,
  bnp,
  revolut,
];

/** Kinds of files that fit, the best first. A tie at the top means the person has to choose. */
export function detectKind(file: ReadFile): { integration: Integration; kind: FileKind; score: number }[] {
  return INTEGRATIONS.flatMap((integration) =>
    integration.kinds.map((kind) => ({ integration, kind, score: kind.detect(file) })),
  )
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
}
