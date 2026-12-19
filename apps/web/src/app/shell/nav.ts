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
      { path: '/koperty', label: 'Koperty', icon: 'envelope' },
    ],
  },
  {
    heading: 'Inwestowanie',
    items: [
      { path: '/inwestycje', label: 'Inwestycje', icon: 'chart', phone: true },
      { path: '/operacje', label: 'Operacje', icon: 'list', phone: true },
    ],
  },
  {
    heading: 'Zobowiązania',
    items: [{ path: '/kredyty', label: 'Kredyty', icon: 'home' }],
  },
  {
    heading: 'Dane',
    items: [
      { path: '/import', label: 'Import', icon: 'import', phone: true },
      { path: '/ustawienia', label: 'Ustawienia', icon: 'settings', phone: true },
    ],
  },
];
