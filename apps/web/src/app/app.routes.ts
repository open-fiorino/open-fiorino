import type { Routes } from '@angular/router';
import { signedIn, visitor } from './core/auth';
import { currentAddress } from './core/old-address';

export const routes: Routes = [
  {
    path: 'sign-in',
    title: 'Logowanie',
    loadComponent: () => import('./features/auth/auth.page').then((m) => m.AuthPage),
  },
  {
    path: 'invite/:token',
    title: 'Zaproszenie',
    loadComponent: () => import('./features/auth/join.page').then((m) => m.JoinPage),
  },
  {
    path: 'welcome',
    title: 'Domowe finanse na własnym serwerze',
    canActivate: [visitor],
    loadComponent: () => import('./features/welcome/welcome.page').then((m) => m.WelcomePage),
  },
  {
    path: 'start',
    title: 'Pierwsze kroki',
    canActivate: [signedIn],
    loadComponent: () => import('./features/start/start.page').then((m) => m.StartPage),
  },
  {
    path: '',
    canActivate: [signedIn],
    loadComponent: () => import('./shell/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        title: 'Pulpit',
        loadComponent: () => import('./features/dashboard/dashboard.page').then((m) => m.DashboardPage),
      },
      {
        path: 'investments',
        title: 'Inwestycje',
        loadChildren: () => import('./features/investments/investments.routes').then((m) => m.routes),
      },
      { path: 'operations', pathMatch: 'full', redirectTo: 'investments/operations' },
      {
        path: 'tax',
        title: 'PIT-38',
        loadComponent: () => import('./features/tax/tax.page').then((m) => m.TaxPage),
      },
      {
        path: 'reports',
        title: 'Raporty',
        loadComponent: () => import('./features/reports/reports.page').then((m) => m.ReportsPage),
      },
      {
        path: 'ask',
        title: 'Zapytaj Bilans',
        loadComponent: () => import('./features/chat/chat.page').then((m) => m.ChatPage),
      },
      {
        path: 'budget',
        loadComponent: () => import('./features/budget/section').then((m) => m.BudgetSection),
        children: [
          {
            path: '',
            pathMatch: 'full',
            title: 'Budżet',
            loadComponent: () => import('./features/budget/overview.page').then((m) => m.BudgetOverviewPage),
          },
          {
            path: 'spending',
            title: 'Wydatki',
            loadComponent: () => import('./features/budget/spending.page').then((m) => m.SpendingPage),
          },
          {
            path: 'flow',
            title: 'Przepływy',
            loadComponent: () => import('./features/budget/flow.page').then((m) => m.FlowPage),
          },
        ],
      },
      {
        path: 'transactions/accounts',
        title: 'Konta bankowe',
        loadComponent: () => import('./features/transactions/accounts.page').then((m) => m.BankAccountsPage),
      },
      {
        path: 'transactions/rules',
        title: 'Reguły kategorii',
        loadComponent: () => import('./features/transactions/rules.page').then((m) => m.RulesPage),
      },
      {
        path: 'transactions',
        title: 'Transakcje',
        loadComponent: () =>
          import('./features/transactions/transactions.page').then((m) => m.TransactionsPage),
      },
      {
        path: 'envelopes',
        title: 'Koperty',
        loadComponent: () => import('./features/envelopes/envelopes.page').then((m) => m.EnvelopesPage),
      },
      {
        path: 'bills',
        title: 'Rachunki i płatności',
        loadComponent: () => import('./features/bills/section').then((m) => m.BillsSection),
        children: [
          {
            path: '',
            pathMatch: 'full',
            title: 'Rachunki i płatności',
            loadComponent: () => import('./features/bills/calendar.page').then((m) => m.CalendarPage),
          },
          {
            path: 'regular',
            title: 'Stałe płatności',
            loadComponent: () => import('./features/bills/regular.page').then((m) => m.RegularPage),
          },
          {
            path: 'balance',
            title: 'Prognoza salda',
            loadComponent: () => import('./features/bills/balance.page').then((m) => m.BalancePage),
          },
        ],
      },
      {
        path: 'businesses',
        title: 'Firmy',
        loadComponent: () => import('./features/business/business.page').then((m) => m.BusinessPage),
      },
      {
        path: 'import',
        title: 'Import',
        loadComponent: () => import('./features/import/import.page').then((m) => m.ImportPage),
      },
      {
        path: 'loans',
        title: 'Kredyty',
        loadComponent: () => import('./features/loans/loans.page').then((m) => m.LoansPage),
      },
      {
        path: 'loans/plan',
        title: 'Plan spłaty',
        loadComponent: () => import('./features/loans/payoff.page').then((m) => m.PayoffPage),
      },
      {
        path: 'loans/new',
        title: 'Dodaj kredyt',
        loadComponent: () => import('./features/loans/loan-form.page').then((m) => m.LoanFormPage),
      },
      {
        path: 'loans/:id/edit',
        title: 'Edytuj kredyt',
        loadComponent: () => import('./features/loans/loan-form.page').then((m) => m.LoanFormPage),
      },
      {
        path: 'loans/:id',
        title: 'Kredyt',
        loadComponent: () => import('./features/loans/loan.page').then((m) => m.LoanPage),
      },
      {
        path: 'settings',
        title: 'Ustawienia',
        loadComponent: () => import('./features/settings/settings.page').then((m) => m.SettingsPage),
      },
      {
        path: 'settings/savings',
        title: 'Ustawienia Oszczędzania',
        data: { pillar: 'saving' },
        loadComponent: () =>
          import('./features/settings/pillar-settings.page').then((m) => m.PillarSettingsPage),
      },
      {
        path: 'settings/investing',
        title: 'Ustawienia Inwestowania',
        data: { pillar: 'investing' },
        loadComponent: () =>
          import('./features/settings/pillar-settings.page').then((m) => m.PillarSettingsPage),
      },
      {
        path: 'settings/debts',
        title: 'Ustawienia Zobowiązań',
        data: { pillar: 'loans' },
        loadComponent: () =>
          import('./features/settings/pillar-settings.page').then((m) => m.PillarSettingsPage),
      },
      { path: 'savings', pathMatch: 'full', redirectTo: 'settings/savings' },
      {
        path: 'savings/50-30-20',
        title: '50/30/20',
        loadComponent: () => import('./features/savings/split.page').then((m) => m.SplitPage),
      },
      {
        path: 'savings/jars',
        title: 'Skarbonki',
        loadComponent: () => import('./features/savings/jars.page').then((m) => m.JarsPage),
      },
      {
        path: 'household',
        title: 'Domownicy i prywatność',
        loadComponent: () => import('./features/household/household.page').then((m) => m.HouseholdPage),
      },
      {
        path: 'feedback',
        title: 'Feedback',
        loadComponent: () => import('./features/feedback/feedback.page').then((m) => m.FeedbackPage),
      },
    ],
  },
  {
    path: '**',
    redirectTo: ({ url, queryParams }) =>
      currentAddress(
        url.map((s) => s.path),
        queryParams,
      ),
  },
];
