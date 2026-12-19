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

  it('reads English sides, minutes without seconds, thousands and a missing fee or account', () => {
    const lines = xtbConfirmation({
      order: '555002',
      symbol: 'AAPL.US 2',
      side: 'Kupno',
      time: '31.12.2026 23:59',
      quantity: '1 000',
      price: '1,5',
      value: '1 500,00',
      currency: 'usd',
    }).filter((l) => !/^(Prowizja|Numer rachunku)/.test(l));
    const read = (side: string) =>
      parseXtbConfirmation(lines.map((l) => l.replace('Strona: Kupno', `Typ: ${side}`)).join('\r\n'));
    expect(read('BUY')).toEqual({
      account: null,
      currency: 'USD',
      currencyGuessed: false,
      wrapper: null,
      warnings: [],
      ops: [
        expect.objectContaining({
          type: 'buy',
          time: '2026-12-31T23:59:00',
          symbol: 'AAPL.US',
          quantity: 1000,
          price: 1.5,
          amount: -1500,
        }),
      ],
    });
    expect(read('Sell')?.ops[0]).toMatchObject({ type: 'sell', rawType: 'PDF: sprzedaż', amount: 1500 });
    expect(read('Wymiana')).toBeNull();
  });

  it('refuses a confirmation missing a field or with a field it cannot read', () => {
    const without = (label: string) =>
      parseXtbConfirmation(CONFIRMATION.filter((l) => !l.startsWith(label)).join('\n'));
    for (const label of ['Strona', 'Data wykonania', 'Wartość', 'Instrument', 'Numer zlecenia', 'Waluta']) {
      expect(without(label)).toBeNull();
    }
    const replaced = (from: string, to: string) =>
      parseXtbConfirmation(CONFIRMATION.join('\n').replace(from, to));
    expect(replaced('17.12.2026 10:14:03', '17.12.2026\t10:14:03')?.ops[0].time).toBe('2026-12-17T10:14:03');
    expect(replaced('Wolumen: 12', 'Wolumen: dwanaście')).toBeNull();
    expect(replaced('Wolumen: 12', 'Wolumen: 0')).toBeNull();
    expect(replaced('17.12.2026 10:14:03', '2026-12-17 10:14:03')).toBeNull();
    expect(replaced('17.12.2026 10:14:03', '31.02.2026 10:14:03')).toBeNull();
    expect(replaced('17.12.2026 10:14:03', '17.12.2026 24:00:00')).toBeNull();
    expect(replaced('XTB S.A.', 'Dom Maklerski')).toBeNull();
  });

  it('reads long lines without a colon in linear time', () => {
    const start = performance.now();
    const text = [...CONFIRMATION, '\u2003'.repeat(60_000) + 'x'].join('\n');
    expect(parseXtbConfirmation(text)?.ops[0]).toMatchObject({ type: 'buy', amount: -771.6 });
    expect(performance.now() - start).toBeLessThan(200);
  });
});
