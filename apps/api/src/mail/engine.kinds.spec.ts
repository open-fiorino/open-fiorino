import { describe, expect, it } from 'vitest';
import { fileKind } from './engine.js';

describe('fileKind', () => {
  it('reads the extension before the type', () => {
    expect(fileKind('Wyciag.PDF', 'text/csv')).toBe('pdf');
    expect(fileKind('wyciag.mt940', 'application/pdf')).toBe('mt940');
    expect(fileKind('wyciag.940', '')).toBe('mt940');
    expect(fileKind('wyciag.txt', '')).toBe('mt940');
  });

  it('falls back to the type when the name says nothing', () => {
    expect(fileKind('wyciag', 'text/csv')).toBe('csv');
    expect(fileKind('wyciag.dat', 'application/pdf')).toBe('pdf');
    expect(fileKind('', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe('xlsx');
    expect(fileKind('wyciag.', '')).toBeNull();
  });
});
