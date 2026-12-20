import type { FeatureId, Method } from '../core/features';
import type { IconName } from '../ui';
import { tr } from '../core/i18n';

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  /** The pillar or add-on the screen belongs to; without one it is always in the menu. */
  feature?: FeatureId;
  /** A saving method the screen belongs to: in the menu only while the household uses it. */
  method?: Method;
  /** Views of the screen, switched in its header; the menu says nothing about them. */
  views?: { path: string; label: string }[];
  /** Query parameters kept while moving between its views, and between entries with the same list. */
  keep?: string[];
}

/** Views of the screens, the first at the screen's own address; at most four. */
export const BUDGET_VIEWS = [
  { path: '/budget', label: tr('common.month') },
  { path: '/budget/spending', label: tr('common.spending') },
];
export const TRANSACTION_VIEWS = [
  { path: '/transactions', label: tr('common.list') },
  { path: '/transactions/accounts', label: tr('common.accounts') },
];
export const LOAN_VIEWS = [
  { path: '/loans', label: tr('common.loans') },
  { path: '/loans/plan', label: tr('shell.payoffPlan') },
];
export const BILL_VIEWS = [
  { path: '/bills', label: tr('bills.next30Days') },
  { path: '/bills/regular', label: tr('common.regularPayments') },
];
/** Accounts picked in Investments show on every screen of theirs. */
const PICKS = ['account', 'wrapper'];
export const INVESTMENTS = [
  { path: '/investments', label: tr('shell.overview') },
  { path: '/investments/assets', label: tr('shell.assets') },
  { path: '/investments/operations', label: tr('shell.operations') },
  { path: '/investments/results', label: tr('shell.results') },
  { path: '/investments/income', label: tr('investments.income') },
  { path: '/investments/costs', label: tr('investments.costsWord') },
  { path: '/investments/accounts', label: tr('shell.accountsAndLimits') },
];

/** Accents of the pillars in `styles.css`. */
export type Pillar = 'saving' | 'investing' | 'debts';

export interface NavGroup {
  items: NavItem[];
  /** One of the three pillars: its accent and the feature that switches the whole group. */
  heading?: string;
  icon?: IconName;
  pillar?: Pillar;
  feature?: FeatureId;
  /** Address of screens that are not in the menu but belong here. */
  also?: string;
}

/** Overview, the three pillars, then what serves all of them. Feedback and the profile are always below. */
export const NAV: NavGroup[] = [
  {
    items: [
      { path: '/dashboard', label: tr('shell.dashboard'), icon: 'dashboard' },
      { path: '/reports', label: tr('shell.reports'), icon: 'bars', feature: 'reports', keep: ['year'] },
      { path: '/ask', label: tr('shell.ask'), icon: 'chat', feature: 'chat' },
    ],
  },
  {
    heading: tr('shell.saving'),
    icon: 'envelope',
    pillar: 'saving',
    feature: 'saving',
    also: '/savings',
    items: [
      {
        path: '/budget',
        label: tr('common.budget'),
        icon: 'bars',
        feature: 'saving',
        views: BUDGET_VIEWS,
        keep: ['month'],
      },
      {
        path: '/envelopes',
        label: tr('common.envelopes'),
        icon: 'envelope',
        feature: 'saving',
        method: 'envelopes',
      },
      { path: '/savings/50-30-20', label: '50/30/20', icon: 'scale', feature: 'saving', method: '503020' },
      {
        path: '/transactions',
        label: tr('common.transactions'),
        icon: 'list',
        feature: 'saving',
        views: TRANSACTION_VIEWS,
      },
      {
        path: '/bills',
        label: tr('bills.heading'),
        icon: 'receipt',
        feature: 'saving',
        views: BILL_VIEWS,
      },
      { path: '/savings/jars', label: tr('common.jars'), icon: 'jar', feature: 'saving', method: 'jars' },
    ],
  },
  {
    heading: tr('shell.investing'),
    icon: 'chart',
    pillar: 'investing',
    feature: 'investing',
    items: [
      ...INVESTMENTS.map((i) => ({
        ...i,
        icon: 'chart' as const,
        feature: 'investing' as const,
        keep: PICKS,
      })),
      { path: '/tax', label: tr('shell.taxes'), icon: 'receipt', feature: 'tax' },
    ],
  },
  {
    heading: tr('shell.debts'),
    icon: 'home',
    pillar: 'debts',
    feature: 'loans',
    items: [
      { path: '/loans', label: tr('common.loans'), icon: 'home', feature: 'loans', views: LOAN_VIEWS },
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

/** Screens set up rarely: outside the menu, opened from the settings of a screen, and found by the search. */
export const ASIDE: NavItem[] = [
  { path: '/savings', label: tr('savings.methods'), icon: 'scale', feature: 'saving' },
  { path: '/transactions/rules', label: tr('common.categoriesAndRules'), icon: 'filter', feature: 'saving' },
];

export const at = (url: string, path: string) => {
  const here = url.split(/[?#]/)[0] ?? '';
  return here === path || here.startsWith(`${path}/`);
};

/** The entry of the screen at `url`: the longest address that leads to it. */
export function currentOf(url: string, items: NavItem[]): string | null {
  return (
    items
      .map((i) => i.path)
      .filter((p) => at(url, p))
      .sort((a, b) => b.length - a.length)[0] ?? null
  );
}

export const groupOf = (url: string) =>
  NAV.find((g) => g.also && at(url, g.also)) ?? NAV.find((g) => g.items.some((i) => at(url, i.path)));

/** The accent of the screen at `url`. */
export const pillarOf = (url: string) => groupOf(url)?.pillar ?? null;

/** The features the screen at `url` needs, the pillar first: `/businesses` needs debts and businesses. */
export function featuresOf(url: string): FeatureId[] {
  const group = groupOf(url);
  const own = group?.items.find((i) => at(url, i.path))?.feature;
  return [...new Set([group?.feature, own])].filter((f) => f !== undefined);
}
