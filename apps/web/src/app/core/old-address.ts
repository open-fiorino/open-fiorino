import { inject } from '@angular/core';
import { type CanActivateFn, type Params, Router } from '@angular/router';

/** Addresses were Polish at first. Bookmarks, invitations and links in saved chats still lead there. */
const PATHS: Record<string, string> = {
  logowanie: 'sign-in',
  zaproszenie: 'invite',
  witaj: 'welcome',
  pulpit: 'dashboard',
  inwestycje: 'investments',
  aktywa: 'assets',
  operacje: 'operations',
  wyniki: 'results',
  dywidendy: 'dividends',
  sklad: 'mix',
  podatki: 'tax',
  raporty: 'reports',
  zapytaj: 'ask',
  budzet: 'budget',
  wydatki: 'spending',
  przeplywy: 'flow',
  transakcje: 'transactions',
  konta: 'accounts',
  reguly: 'rules',
  koperty: 'envelopes',
  rachunki: 'bills',
  stale: 'regular',
  saldo: 'balance',
  firmy: 'businesses',
  kredyty: 'loans',
  nowy: 'new',
  edytuj: 'edit',
  ustawienia: 'settings',
  oszczedzanie: 'savings',
  inwestowanie: 'investing',
  zobowiazania: 'debts',
  skarbonki: 'savings/jars',
  domownicy: 'household',
};
const PARAMS: Record<string, string> = {
  widok: 'view',
  dostosuj: 'customize',
  firma: 'business',
  kwota: 'amount',
  kolejnosc: 'order',
  metoda: 'method',
  podglad: 'preview',
  pytanie: 'question',
  rok: 'year',
  limity: 'limits',
  sprzedane: 'sold',
  rozmowa: 'thread',
  rodzaj: 'kind',
  kolor: 'color',
  okres: 'range',
  od: 'from',
  do: 'to',
  dalej: 'next',
  konto: 'account',
  typ: 'wrapper',
  operacja: 'operation',
  miesiac: 'month',
  walor: 'asset',
  koperta: 'envelope',
};
const VALUES: Record<string, string> = {
  lista: 'list',
  mapa: 'map',
  wartosc: 'value',
  wynik: 'result',
  procent: 'percent',
  nazwa: 'name',
  harmonogram: 'schedule',
  nadplaty: 'overpayments',
  umowa: 'terms',
  wplywy: 'flow',
  kategorie: 'categories',
  kredyty: 'loans',
  rok: 'year',
  nowe: 'new',
};

/** Where an unknown address leads: the same screen under its present name, otherwise the start. */
export function currentAddress(path: readonly string[], query: Params): string {
  if (!path[0] || !Object.hasOwn(PATHS, path[0])) return '/';
  const at = path.map((p, i) =>
    p === 'rachunki' && i > 0 ? 'accounts' : Object.hasOwn(PATHS, p) ? PATHS[p] : encodeURIComponent(p),
  );
  const params = new URLSearchParams(
    Object.entries(query).map(([k, v]) => {
      const known = Object.hasOwn(PARAMS, k);
      const value = String(v);
      return [known ? PARAMS[k]! : k, known && Object.hasOwn(VALUES, value) ? VALUES[value]! : value];
    }),
  ).toString();
  return `/${at.join('/')}${params ? `?${params}` : ''}`;
}

/** `/tax?year=2024` was the address of PIT-38 while both parts were one screen. */
export const oldPitAddress: CanActivateFn = (route) => {
  const { year, limits } = route.queryParams;
  return year && !limits ? inject(Router).createUrlTree(['/tax/pit-38'], { queryParams: { year } }) : true;
};
