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

export const NAV: { heading?: string; items: NavItem[] }[] = [
  { items: [{ path: '/pulpit', label: 'Pulpit', icon: 'dashboard', phone: true }] },
  {
    heading: 'Budżet',
    items: [
      { path: '/transakcje', label: 'Transakcje', icon: 'receipt', phone: true, feature: 'saving' },
      { path: '/koperty', label: 'Koperty', icon: 'envelope', phone: true, feature: 'saving' },
      { path: '/rachunki', label: 'Rachunki', icon: 'receipt', feature: 'saving' },
      { path: '/oszczedzanie', label: 'Oszczędzanie', icon: 'scale', feature: 'saving' },
      { path: '/skarbonki', label: 'Skarbonki', icon: 'jar', feature: 'saving' },
    ],
  },
  {
    heading: 'Inwestowanie',
    items: [
      { path: '/inwestycje', label: 'Inwestycje', icon: 'chart', phone: true, feature: 'investing' },
      { path: '/operacje', label: 'Operacje', icon: 'list', feature: 'investing' },
      { path: '/podatki', label: 'Podatki', icon: 'receipt', feature: 'tax' },
    ],
  },
  {
    heading: 'Zobowiązania',
    items: [{ path: '/kredyty', label: 'Kredyty', icon: 'home', feature: 'loans' }],
  },
  {
    heading: 'Cały dom',
    items: [
      { path: '/raporty', label: 'Raporty', icon: 'bars', feature: 'reports' },
      { path: '/zapytaj', label: 'Zapytaj Bilans', icon: 'chat', feature: 'chat' },
      { path: '/firmy', label: 'Firmy', icon: 'briefcase', feature: 'business' },
    ],
  },
  {
    heading: 'Dane',
    items: [
      { path: '/import', label: 'Import', icon: 'import' },
      { path: '/domownicy', label: 'Domownicy', icon: 'users' },
      { path: '/ustawienia', label: 'Ustawienia', icon: 'settings' },
      { path: '/feedback', label: 'Feedback', icon: 'help', feature: 'feedback' },
    ],
  },
];

/** The pillar or add-on of the screen at `url`, e.g. `/kredyty/3` belongs to Kredyty. */
export function featureOf(url: string): FeatureId | undefined {
  const path = url.split(/[?#]/)[0] ?? '';
  return NAV.flatMap((g) => g.items).find((i) => path === i.path || path.startsWith(`${i.path}/`))?.feature;
}
