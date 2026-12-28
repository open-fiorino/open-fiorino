import { inject } from '@angular/core';
import { type CanActivateFn, type Params, Router } from '@angular/router';

/** Addresses were Polish at first. Bookmarks and invitations still lead there. */
const PATHS: Record<string, string> = {
  logowanie: 'sign-in',
  zaproszenie: 'invite',
  welcome: 'welcome',
  witaj: 'welcome',
  pulpit: 'dashboard',
  inwestycje: 'investments',
  aktywa: 'assets',
  operacje: 'operations',
  wyniki: 'results',
  dywidendy: 'income',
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

/** Screens that went away or were joined with another. */
const GONE: Record<string, string> = {
  '/welcome': '/',
  '/bills/balance': '/bills',
  '/settings/savings': '/savings',
  '/settings/investing': '/investments/settings',
  '/settings/debts': '/loans/settings',
  '/budget/flow': '/budget',
  '/investments/mix': '/investments/assets?view=mix',
};

/** Where an unknown address leads: the same screen under its present name, otherwise to words that say so. */
export function currentAddress(path: readonly string[], query: Params): string {
  if (!path[0]) return '/';
  if (!Object.hasOwn(PATHS, path[0])) return '/not-found';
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
  const now = `/${at.join('/')}`;
  return `${GONE[now] ?? now}${params ? `${now in GONE && GONE[now]!.includes('?') ? '&' : '?'}${params}` : ''}`;
}

/** `/tax?limits=2027` was the address of the limits while they were under taxes. */
export const oldLimitsAddress: CanActivateFn = (route) => {
  const { limits } = route.queryParams;
  return limits ? inject(Router).createUrlTree(['/investments/accounts'], { queryParams: { limits } }) : true;
};

/** The window of the account that connects an own agent; `/ask` and `/settings#agent` led there before. */
export const AGENT_WINDOW = '/settings/account?open=agent';

/** Help and the connection of an agent were cards of the settings: `/settings?question=…`, `/settings#agent`. */
export const oldSettingsAddress: CanActivateFn = (route) => {
  const router = inject(Router);
  if (route.fragment === 'agent') return router.parseUrl(AGENT_WINDOW);
  const { question } = route.queryParams;
  return route.fragment === 'pomoc' || question
    ? router.createUrlTree(['/help'], { queryParams: question ? { question } : {} })
    : true;
};
