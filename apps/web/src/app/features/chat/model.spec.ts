import { describe, expect, it } from 'vitest';
import { paragraphs, period, sourceText, type Status, usageText } from './model';

describe('chat model', () => {
  it('splits an answer into lines', () => {
    expect(paragraphs('Raz\n\n  dwa \n')).toEqual(['Raz', 'dwa']);
  });

  it('describes the period and the count of a source', () => {
    const s = { label: 'Transakcje z banku', link: '/transakcje' };
    expect(period(s)).toBe('stan na dziś');
    expect(sourceText({ ...s, count: 2 })).toBe('cały okres · 2\u00a0transakcje');
    expect(period({ ...s, from: '2026-12-01', to: '2026-12-01' })).toBe('1 grudnia 2026');
    expect(period({ ...s, from: '2026-12-01' })).toBe('od 1 grudnia 2026');
    expect(sourceText({ ...s, from: '2026-12-01', to: '2026-12-31', count: 5 })).toBe(
      '1 grudnia 2026 – 31 grudnia 2026 · 5\u00a0transakcji',
    );
    expect(sourceText({ ...s, to: '2026-12-31', count: 1 })).toBe('do 31 grudnia 2026 · 1\u00a0transakcja');
  });

  it('says how many questions are left today', () => {
    const s: Status = { enabled: true, model: 'x', consent: true, perDay: 30, used: 28, maxQuestion: 500 };
    expect(usageText(s)).toBe('Na dziś zostało 2\u00a0pytania z 30.');
    expect(usageText({ ...s, used: 31 })).toBe('Na dziś zostało 0\u00a0pytań z 30.');
  });
});
