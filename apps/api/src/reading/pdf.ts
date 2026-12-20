import { inChild, LIMITS, type Limits } from './child.js';

export type PdfText =
  | { kind: 'text'; text: string }
  | { kind: 'locked'; tried: number }
  | { kind: 'unreadable' }
  | { kind: 'too-big' }
  | { kind: 'too-slow' };

export interface PdfJob {
  data: Uint8Array;
  passwords: string[];
}

export const PDF_LIMITS: Limits = { ms: LIMITS.ms, memoryBytes: 256 * 1024 * 1024 };
const WORKER = new URL(
  import.meta.url.endsWith('.ts') ? './pdf-worker.ts' : './pdf-worker.js',
  import.meta.url,
);

/** Text of a PDF, opened with the first password that fits; `locked` when none does. */
export async function readPdf(data: Uint8Array, passwords: string[], limits = PDF_LIMITS): Promise<PdfText> {
  const r = await inChild<PdfText>(WORKER, { data, passwords } satisfies PdfJob, limits);
  if (r.kind === 'done') return r.value;
  return { kind: r.kind === 'failed' ? 'unreadable' : r.kind };
}
