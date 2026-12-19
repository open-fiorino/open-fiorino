import { describe, expect, it } from 'vitest';
import { likePatterns, stems } from './engine.js';

describe('stems', () => {
  it('keeps the first five letters of words longer than three', () => {
    expect(stems('Powiadom mnie, gdy zmieni się rata kredytu')).toEqual([
      'powia',
      'mnie',
      'zmien',
      'rata',
      'kredy',
    ]);
  });

  it('ignores case, punctuation and repeats', () => {
    expect(stems('Import PDF! import, IMPORT…')).toEqual(['impor']);
  });

  it('keeps Polish letters and digits', () => {
    expect(stems('Żółć w PIT-38 2026')).toEqual(['żółć', '2026']);
  });

  it('gives nothing for short words only', () => {
    expect(stems('a b co to')).toEqual([]);
  });

  it('stops at eight stems', () => {
    expect(stems('jeden dwaaa trzy cztery piec szesc siedem osiem dziewiec dziesiec')).toHaveLength(8);
  });
});

describe('likePatterns', () => {
  it('escapes wildcards', () => {
    expect(likePatterns(['50%_x', 'kredy'])).toEqual(['%50\\%\\_x%', '%kredy%']);
  });
});
