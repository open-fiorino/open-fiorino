import { describe, expect, it } from 'vitest';
import { everyWord, like } from './search.service.js';

describe('like', () => {
  it('finds the word anywhere and takes wildcards literally', () => {
    expect(like('kino')).toBe('%kino%');
    expect(like('50%_a\\b')).toBe('%50\\%\\_a\\\\b%');
  });
});

describe('everyWord', () => {
  it('needs each word in one of the columns', () => {
    expect(everyWord(['a', 'b'], 2, 3)).toBe('(a ILIKE $3 OR b ILIKE $3) AND (a ILIKE $4 OR b ILIKE $4)');
  });
});
