import { inject } from '@angular/core';
import { type CanActivateFn, Router, type Routes } from '@angular/router';
import { tr } from '../../core/i18n';

/** `?asset=12` was the address of one share before it had its own screen. */
const oldShareAddress: CanActivateFn = (route) => {
  const { asset, ...queryParams } = route.queryParams;
  return Number(asset) ? inject(Router).createUrlTree(['/investments/assets', asset], { queryParams }) : true;
};

export const routes: Routes = [
  {
    path: 'settings',
    pathMatch: 'full',
    title: tr('investments.settings'),
    loadComponent: () => import('./settings.page').then((m) => m.InvestingSettingsPage),
  },
  {
    path: '',
    loadComponent: () => import('./section').then((m) => m.InvestmentsSection),
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: tr('common.investments'),
        canActivate: [oldShareAddress],
        loadComponent: () => import('./overview.page').then((m) => m.OverviewPage),
      },
      {
        path: 'assets',
        title: tr('investments.assets'),
        loadComponent: () => import('./assets.page').then((m) => m.AssetsPage),
      },
      {
        path: 'assets/:id',
        title: tr('investments.assetScreen'),
        loadComponent: () => import('./asset.page').then((m) => m.AssetPage),
      },
      {
        path: 'operations',
        title: tr('investments.operationsTitle'),
        loadComponent: () => import('./operations.page').then((m) => m.OperationsPage),
      },
      {
        path: 'results',
        title: tr('investments.resultsTitle'),
        loadComponent: () => import('./results.page').then((m) => m.ResultsPage),
      },
      {
        path: 'income',
        title: tr('investments.income'),
        loadComponent: () => import('./income.page').then((m) => m.IncomePage),
      },
      // The address from before interest joined the dividends.
      { path: 'dividends', pathMatch: 'full', redirectTo: 'income' },
      {
        path: 'costs',
        title: tr('investments.costsWord'),
        loadComponent: () => import('./costs.page').then((m) => m.CostsPage),
      },
      // The mix was a screen of its own before it became a view of the assets.
      {
        path: 'mix',
        pathMatch: 'full',
        redirectTo: ({ queryParams }) =>
          inject(Router).createUrlTree(['/investments/assets'], {
            queryParams: { ...queryParams, view: 'mix' },
          }),
      },
      {
        path: 'accounts',
        title: tr('shell.accountsAndLimits'),
        loadComponent: () => import('./accounts.page').then((m) => m.AccountsPage),
      },
    ],
  },
];
