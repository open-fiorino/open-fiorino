import { effect, inject, signal, type WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, type ParamMap, Router } from '@angular/router';

/**
 * Choices of a view kept in the address, so a refresh, the back button and a copied link lead to the same
 * picture. Values equal to the default stay out of the address. A change of a key in `push` adds a history
 * entry (the back button returns to it); other changes replace the current one. Call it while the component
 * is created.
 */
export function urlState<T extends Record<string, string>>(
  defaults: T,
  options: { push?: readonly (keyof T)[] } = {},
): WritableSignal<T> {
  const router = inject(Router);
  const route = inject(ActivatedRoute);
  const keys = Object.keys(defaults) as (keyof T & string)[];
  const read = (query: ParamMap) =>
    Object.fromEntries(keys.map((k) => [k, query.get(k) ?? defaults[k]])) as T;
  const same = (a: T, b: T) => keys.every((k) => a[k] === b[k]);
  let shown = read(route.snapshot.queryParamMap);
  const state = signal(shown, { equal: same });
  route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((query) => {
    shown = read(query);
    state.set(shown);
  });
  effect(() => {
    const now = state();
    if (same(now, shown)) return;
    const push = options.push?.some((k) => now[k] !== shown[k]) ?? false;
    shown = now;
    void router.navigate([], {
      relativeTo: route,
      queryParams: Object.fromEntries(keys.map((k) => [k, now[k] === defaults[k] ? null : now[k]])),
      queryParamsHandling: 'merge',
      replaceUrl: !push,
    });
  });
  return state;
}
