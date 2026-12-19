import type { FeatureId } from '../core/features';
import type { IconName } from '../ui';
import { tr } from '../core/i18n';

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  /** Shown in the bar at the bottom of a phone screen; the rest goes under "More". */
  phone?: boolean;
  /** The pillar or add-on the screen belongs to; without one it is always in the menu. */
  feature?: FeatureId;
  /** Screens of a section: they unfold under its entry when it is open; on a phone they are tabs. */
  tabs?: { path: string; label: string }[];
  /** The screens stand in the menu instead of the entry, as the pillar holds little else. */
  flat?: boolean;
  /** Query parameters kept while moving between the screens of the section. */
  keep?: string[];
}

/** Tabs of the sections, the first at the section's own address. */
export const BUDGET_TABS = [
  { path: '/budget', label: tr('shell.overview') },
  { path: '/budget/spending', label: tr('common.spending') },
  { path: '/budget/flow', label: tr('shell.flow') },
];
export const TRANSACTION_TABS = [
  { path: '/transactions', label: tr('common.list') },
  { path: '/transactions/accounts', label: tr('common.accounts') },
  { path: '/transactions/rules', label: tr('shell.rules') },
];
export const LOAN_TABS = [
  { path: '/loans', label: tr('common.list') },
  { path: '/loans/plan', label: tr('shell.payoffPlan') },
];
export const BILL_TABS = [
  { path: '/bills', label: tr('common.calendar') },
  { path: '/bills/regular', label: tr('common.regularPayments') },
  { path: '/bills/balance', label: tr('shell.balanceForecast') },
];
export const INVESTMENT_TABS = [
  { path: '/investments', label: tr('shell.overview') },
  { path: '/investments/assets', label: tr('shell.assets') },
  { path: '/investments/operations', label: tr('shell.operations') },
  { path: '/investments/results', label: tr('shell.results') },
  { path: '/investments/income', label: tr('investments.income') },
  { path: '/investments/costs', label: tr('investments.costsWord') },
  { path: '/investments/mix', label: tr('shell.mix') },
  { path: '/investments/accounts', label: tr('shell.brokerAccounts') },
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
      { path: '/dashboard', label: tr('shell.dashboard'), icon: 'dashboard', phone: true },
      { path: '/reports', label: tr('shell.reports'), icon: 'bars', feature: 'reports' },
      { path: '/ask', label: tr('shell.ask'), icon: 'chat', feature: 'chat' },
    ],
  },
  {
    heading: tr('shell.saving'),
    icon: 'envelope',
    pillar: 'saving',
    feature: 'saving',
    also: '/savings',
    settings: { path: '/settings/savings', label: tr('common.savingSettings'), icon: 'settings' },
    items: [
      {
        path: '/budget',
        label: tr('common.budget'),
        icon: 'bars',
        feature: 'saving',
        tabs: BUDGET_TABS,
        keep: ['month'],
      },
      { path: '/envelopes', label: tr('common.envelopes'), icon: 'envelope', phone: true, feature: 'saving' },
      {
        path: '/transactions',
        label: tr('common.transactions'),
        icon: 'list',
        phone: true,
        feature: 'saving',
        tabs: TRANSACTION_TABS,
      },
      { path: '/savings/jars', label: tr('common.jars'), icon: 'jar', feature: 'saving' },
    ],
  },
  {
    heading: tr('shell.investing'),
    icon: 'chart',
    pillar: 'investing',
    feature: 'investing',
    settings: { path: '/settings/investing', label: tr('common.investingSettings'), icon: 'settings' },
    items: [
      {
        path: '/investments',
        label: tr('common.investments'),
        icon: 'chart',
        phone: true,
        feature: 'investing',
        tabs: INVESTMENT_TABS,
        flat: true,
        keep: ['account', 'wrapper'],
      },
      { path: '/limits', label: tr('shell.limitsAndDates'), icon: 'bell', feature: 'tax' },
      { path: '/tax', label: tr('shell.taxes'), icon: 'receipt', feature: 'tax' },
    ],
  },
  {
    heading: tr('shell.debts'),
    icon: 'home',
    pillar: 'debts',
    feature: 'loans',
    settings: { path: '/settings/debts', label: tr('common.debtSettings'), icon: 'settings' },
    items: [
      { path: '/loans', label: tr('common.loans'), icon: 'home', feature: 'loans', tabs: LOAN_TABS },
      {
        path: '/bills',
        label: tr('bills.bills'),
        icon: 'receipt',
        feature: 'loans',
        tabs: BILL_TABS,
      },
      { path: '/businesses', label: tr('shell.businesses'), icon: 'briefcase', feature: 'business' },
    ],
  },
  {
    items: [
      { path: '/import', label: tr('shell.import'), icon: 'import' },
      { path: '/household', label: tr('shell.household'), icon: 'users' },
      { path: '/settings', label: tr('common.settings'), icon: 'settings' },
    ],
  },
];

/** The person's own account; its entry is the name at the bottom of the menu. */
export const ACCOUNT: NavItem = {
  path: '/settings/account',
  label: tr('settings.yourAccount'),
  icon: 'gear',
};
export const FEEDBACK: NavItem = { path: '/feedback', label: tr('common.feedback'), icon: 'help' };

export const at = (url: string, path: string) => {
  const here = url.split(/[?#]/)[0] ?? '';
  return here === path || here.startsWith(`${path}/`);
};

/** The entries as the menu shows them: a flat section gives its screens. */
export const entriesOf = (items: NavItem[]): NavItem[] =>
  items.flatMap((i) => (i.flat && i.tabs ? i.tabs.map((t) => ({ ...i, ...t, tabs: undefined })) : [i]));

/** The entry of the screen at `url`: the longest address that leads to it. */
export function currentOf(url: string, items: NavItem[]): string | null {
  const paths = items.flatMap((i) => [i.path, ...(i.tabs ?? []).map((t) => t.path)]);
  return paths.filter((p) => at(url, p)).sort((a, b) => b.length - a.length)[0] ?? null;
}

const groupOf = (url: string) =>
  NAV.find((g) => (g.settings && at(url, g.settings.path)) || (g.also && at(url, g.also))) ??
  NAV.find((g) => g.items.some((i) => at(url, i.path)));

/** The accent of the screen at `url`. */
export const pillarOf = (url: string) => groupOf(url)?.pillar ?? null;

/** The features the screen at `url` needs, the pillar first: `/businesses` needs debts and businesses. */
export function featuresOf(url: string): FeatureId[] {
  const group = groupOf(url);
  const own = group?.items.find((i) => at(url, i.path))?.feature;
  return [...new Set([group?.feature, own])].filter((f) => f !== undefined);
}
