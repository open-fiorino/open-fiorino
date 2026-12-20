import { describe, expect, it } from 'vitest';
import { type FileSource, formats, supported } from './broker-model';

const kind = (target: 'broker' | 'bank' | 'loan', accept: string): FileSource['kinds'][number] => ({
  id: `${target}-${accept}`,
  target,
  name: '',
  brings: '',
  steps: [],
  accept,
  looks: '',
  checked: null,
});

describe('what a bank or a broker gives', () => {
  it('names formats once, in the words of a person', () => {
    expect(formats('.xlsx,.csv')).toBe('Excel, CSV');
    expect(formats('.txt,.sta,.mt940')).toBe('MT940');
    expect(formats('.pdf')).toBe('.pdf');
  });

  it('says what is read from it and from which files', () => {
    const bank: FileSource = { id: 'b', name: 'Bank', kinds: [kind('bank', '.csv'), kind('loan', '.csv')] };
    expect(supported(bank)).toBe('konto, kredyt · CSV');
    expect(supported({ id: 'm', name: 'Makler', kinds: [kind('broker', '.xml,.csv')] })).toBe(
      'inwestycje · XML, CSV',
    );
    expect(supported({ id: 'x', name: 'X', kinds: [] })).toBe('');
  });
});
