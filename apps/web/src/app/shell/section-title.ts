import { computed, inject, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { currentOf } from './nav';

/** Heading of a section's frame: the open screen by its name in the menu, the first by the section's own. */
export function sectionTitle(own: string, tabs: { path: string; label: string }[]): Signal<string> {
  const router = inject(Router);
  const url = toSignal(
    router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: router.url },
  );
  return computed(() => {
    const open = currentOf(url(), [{ path: tabs[0]!.path, label: own, icon: 'list', tabs }]);
    return tabs.slice(1).find((t) => t.path === open)?.label ?? own;
  });
}
