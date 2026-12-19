import { describe, expect, it } from 'vitest';
import { writePdf } from '../testing/pdf.js';
import { readPdf } from './pdf.js';

describe('readPdf', () => {
  it('reads text without a password', async () => {
    const r = await readPdf(writePdf(['Hello']), []);
    expect(r).toEqual({ kind: 'text', text: 'Hello' });
  });

  it('opens with the password that fits and waits when none does', async () => {
    const locked = writePdf(['Tajne'], 'pesel-1');
    expect(await readPdf(locked, [])).toEqual({ kind: 'locked', tried: 0 });
    expect(await readPdf(locked, ['zle'])).toEqual({ kind: 'locked', tried: 1 });
    expect(await readPdf(locked, ['zle', 'pesel-1'])).toEqual({ kind: 'text', text: 'Tajne' });
  });

  it('calls a broken file unreadable', async () => {
    expect(await readPdf(new TextEncoder().encode('not a pdf'), ['x'])).toEqual({ kind: 'unreadable' });
  });
});
