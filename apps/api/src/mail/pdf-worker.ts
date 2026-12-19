import { extractText, getDocumentProxy } from 'unpdf';
import type { PdfJob, PdfText } from './pdf.js';

const NEED_PASSWORD = 1;
const MAX_PAGES = 20;

async function read(data: Uint8Array, passwords: string[]): Promise<PdfText> {
  for (const password of [undefined, ...passwords]) {
    try {
      const doc = await getDocumentProxy(new Uint8Array(data), password === undefined ? {} : { password });
      try {
        if (doc.numPages > MAX_PAGES) return { kind: 'unreadable' };
        const { text } = await extractText(doc, { mergePages: true });
        return { kind: 'text', text };
      } finally {
        await doc.loadingTask.destroy();
      }
    } catch (e) {
      if ((e as { name?: string }).name !== 'PasswordException') return { kind: 'unreadable' };
      if (password === undefined && (e as { code?: number }).code !== NEED_PASSWORD) {
        return { kind: 'unreadable' };
      }
    }
  }
  return { kind: 'locked', tried: passwords.length };
}

process.once('message', (job: PdfJob) => {
  void read(job.data, job.passwords)
    .catch((): PdfText => ({ kind: 'unreadable' }))
    .then((result) => process.send?.(result, () => process.exit(0)));
});
