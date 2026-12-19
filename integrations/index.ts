import { bossa } from './bossa/index.js';
import type { FileKind, Integration, ReadFile } from './kit/index.js';
import { loanHistory } from './loan-history/index.js';
import { xtb } from './xtb/index.js';

export * from './kit/index.js';

/** Every integration of the app. A new one is a folder like `bossa/` and a line here. */
export const INTEGRATIONS: readonly Integration[] = [xtb, bossa, loanHistory];

/** Kinds of files that fit, the best first. A tie at the top means the person has to choose. */
export function detectKind(file: ReadFile): { integration: Integration; kind: FileKind; score: number }[] {
  return INTEGRATIONS.flatMap((integration) =>
    integration.kinds.map((kind) => ({ integration, kind, score: kind.detect(file) })),
  )
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
}
