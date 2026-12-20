import type { Routes } from '@angular/router';
import { signedIn, visitor } from './core/auth';
import { currentAddress, oldLimitsAddress } from './core/old-address';
import { tr } from './core/i18n';

export const routes: Routes = [
  {
    path: 'sign-in',
    title: tr('app.signIn'),
    loadComponent: () => import('./features/auth/auth.page').then((m) => m.AuthPage),
  },
  {
    path: 'invite/:token',
    title: tr('app.invite'),
    loadComponent: () => import('./features/auth/join.page').then((m) => m.JoinPage),
  },
  {
    path: 'welcome',
    title: tr('app.welcome'),
    canActivate: [visitor],
    loadComponent: () => import('./features/welcome/welcome.page').then((m) => m.WelcomePage),
  },
  {
    path: 'start',
    title: tr('app.start'),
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
        title: tr('app.dashboard'),
        loadComponent: () => import('./features/dashboard/dashboard.page').then((m) => m.DashboardPage),
      },
      {
        path: 'investments',
        title: tr('common.investments'),
        loadChildren: () => import('./features/investments/investments.routes').then((m) => m.routes),
      },
      { path: 'operations', pathMatch: 'full', redirectTo: 'investments/operations' },
      {
        path: 'limits',
        title: tr('shell.limitsAndDates'),
        loadComponent: () => import('./features/tax/relief.page').then((m) => m.ReliefPage),
      },
      {
        path: 'tax',
        pathMatch: 'full',
        title: tr('shell.taxes'),
        canActivate: [oldLimitsAddress],
        loadComponent: () => import('./features/tax/tax.page').then((m) => m.TaxPage),
      },
      { path: 'tax/pit-38', pathMatch: 'full', redirectTo: 'tax' },
      {
        path: 'reports',
        title: tr('app.reports'),
        loadComponent: () => import('./features/reports/reports.page').then((m) => m.ReportsPage),
      },
      {
        path: 'ask',
        title: tr('app.ask'),
        loadComponent: () => import('./features/chat/chat.page').then((m) => m.ChatPage),
      },
      {
        path: 'budget',
        loadComponent: () => import('./features/budget/section').then((m) => m.BudgetSection),
        children: [
          {
            path: '',
            pathMatch: 'full',
            title: tr('common.budget'),
            loadComponent: () => import('./features/budget/overview.page').then((m) => m.BudgetOverviewPage),
          },
          {
            path: 'spending',
            title: tr('common.spending'),
            loadComponent: () => import('./features/budget/spending.page').then((m) => m.SpendingPage),
          },
          {
            path: 'flow',
            title: tr('app.flow'),
            loadComponent: () => import('./features/budget/flow.page').then((m) => m.FlowPage),
          },
        ],
      },
      {
        path: 'transactions/accounts',
        title: tr('app.bankAccounts'),
        loadComponent: () => import('./features/transactions/accounts.page').then((m) => m.BankAccountsPage),
      },
      {
        path: 'transactions/rules',
        title: tr('common.categoriesAndRules'),
        loadComponent: () => import('./features/transactions/rules.page').then((m) => m.RulesPage),
      },
      {
        path: 'transactions',
        title: tr('common.transactions'),
        loadComponent: () =>
          import('./features/transactions/transactions.page').then((m) => m.TransactionsPage),
      },
      {
        path: 'envelopes',
        title: tr('common.envelopes'),
        loadComponent: () => import('./features/envelopes/envelopes.page').then((m) => m.EnvelopesPage),
      },
      {
        path: 'bills',
        title: tr('app.bills'),
        loadComponent: () => import('./features/bills/section').then((m) => m.BillsSection),
        children: [
          {
            path: '',
            pathMatch: 'full',
            title: tr('app.bills'),
            loadComponent: () => import('./features/bills/calendar.page').then((m) => m.CalendarPage),
          },
          {
            path: 'regular',
            title: tr('common.regularPayments'),
            loadComponent: () => import('./features/bills/regular.page').then((m) => m.RegularPage),
          },
          {
            path: 'balance',
            title: tr('app.balanceForecast'),
            loadComponent: () => import('./features/bills/balance.page').then((m) => m.BalancePage),
          },
        ],
      },
      {
        path: 'businesses',
        title: tr('app.businesses'),
        loadComponent: () => import('./features/business/business.page').then((m) => m.BusinessPage),
      },
      {
        path: 'import',
        title: tr('app.import'),
        loadComponent: () => import('./features/import/import.page').then((m) => m.ImportPage),
      },
      {
        path: 'loans',
        title: tr('common.loans'),
        loadComponent: () => import('./features/loans/loans.page').then((m) => m.LoansPage),
      },
      {
        path: 'loans/plan',
        title: tr('app.payoffPlan'),
        loadComponent: () => import('./features/loans/payoff.page').then((m) => m.PayoffPage),
      },
      {
        path: 'loans/new',
        title: tr('common.addLoan'),
        loadComponent: () => import('./features/loans/loan-form.page').then((m) => m.LoanFormPage),
      },
      {
        path: 'loans/:id/edit',
        title: tr('app.editLoan'),
        loadComponent: () => import('./features/loans/loan-form.page').then((m) => m.LoanFormPage),
      },
      {
        path: 'loans/:id',
        title: tr('common.loan'),
        loadComponent: () => import('./features/loans/loan.page').then((m) => m.LoanPage),
      },
      {
        path: 'settings',
        title: tr('common.settings'),
        loadComponent: () => import('./features/settings/settings.page').then((m) => m.SettingsPage),
      },
      {
        path: 'settings/account',
        title: tr('settings.yourAccount'),
        loadComponent: () => import('./features/settings/account.page').then((m) => m.AccountPage),
      },
      {
        path: 'settings/savings',
        title: tr('common.savingSettings'),
        data: { pillar: 'saving' },
        loadComponent: () =>
          import('./features/settings/pillar-settings.page').then((m) => m.PillarSettingsPage),
      },
      {
        path: 'settings/investing',
        title: tr('common.investingSettings'),
        data: { pillar: 'investing' },
        loadComponent: () =>
          import('./features/settings/pillar-settings.page').then((m) => m.PillarSettingsPage),
      },
      {
        path: 'settings/debts',
        title: tr('common.debtSettings'),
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
        title: tr('common.jars'),
        loadComponent: () => import('./features/savings/jars.page').then((m) => m.JarsPage),
      },
      {
        path: 'household',
        title: tr('app.household'),
        loadComponent: () => import('./features/household/household.page').then((m) => m.HouseholdPage),
      },
      {
        path: 'feedback',
        title: tr('common.feedback'),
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
