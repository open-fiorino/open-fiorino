import { describe, expect, it } from 'vitest';
import { INTEGRATIONS, type Integration, textProblems } from './index.js';

describe('texts of integrations', () => {
  it.each(INTEGRATIONS.map((i) => [i.id, i] as const))(
    '%s has Polish and English texts',
    (_, integration) => {
      expect(textProblems(integration)).toEqual([]);
    },
  );

  it('fails for an integration without English texts', () => {
    const [first] = INTEGRATIONS;
    const { en: _, ...onlyPolish } = first!.texts;
    const broken = { ...first, texts: onlyPolish } as unknown as Integration;
    expect(textProblems(broken)).toEqual([`${first!.id}: no en.json`]);
  });

  it('fails for English with Polish outside the quoted words of the bank', () => {
    const [first] = INTEGRATIONS;
    const broken = { ...first!, texts: { ...first!.texts, en: { ...first!.texts.en, name: 'Bank Łódź' } } };
    expect(textProblems(broken)).toContain(`${first!.id}/en: Polish outside quotes`);
  });
});
