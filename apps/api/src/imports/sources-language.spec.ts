import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { INTEGRATIONS } from '@openfiorino/integrations';
import { describe, expect, it } from 'vitest';
import { kindOfBank } from '../bank/bank-categories.js';
import { parseIntegrated } from '../bank/parsers/integration.js';
import { inLanguage, type Language } from '../i18n/texts.js';
import { BrokerFormatError, RawFile } from './adapters/adapter.js';
import { adaptersById } from './adapters/index.js';
import { sources } from './sources.js';

const ROOT = join(import.meta.dirname, '../../../../integrations');
const texts = (lang: Language) =>
  Object.fromEntries(
    INTEGRATIONS.flatMap((i) =>
      i.kinds.map((k) => {
        const { name, brings, steps, looks } = i.texts[lang].kinds[k.id]!;
        return [`${i.id}:${k.id}`, { source: i.texts[lang].name, name, brings, steps, looks }];
      }),
    ),
  );
const shown = () =>
  Object.fromEntries(
    sources().flatMap((s) =>
      s.kinds
        .filter((k) => k.id.includes(':'))
        .map((k) => [
          k.id,
          { source: s.name, name: k.name, brings: k.brings, steps: k.steps, looks: k.looks },
        ]),
    ),
  );
const pause = () => new Promise((done) => setTimeout(done, 1));

describe('sources in a language', () => {
  it.each(['pl', 'en'] as const)('gives the texts of %s.json for every integration and kind', (lang) => {
    expect(inLanguage(lang, shown)).toEqual(texts(lang));
  });

  it('keeps each of parallel requests in its own language', async () => {
    const run = (lang: Language) =>
      inLanguage(lang, async () => {
        await pause();
        const first = shown();
        await pause();
        return [first, shown()];
      });
    const [pl, en] = await Promise.all([run('pl'), run('en')]);
    expect(pl).toEqual([texts('pl'), texts('pl')]);
    expect(en).toEqual([texts('en'), texts('en')]);
  });
});

describe('errors of an import in English', () => {
  const bossa = adaptersById('bossa:financial')[0]!;
  const steps = INTEGRATIONS.find((i) => i.id === 'bossa')!.texts.en.kinds.financial!.steps.join(' ');
  const csv = (text: string) => new RawFile('history.csv', new TextEncoder().encode(text));
  const message = (f: RawFile) => {
    try {
      inLanguage('en', () => bossa.read(f));
    } catch (e) {
      expect(e).toBeInstanceOf(BrokerFormatError);
      return (e as Error).message;
    }
    throw new Error('the file was read');
  };

  it('says a file of the right layout is empty', () => {
    expect(message(csv('data;tytuł operacji;szczegóły;kwota\n;;;\n'))).toBe(
      'The file “Financial history” has the right layout but contains no transactions.',
    );
  });

  it('says how to get the right file, with English steps', () => {
    expect(message(csv('a;b;c\n1;2;3\n'))).toBe(
      `This doesn't look like “Financial history”. How to download the right file: ${steps}`,
    );
  });
});

describe('a bank file in each language', () => {
  it('saves the same bank name and categories', () => {
    const data = new Uint8Array(readFileSync(join(ROOT, 'mbank/examples/operations.csv')));
    const read = (lang: Language) =>
      inLanguage(lang, () =>
        parseIntegrated(data)!.map((s) => ({
          bank: s.bankName,
          kinds: s.rows.map((r) => r.bankCategory && kindOfBank(s.bankName, r.bankCategory, r.amount ?? 0)),
        })),
      );
    const pl = read('pl');
    expect(pl[0]!.bank).toBe('mBank');
    expect(pl.flatMap((s) => s.kinds).some(Boolean)).toBe(true);
    expect(read('en')).toEqual(pl);
  });
});
