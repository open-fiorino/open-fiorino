import type { IconName } from '../ui';

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  /** Shown in the bar at the bottom of a phone screen; the rest goes under "Więcej". */
  phone?: boolean;
}

export const NAV: { heading?: string; items: NavItem[] }[] = [
  { items: [{ path: '/pulpit', label: 'Pulpit', icon: 'dashboard', phone: true }] },
  {
    heading: 'Budżet',
    items: [
      { path: '/transakcje', label: 'Transakcje', icon: 'receipt', phone: true },
      { path: '/koperty', label: 'Koperty', icon: 'envelope', phone: true },
      { path: '/rachunki', label: 'Rachunki', icon: 'receipt' },
      { path: '/oszczedzanie', label: 'Oszczędzanie', icon: 'scale' },
      { path: '/skarbonki', label: 'Skarbonki', icon: 'jar' },
    ],
  },
  {
    heading: 'Inwestowanie',
    items: [
      { path: '/inwestycje', label: 'Inwestycje', icon: 'chart', phone: true },
      { path: '/operacje', label: 'Operacje', icon: 'list' },
      { path: '/podatki', label: 'Podatki', icon: 'receipt' },
    ],
  },
  {
    heading: 'Zobowiązania',
    items: [{ path: '/kredyty', label: 'Kredyty', icon: 'home' }],
  },
  {
    heading: 'Cały dom',
    items: [
      { path: '/raporty', label: 'Raporty', icon: 'bars' },
      { path: '/zapytaj', label: 'Zapytaj Bilans', icon: 'chat' },
      { path: '/firmy', label: 'Firmy', icon: 'briefcase' },
    ],
  },
  {
    heading: 'Dane',
    items: [
      { path: '/import', label: 'Import', icon: 'import' },
      { path: '/ustawienia', label: 'Ustawienia', icon: 'settings' },
      { path: '/feedback', label: 'Feedback', icon: 'help' },
    ],
  },
];
