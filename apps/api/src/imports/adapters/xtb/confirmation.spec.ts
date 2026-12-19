import { describe, expect, it } from 'vitest';
import { writePdf, xtbConfirmation } from '../../../testing/pdf.js';
import { readPdf } from '../../../mail/pdf.js';
import { parseXtbConfirmation } from './confirmation.js';

const CONFIRMATION = xtbConfirmation({
  order: '555001',
  symbol: 'PKN.PL',
  time: '17.12.2026 10:14:03',
  quantity: '12',
  price: '64,30',
  value: '771,60',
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

  it('reads long lines without a colon in linear time', () => {
    const start = performance.now();
    const text = [...CONFIRMATION, '\u2003'.repeat(60_000) + 'x'].join('\n');
    expect(parseXtbConfirmation(text)?.ops[0]).toMatchObject({ type: 'buy', amount: -771.6 });
    expect(performance.now() - start).toBeLessThan(200);
  });
});
