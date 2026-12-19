import { describe, expect, it } from 'vitest';
import { HELP, searchHelp } from './help';

describe('searchHelp', () => {
  it('gives every question for an empty query', () => {
    expect(searchHelp(HELP, '  ')).toHaveLength(HELP.length);
  });

  it('finds words in questions and answers without minding Polish letters or case', () => {
    expect(searchHelp(HELP, 'haslo do PDF').map((x) => x.q)).toEqual([
      'Gdzie wpisać hasło do PDF z potwierdzeniem?',
    ]);
    expect(searchHelp(HELP, 'FIFO').map((x) => x.q)).toEqual(['Jak policzyć PIT-38?']);
  });

  it('needs every word', () => {
    expect(searchHelp(HELP, 'koperta zebra')).toEqual([]);
  });
});
