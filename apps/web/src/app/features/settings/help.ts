import { plain } from '../../ui';
import { tr } from '../../core/i18n';

export interface Question {
  q: string;
  a: string;
  /** About a budget: left out while the household has none. */
  budget?: boolean;
}

/** Questions and answers of the help; they say what the app does today, so change them with it. */
export const HELP: Question[] = [
  {
    q: tr('settings.helpBankQ'),
    a: tr('settings.helpBankA'),
  },
  {
    q: tr('settings.helpImportQ'),
    a: tr('settings.helpImportA'),
  },
  {
    q: tr('settings.helpPdfQ'),
    a: tr('settings.helpPdfA'),
  },
  {
    q: tr('settings.helpEnvelopeQ'),
    a: tr('settings.helpEnvelopeA'),
    budget: true,
  },
  {
    q: tr('settings.helpOverPlanQ'),
    a: tr('settings.helpOverPlanA'),
    budget: true,
  },
  {
    q: tr('settings.helpGiftQ'),
    a: tr('settings.helpGiftA'),
  },
  {
    q: tr('settings.helpWhoSeesQ'),
    a: tr('settings.helpWhoSeesA'),
  },
  {
    q: tr('settings.helpRemindersQ'),
    a: tr('settings.helpRemindersA'),
  },
  {
    q: tr('settings.helpNoReminderQ'),
    a: tr('settings.helpNoReminderA'),
  },
  {
    q: tr('settings.helpAlertsQ'),
    a: tr('settings.helpAlertsA'),
  },
  {
    q: tr('settings.helpTaxQ'),
    a: tr('settings.helpTaxA'),
  },
  {
    q: tr('settings.helpTurnOffQ'),
    a: tr('settings.helpTurnOffA'),
  },
  {
    q: tr('settings.helpDataQ'),
    a: tr('settings.helpDataA'),
  },
  {
    q: tr('settings.helpTwoFactorQ'),
    a: tr('settings.helpTwoFactorA'),
  },
  {
    q: tr('settings.helpAgentQ'),
    a: tr('settings.helpAgentA'),
  },
];

/** Questions with every word of `query` in the question or the answer, without minding Polish letters. */
export function searchHelp(list: Question[], query: string): Question[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((x) => {
    const text = plain(`${x.q} ${x.a}`);
    return words.every((w) => text.includes(w));
  });
}
