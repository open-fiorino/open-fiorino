import type { Routes } from '@angular/router';
import { signedIn, visitor } from './core/auth';

export const routes: Routes = [
  {
    path: 'logowanie',
    title: 'Logowanie',
    loadComponent: () => import('./features/auth/auth.page').then((m) => m.AuthPage),
  },
  {
    path: 'zaproszenie/:token',
    title: 'Zaproszenie',
    loadComponent: () => import('./features/auth/join.page').then((m) => m.JoinPage),
  },
  {
    path: 'witaj',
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
      { path: '', pathMatch: 'full', redirectTo: 'pulpit' },
      {
        path: 'pulpit',
        title: 'Pulpit',
        loadComponent: () => import('./features/dashboard/dashboard.page').then((m) => m.DashboardPage),
      },
      {
        path: 'inwestycje',
        title: 'Inwestycje',
        loadComponent: () => import('./features/investments/investments.page').then((m) => m.InvestmentsPage),
      },
      {
        path: 'operacje',
        title: 'Operacje na rachunkach',
        loadComponent: () => import('./features/operations/operations.page').then((m) => m.OperationsPage),
      },
      {
        path: 'podatki',
        title: 'PIT-38',
        loadComponent: () => import('./features/tax/tax.page').then((m) => m.TaxPage),
      },
      {
        path: 'raporty',
        title: 'Raporty',
        loadComponent: () => import('./features/reports/reports.page').then((m) => m.ReportsPage),
      },
      {
        path: 'zapytaj',
        title: 'Zapytaj Bilans',
        loadComponent: () => import('./features/chat/chat.page').then((m) => m.ChatPage),
      },
      {
        path: 'transakcje',
        title: 'Transakcje',
        loadComponent: () =>
          import('./features/transactions/transactions.page').then((m) => m.TransactionsPage),
      },
      {
        path: 'koperty',
        title: 'Koperty',
        loadComponent: () => import('./features/envelopes/envelopes.page').then((m) => m.EnvelopesPage),
      },
      {
        path: 'rachunki',
        title: 'Rachunki i płatności',
        loadComponent: () => import('./features/bills/bills.page').then((m) => m.BillsPage),
      },
      {
        path: 'firmy',
        title: 'Firmy',
        loadComponent: () => import('./features/business/business.page').then((m) => m.BusinessPage),
      },
      {
        path: 'import',
        title: 'Import',
        loadComponent: () => import('./features/import/import.page').then((m) => m.ImportPage),
      },
      {
        path: 'kredyty',
        title: 'Kredyty',
        loadComponent: () => import('./features/loans/loans.page').then((m) => m.LoansPage),
      },
      {
        path: 'kredyty/nowy',
        title: 'Dodaj kredyt',
        loadComponent: () => import('./features/loans/loan-form.page').then((m) => m.LoanFormPage),
      },
      {
        path: 'kredyty/:id/edytuj',
        title: 'Edytuj kredyt',
        loadComponent: () => import('./features/loans/loan-form.page').then((m) => m.LoanFormPage),
      },
      {
        path: 'kredyty/:id',
        title: 'Kredyt',
        loadComponent: () => import('./features/loans/loan.page').then((m) => m.LoanPage),
      },
      {
        path: 'ustawienia',
        title: 'Ustawienia',
        loadComponent: () => import('./features/settings/settings.page').then((m) => m.SettingsPage),
      },
      {
        path: 'ustawienia/oszczedzanie',
        title: 'Ustawienia Oszczędzania',
        data: { pillar: 'saving' },
        loadComponent: () =>
          import('./features/settings/pillar-settings.page').then((m) => m.PillarSettingsPage),
      },
      {
        path: 'ustawienia/inwestowanie',
        title: 'Ustawienia Inwestowania',
        data: { pillar: 'investing' },
        loadComponent: () =>
          import('./features/settings/pillar-settings.page').then((m) => m.PillarSettingsPage),
      },
      {
        path: 'ustawienia/zobowiazania',
        title: 'Ustawienia Zobowiązań',
        data: { pillar: 'loans' },
        loadComponent: () =>
          import('./features/settings/pillar-settings.page').then((m) => m.PillarSettingsPage),
      },
      { path: 'oszczedzanie', pathMatch: 'full', redirectTo: 'ustawienia/oszczedzanie' },
      {
        path: 'oszczedzanie/50-30-20',
        title: '50/30/20',
        loadComponent: () => import('./features/savings/split.page').then((m) => m.SplitPage),
      },
      {
        path: 'skarbonki',
        title: 'Skarbonki',
        loadComponent: () => import('./features/savings/jars.page').then((m) => m.JarsPage),
      },
      {
        path: 'domownicy',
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
  { path: '**', redirectTo: '' },
];
