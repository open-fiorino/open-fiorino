import type { Integration, IntegrationTexts } from './format.js';

const POLISH = /[ąćęłńóśźż]/i;
/** Words of the bank's site or file, quoted, and names of firms; they stay Polish in every language. */
const KEPT = /"[^"]*"|„[^”]*”|DM BOŚ/g;

/** What is wrong with the texts of an integration: a language missing or not matching its kinds. */
export function textProblems(integration: Integration): string[] {
  const { id, kinds } = integration;
  const texts: Partial<Record<string, IntegrationTexts>> = integration.texts;
  const problems: string[] = [];
  for (const lang of ['pl', 'en'] as const) {
    const t = texts[lang];
    if (!t) {
      problems.push(`${id}: no ${lang}.json`);
      continue;
    }
    if (!t.name) problems.push(`${id}/${lang}: no name`);
    for (const kind of kinds) {
      const k = t.kinds[kind.id];
      if (!k) problems.push(`${id}/${lang}: no texts for ${kind.id}`);
      else if (!k.name || !k.brings || !k.looks || !k.steps.length)
        problems.push(`${id}/${lang}: ${kind.id} has an empty text`);
      else if (k.steps.length !== texts.pl?.kinds[kind.id]?.steps.length)
        problems.push(`${id}/${lang}: ${kind.id} has another number of steps`);
    }
    for (const kind of Object.keys(t.kinds))
      if (!kinds.some((k) => k.id === kind)) problems.push(`${id}/${lang}: texts for no kind ${kind}`);
  }
  const en = texts.en;
  const strings = en
    ? [en.name, ...Object.values(en.kinds).flatMap((k) => [k.name, k.brings, k.looks, ...k.steps])]
    : [];
  if (strings.some((s) => POLISH.test(s.replace(KEPT, '')))) problems.push(`${id}/en: Polish outside quotes`);
  return problems;
}
