import { describe, expect, it } from 'vitest';
import { writePdf, xtbConfirmation } from '../testing/pdf.js';
import { parseXtbConfirmation, readPdf } from './pdf.js';

const CONFIRMATION = xtbConfirmation({
  order: '555001',
  symbol: 'PKN.PL',
  time: '17.12.2026 10:14:03',
  quantity: '12',
  price: '64,30',
  value: '771,60',
});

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

describe('parseXtbConfirmation', () => {
  it('reads the documented layout', async () => {
    const r = await readPdf(writePdf(CONFIRMATION), []);
    const parsed = parseXtbConfirmation(r.kind === 'text' ? r.text : '');
    expect(parsed).toMatchObject({ account: '1000001', currency: 'PLN', wrapper: null });
    expect(parsed?.ops).toEqual([
      {
        externalId: 'pdf-555001',
        type: 'buy',
        rawType: 'PDF: kupno',
        time: '2026-12-17T10:14:03',
        symbol: 'PKN.PL',
        name: null,
        quantity: 12,
        price: 64.3,
        amount: -771.6,
        comment: 'Potwierdzenie z maila, zlecenie 555001',
      },
    ]);
  });

  it('reads a sale with a fee', () => {
    const text = CONFIRMATION.map((l) =>
      l.replace('Kupno', 'Sprzedaż').replace('Prowizja: 0,00', 'Prowizja: 1,50'),
    ).join('\n');
    expect(parseXtbConfirmation(text)?.ops[0]).toMatchObject({ type: 'sell', amount: 770.1 });
  });

  it('refuses other documents and incomplete ones', () => {
    expect(parseXtbConfirmation('Zestawienie operacji za listopad\nDom Maklerski')).toBeNull();
    expect(parseXtbConfirmation(CONFIRMATION.filter((l) => !l.startsWith('Kurs')).join('\n'))).toBeNull();
    expect(parseXtbConfirmation(CONFIRMATION.join('\n').replace('PLN', 'zł'))).toBeNull();
  });
});
