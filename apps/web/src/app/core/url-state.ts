import { effect, inject, signal, type WritableSignal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

/**
 * Choices of a view kept in the address, so a refresh, the back button and a copied link lead to the same
 * picture. Values equal to the default stay out of the address. Call it while the component is created.
 */
export function urlState<T extends Record<string, string>>(defaults: T): WritableSignal<T> {
  const router = inject(Router);
  const route = inject(ActivatedRoute);
  const query = route.snapshot.queryParamMap;
  const state = signal(
    Object.fromEntries(Object.entries(defaults).map(([k, v]) => [k, query.get(k) ?? v])) as T,
  );
  let first = true;
  effect(() => {
    const now = state();
    if (first) {
      first = false;
      return;
    }
    void router.navigate([], {
      relativeTo: route,
      queryParams: Object.fromEntries(Object.entries(now).map(([k, v]) => [k, v === defaults[k] ? null : v])),
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });
  return state;
}
