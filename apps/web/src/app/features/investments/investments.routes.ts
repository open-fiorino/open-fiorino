import { inject } from '@angular/core';
import { type CanActivateFn, Router, type Routes } from '@angular/router';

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
        title: 'Inwestycje',
        canActivate: [oldShareAddress],
        loadComponent: () => import('./overview.page').then((m) => m.OverviewPage),
      },
      {
        path: 'assets',
        title: 'Aktywa',
        loadComponent: () => import('./assets.page').then((m) => m.AssetsPage),
      },
      {
        path: 'assets/:id',
        title: 'Walor',
        loadComponent: () => import('./asset.page').then((m) => m.AssetPage),
      },
      {
        path: 'operations',
        title: 'Operacje na rachunkach',
        loadComponent: () => import('./operations.page').then((m) => m.OperationsPage),
      },
      {
        path: 'results',
        title: 'Wyniki inwestycji',
        loadComponent: () => import('./results.page').then((m) => m.ResultsPage),
      },
      {
        path: 'dividends',
        title: 'Dywidendy',
        loadComponent: () => import('./dividends.page').then((m) => m.DividendsPage),
      },
      {
        path: 'mix',
        title: 'Skład portfela',
        loadComponent: () => import('./mix.page').then((m) => m.MixPage),
      },
      {
        path: 'accounts',
        title: 'Rachunki maklerskie',
        loadComponent: () => import('./accounts.page').then((m) => m.AccountsPage),
      },
    ],
  },
];
