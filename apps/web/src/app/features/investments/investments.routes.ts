import { inject } from '@angular/core';
import { type CanActivateFn, Router, type Routes } from '@angular/router';

/** `?walor=12` was the address of one share before it had its own screen. */
const oldShareAddress: CanActivateFn = (route) => {
  const { walor, ...queryParams } = route.queryParams;
  return Number(walor) ? inject(Router).createUrlTree(['/inwestycje/aktywa', walor], { queryParams }) : true;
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
        path: 'aktywa',
        title: 'Aktywa',
        loadComponent: () => import('./assets.page').then((m) => m.AssetsPage),
      },
      {
        path: 'aktywa/:id',
        title: 'Walor',
        loadComponent: () => import('./asset.page').then((m) => m.AssetPage),
      },
      {
        path: 'operacje',
        title: 'Operacje na rachunkach',
        loadComponent: () => import('./operations.page').then((m) => m.OperationsPage),
      },
      {
        path: 'wyniki',
        title: 'Wyniki inwestycji',
        loadComponent: () => import('./results.page').then((m) => m.ResultsPage),
      },
      {
        path: 'dywidendy',
        title: 'Dywidendy',
        loadComponent: () => import('./dividends.page').then((m) => m.DividendsPage),
      },
      {
        path: 'sklad',
        title: 'Skład portfela',
        loadComponent: () => import('./mix.page').then((m) => m.MixPage),
      },
      {
        path: 'rachunki',
        title: 'Rachunki maklerskie',
        loadComponent: () => import('./accounts.page').then((m) => m.AccountsPage),
      },
    ],
  },
];
