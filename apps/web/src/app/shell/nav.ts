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
}

export type Pillar = 'saving' | 'investing' | 'debts';

export interface NavGroup {
  heading?: string;
  /** Gives the group and its screens their accent. */
  pillar?: Pillar;
  items: NavItem[];
}

/** Overview, the three pillars, then what serves all of them. Feedback and the profile are always below. */
export const NAV: NavGroup[] = [
  {
    items: [
      { path: '/pulpit', label: 'Pulpit', icon: 'dashboard', phone: true },
      { path: '/raporty', label: 'Raporty', icon: 'bars', feature: 'reports' },
      { path: '/zapytaj', label: 'Zapytaj Bilans', icon: 'chat', feature: 'chat' },
    ],
  },
  {
    heading: 'Oszczędzanie',
    pillar: 'saving',
    items: [
      { path: '/koperty', label: 'Koperty', icon: 'envelope', phone: true, feature: 'saving' },
      { path: '/transakcje', label: 'Transakcje', icon: 'list', phone: true, feature: 'saving' },
      { path: '/skarbonki', label: 'Skarbonki', icon: 'jar', feature: 'saving' },
      { path: '/oszczedzanie', label: 'Metody oszczędzania', icon: 'scale', feature: 'saving' },
    ],
  },
  {
    heading: 'Inwestowanie',
    pillar: 'investing',
    items: [
      { path: '/inwestycje', label: 'Inwestycje', icon: 'chart', phone: true, feature: 'investing' },
      { path: '/operacje', label: 'Operacje', icon: 'list', feature: 'investing' },
      { path: '/podatki', label: 'Podatki', icon: 'receipt', feature: 'tax' },
    ],
  },
  {
    heading: 'Zobowiązania',
    pillar: 'debts',
    items: [
      { path: '/kredyty', label: 'Kredyty', icon: 'home', feature: 'loans' },
      { path: '/rachunki', label: 'Rachunki', icon: 'receipt', feature: 'saving' },
      { path: '/firmy', label: 'Firmy', icon: 'briefcase', feature: 'business' },
    ],
  },
  {
    items: [
      { path: '/import', label: 'Import', icon: 'import' },
      { path: '/domownicy', label: 'Domownicy', icon: 'users' },
      { path: '/ustawienia', label: 'Ustawienia', icon: 'settings' },
    ],
  },
];

export const FEEDBACK: NavItem = { path: '/feedback', label: 'Feedback', icon: 'help' };

export const at = (url: string, path: string) => {
  const here = url.split(/[?#]/)[0] ?? '';
  return here === path || here.startsWith(`${path}/`);
};

/** The accent of the screen at `url`. */
export const pillarOf = (url: string) =>
  NAV.find((g) => g.items.some((i) => at(url, i.path)))?.pillar ?? null;

/** The pillar or add-on of the screen at `url`, e.g. `/kredyty/3` belongs to Kredyty. */
export function featureOf(url: string): FeatureId | undefined {
  return NAV.flatMap((g) => g.items).find((i) => at(url, i.path))?.feature;
}
