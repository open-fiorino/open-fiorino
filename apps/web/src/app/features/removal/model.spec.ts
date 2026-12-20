import { describe, expect, it } from 'vitest';
import { type Counts, type RemovableKind, removalTexts } from './model';

/** Numbers hold to their words with a space that does not break. */
const texts = (kind: RemovableKind, c?: Counts) => removalTexts(kind, c).map((t) => t.replace(/\s/g, ' '));

describe('removalTexts', () => {
  it('says what goes with a bank account and what loses its link', () => {
    expect(
      texts('bank', {
        transactions: 2,
        files: 1,
        payments: 5,
        transfers: 3,
        loans: 1,
        businesses: 1,
        others: true,
      }),
    ).toEqual([
      'Zniknie: 2 transakcje.',
      'Zniknie: 1 wgrany plik.',
      'Zniknie: 5 stałych płatności.',
      'Na tym koncie mogą być też zakupy, których nie widzisz. Znikną razem z nim.',
      'Zmienią się budżet, koperty, raporty i oszczędności.',
      'Przelewy własne z tym kontem staną się zwykłymi wydatkami lub wpływami na innych kontach. Liczba: 3.',
      'Raty kredytów płacone z tego konta stracą powiązanie z transakcjami.',
      'Firma z tym kontem zostanie, ale bez konta.',
    ]);
  });

  it('says only what is there, also before the counts are known', () => {
    expect(texts('bank')).toEqual(['Zmienią się budżet, koperty, raporty i oszczędności.']);
    expect(texts('broker', { operations: 1, files: 2 })).toEqual([
      'Zniknie: 1 operacja.',
      'Zniknie: 2 wgrane pliki.',
      'Zmienią się wartość portfela, wyniki, wykresy, dochód pasywny, koszty i podatki.',
    ]);
    expect(texts('broker', { files: 0 })).toHaveLength(1);
    expect(texts('loan')).toHaveLength(2);
    expect(texts('loan', { installments: 4 })[1]).toBe(
      'Raty wskazane przez Ciebie stracą powiązanie z transakcjami.',
    );
  });
});
