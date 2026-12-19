import type { FeatureId } from '../core/features';
import type { IconName } from '../ui';

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  /** Shown in the bar at the bottom of a phone screen; the rest goes under "Więcej". */
  phone?: boolean;
  /** The pillar or add-on the screen belongs to; without one it is always in the menu. */
  feature?: FeatureId;
  /** Screens of a section that are its tabs, not entries of the menu; the search finds them. */
  tabs?: { path: string; label: string }[];
}

/** Tabs of the sections, the first at the section's own address. */
export const BUDGET_TABS = [
  { path: '/budget', label: 'Przegląd' },
  { path: '/budget/spending', label: 'Wydatki' },
  { path: '/budget/flow', label: 'Przepływy' },
];
export const TRANSACTION_TABS = [
  { path: '/transactions', label: 'Lista' },
  { path: '/transactions/accounts', label: 'Konta' },
  { path: '/transactions/rules', label: 'Reguły' },
];
export const LOAN_TABS = [
  { path: '/loans', label: 'Kredyty' },
  { path: '/loans/plan', label: 'Plan spłaty' },
];
export const BILL_TABS = [
  { path: '/bills', label: 'Kalendarz' },
  { path: '/bills/regular', label: 'Stałe płatności' },
  { path: '/bills/balance', label: 'Prognoza salda' },
];
export const INVESTMENT_TABS = [
  { path: '/investments', label: 'Przegląd' },
  { path: '/investments/assets', label: 'Aktywa' },
  { path: '/investments/operations', label: 'Operacje' },
  { path: '/investments/results', label: 'Wyniki' },
  { path: '/investments/dividends', label: 'Dywidendy' },
  { path: '/investments/mix', label: 'Skład' },
  { path: '/investments/accounts', label: 'Rachunki' },
];

/** Accents of the pillars in `styles.css`. */
export type Pillar = 'saving' | 'investing' | 'debts';

export interface NavGroup {
  items: NavItem[];
  /** One of the three pillars: its accent, the feature that switches the whole group and its settings. */
  heading?: string;
  icon?: IconName;
  pillar?: Pillar;
  feature?: FeatureId;
  settings?: NavItem;
  /** Address of screens that are not in the menu but belong here. */
  also?: string;
}

/** Overview, the three pillars, then what serves all of them. Feedback and the profile are always below. */
export const NAV: NavGroup[] = [
  {
    items: [
      { path: '/dashboard', label: 'Pulpit', icon: 'dashboard', phone: true },
      { path: '/reports', label: 'Raporty', icon: 'bars', feature: 'reports' },
      { path: '/ask', label: 'Zapytaj Bilans', icon: 'chat', feature: 'chat' },
    ],
  },
  {
    heading: 'Oszczędzanie',
    icon: 'envelope',
    pillar: 'saving',
    feature: 'saving',
    also: '/savings',
    settings: { path: '/settings/savings', label: 'Ustawienia Oszczędzania', icon: 'settings' },
    items: [
      { path: '/budget', label: 'Budżet', icon: 'bars', feature: 'saving', tabs: BUDGET_TABS },
      { path: '/envelopes', label: 'Koperty', icon: 'envelope', phone: true, feature: 'saving' },
      {
        path: '/transactions',
        label: 'Transakcje',
        icon: 'list',
        phone: true,
        feature: 'saving',
        tabs: TRANSACTION_TABS,
      },
      { path: '/savings/jars', label: 'Skarbonki', icon: 'jar', feature: 'saving' },
    ],
  },
  {
    heading: 'Inwestowanie',
    icon: 'chart',
    pillar: 'investing',
    feature: 'investing',
    settings: { path: '/settings/investing', label: 'Ustawienia Inwestowania', icon: 'settings' },
    items: [
      {
        path: '/investments',
        label: 'Inwestycje',
        icon: 'chart',
        phone: true,
        feature: 'investing',
        tabs: INVESTMENT_TABS,
      },
      { path: '/tax', label: 'Podatki', icon: 'receipt', feature: 'tax' },
    ],
  },
  {
    heading: 'Zobowiązania',
    icon: 'home',
    pillar: 'debts',
    feature: 'loans',
    settings: { path: '/settings/debts', label: 'Ustawienia Zobowiązań', icon: 'settings' },
    items: [
      { path: '/loans', label: 'Kredyty', icon: 'home', feature: 'loans', tabs: LOAN_TABS },
      { path: '/bills', label: 'Rachunki', icon: 'receipt', feature: 'loans', tabs: BILL_TABS },
      { path: '/businesses', label: 'Firmy', icon: 'briefcase', feature: 'business' },
    ],
  },
  {
    items: [
      { path: '/import', label: 'Import', icon: 'import' },
      { path: '/household', label: 'Domownicy', icon: 'users' },
      { path: '/settings', label: 'Ustawienia', icon: 'settings' },
    ],
  },
];

export const FEEDBACK: NavItem = { path: '/feedback', label: 'Feedback', icon: 'help' };

export const at = (url: string, path: string) => {
  const here = url.split(/[?#]/)[0] ?? '';
  return here === path || here.startsWith(`${path}/`);
};

const groupOf = (url: string) =>
  NAV.find((g) => (g.settings && at(url, g.settings.path)) || (g.also && at(url, g.also))) ??
  NAV.find((g) => g.items.some((i) => at(url, i.path)));

/** The accent of the screen at `url`. */
export const pillarOf = (url: string) => groupOf(url)?.pillar ?? null;

/** The features the screen at `url` needs, the pillar first: `/businesses` needs Zobowiązania and Firmy. */
export function featuresOf(url: string): FeatureId[] {
  const group = groupOf(url);
  const own = group?.items.find((i) => at(url, i.path))?.feature;
  return [...new Set([group?.feature, own])].filter((f) => f !== undefined);
}
