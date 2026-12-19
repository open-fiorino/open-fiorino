import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  input,
} from '@angular/core';
import { type Params, NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

export interface Tab {
  path: string;
  label: string;
}

/** Links between the screens of one section, on a phone only: a computer has them in the menu. `ui-segmented` switches what one screen shows. */
@Component({
  selector: 'ui-tabs',
  imports: [RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav [attr.aria-label]="label()">
      @for (t of tabs(); track t.path; let first = $first) {
        <a
          [routerLink]="t.path"
          [queryParams]="query()"
          routerLinkActive="on"
          [routerLinkActiveOptions]="first ? exact : inside"
          ariaCurrentWhenActive="page"
          >{{ t.label }}</a
        >
      }
    </nav>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      border-bottom: 1px solid var(--line);
    }
    nav {
      position: relative;
      display: flex;
      gap: 24px;
      overflow-x: auto;
      scrollbar-width: none;
    }
    a {
      flex: none;
      padding: 10px 0 12px;
      border-bottom: 2px solid transparent;
      color: var(--text-2);
      font-size: var(--type-m);
      font-weight: 500;
      text-decoration: none;
      white-space: nowrap;
    }
    a:hover {
      color: var(--text);
    }
    a.on {
      border-color: var(--accent);
      color: var(--text);
    }
    a:focus-visible {
      outline-offset: -2px;
    }
    @media (min-width: 961px) {
      :host {
        display: none;
      }
    }
    @media (max-width: 760px) {
      nav {
        gap: 20px;
      }
    }
  `,
})
export class Tabs {
  /** The first one is the section's own address. */
  readonly tabs = input.required<Tab[]>();
  readonly label = input.required<string>();
  /** Kept while moving between the tabs. */
  readonly query = input<Params>({});
  protected readonly exact = {
    paths: 'exact',
    queryParams: 'ignored',
    fragment: 'ignored',
    matrixParams: 'ignored',
  } as const;
  protected readonly inside = { ...this.exact, paths: 'subset' } as const;

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const router = inject(Router);
    const destroy = inject(DestroyRef);
    // On a phone the open tab may lie beyond the edge.
    const reveal = () => {
      const nav = host.firstElementChild!;
      const on = nav.querySelector<HTMLElement>('.on');
      if (on) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
    };
    afterNextRender(() => {
      requestAnimationFrame(reveal);
      router.events
        .pipe(
          filter((e) => e instanceof NavigationEnd),
          takeUntilDestroyed(destroy),
        )
        .subscribe(() => requestAnimationFrame(reveal));
    });
  }
}
