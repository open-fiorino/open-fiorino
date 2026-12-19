import { describe, expect, it } from 'vitest';
import { plural, problem, tr } from './texts.js';

describe('texts', () => {
  it('fills a text with values', () => {
    expect(tr('reports.title', { year: 2026 })).toBe('Raport 2026');
    expect(tr('mail.pdfRefused', { name: 'a.pdf' })).toBe(
      'a.pdf: PDF , więc go nie czytamy. Dopisz operacje ręcznie.',
    );
  });

  it('picks the form of a word that goes with a number', () => {
    expect([1, 3, 5, 12, 22].map((n) => plural(n, 'mail.operationCount'))).toEqual([
      '1 operację',
      '3 operacje',
      '5 operacji',
      '12 operacji',
      '22 operacje',
    ]);
  });

  it('gives an error a text and a code that stays the same in every language', () => {
    expect(problem('common.noLoan')).toEqual({
      message: 'Nie ma takiego kredytu.',
      code: 'common.noLoan',
    });
  });
});
