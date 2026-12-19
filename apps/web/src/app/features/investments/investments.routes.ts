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
        title: tr('investments.asset'),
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
        path: 'dividends',
        title: tr('investments.dividends'),
        loadComponent: () => import('./dividends.page').then((m) => m.DividendsPage),
      },
      {
        path: 'mix',
        title: tr('investments.mixTitle'),
        loadComponent: () => import('./mix.page').then((m) => m.MixPage),
      },
      {
        path: 'accounts',
        title: tr('investments.accountsTitle'),
        loadComponent: () => import('./accounts.page').then((m) => m.AccountsPage),
      },
    ],
  },
];
