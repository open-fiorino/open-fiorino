import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  contentChildren,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, type Params, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { filter, map } from 'rxjs';
import { Glass, Icon } from '../ui';
import { HeaderAction } from './header-action';
import { ShellNotices } from './notices';
import { Phone } from './phone';
import { keptFrom, levelsAbove } from './path';

/** One view of a screen: an address of its own, or the same one with `query`. */
export interface View {
  path: string;
  label: string;
  query?: Params;
}

/**
 * The header of every screen: a neon band with the levels above, the title and one main action, and below them the
 * views. Other content (pickers of a month, an account or a currency) stands in a row under the band. On a computer the
 * band has one height, runs over the menu too and stays while the page scrolls; on a phone only the views stay.
 */
@Component({
  selector: 'app-header',
  imports: [Glass, Icon, NgTemplateOutlet, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header #band [class.views]="shown().length">
      <div class="top">
        <div class="who">
          @if (levels().length) {
            <nav class="path" [attr.aria-label]="'shell.path' | transloco">
              @for (l of levels(); track l.label) {
                @if (phone.on() && l.pillar) {
                  <button type="button" aria-haspopup="dialog" (click)="phone.sheet.set(l.pillar)">
                    {{ l.label }}<ui-icon name="chevron" [size]="14" />
                  </button>
                } @else if (l.path) {
                  <a [routerLink]="l.path" [queryParams]="kept()">{{ l.label }}</a>
                } @else {
                  <span>{{ l.label }}</span>
                }
                @if (!$last) {
                  <i aria-hidden="true">/</i>
                }
              }
            </nav>
          } @else if (over()) {
            <span class="path">{{ over() }}</span>
          }
          <h1 [title]="heading()">{{ heading() }}</h1>
        </div>
        <div class="acts">
          @if (more().length > 1) {
            <button
              #menuButton
              type="button"
              class="round"
              uiGlass="dark"
              aria-haspopup="true"
              [attr.aria-expanded]="open()"
              [attr.aria-label]="'shell.moreActions' | transloco"
              [title]="'shell.moreActions' | transloco"
              (click)="toggle()"
            >
              <ui-icon name="more" />
            </button>
          }
          <div
            #menu
            class="more"
            [attr.popover]="more().length > 1 ? 'auto' : null"
            (toggle)="open.set(menu.matches(':popover-open'))"
            (click)="close()"
          >
            <ng-content select="[appMore]" />
          </div>
          <ng-content select="[appMain]" />
        </div>
      </div>
      @if (shown().length) {
        <nav
          class="strip"
          uiGlass="dark"
          [attr.aria-label]="'shell.viewsOf' | transloco: { screen: heading() }"
        >
          <div #list (scroll)="fade()">
            @for (v of shown(); track v.label) {
              <a
                #link
                (focus)="reveal(link)"
                [routerLink]="v.path"
                [queryParams]="v.params"
                [class.on]="v.on"
                [attr.aria-current]="v.on ? 'page' : null"
                >{{ v.label }}</a
              >
            }
          </div>
        </nav>
      }
    </header>
    <ng-container [ngTemplateOutlet]="notices.template()" />
    <div class="under">
      @if (asOf()) {
        <p class="meta">{{ asOf() }}</p>
      }
      <ng-content />
    </div>
  `,
  styleUrl: './header.css',
})
export class Header {
  readonly heading = input.required<string>();
  /** A few words above the title of a screen without levels above it, such as today's date. */
  readonly over = input('');
  /** The day of the data, only when they are older than today. */
  readonly asOf = input('');
  /** Up to four; one alone is no choice, so it does not show. */
  readonly views = input<View[]>([]);

  protected readonly phone = inject(Phone);
  protected readonly notices = inject(ShellNotices);
  private readonly router = inject(Router);
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  private readonly query = computed(() => this.router.parseUrl(this.url()).queryParams);
  protected readonly levels = computed(() => levelsAbove(this.url()));
  protected readonly kept = computed(() => keptFrom(this.url(), this.query()));
  protected readonly shown = computed(() => {
    const views = this.views();
    if (views.length < 2) return [];
    const here = this.url().split(/[?#]/)[0];
    const keys = [...new Set(views.flatMap((v) => Object.keys(v.query ?? {})))];
    return views.map((v) => ({
      ...v,
      params: { ...this.kept(), ...v.query },
      on: v.path === here && keys.every((k) => (this.query()[k] ?? '') === (v.query?.[k] ?? '')),
    }));
  });

  private readonly actions = contentChildren(HeaderAction, { descendants: true });
  protected readonly more = computed(() => this.actions().filter((a) => !a.main));
  protected readonly open = signal(false);
  private readonly band = viewChild.required<ElementRef<HTMLElement>>('band');
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');
  private readonly menu = viewChild.required<ElementRef<HTMLElement>>('menu');
  private readonly menuButton = viewChild<ElementRef<HTMLElement>>('menuButton');

  constructor() {
    const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.measure());
    inject(DestroyRef).onDestroy(() => size?.disconnect());
    afterNextRender(() => size?.observe(this.band().nativeElement));
    effect(() => this.more().forEach((a, _, all) => a.alone.set(all.length === 1)));
    // On a phone the open view may lie beyond the edge.
    afterRenderEffect(() => {
      this.shown();
      this.heading();
      const list = this.list()?.nativeElement;
      const on = list?.querySelector<HTMLElement>('.on');
      if (on) this.reveal(on);
      this.measure();
    });
  }

  /** On a phone the band sticks with its views only: the part above them goes past the edge. */
  private measure() {
    const band = this.band().nativeElement;
    const strip = this.list()?.nativeElement.parentElement;
    band.style.top = strip && this.phone.on() ? `${8 - strip.offsetTop}px` : '';
    // Two lines of a title fit over the views in smaller letters.
    const title = band.querySelector('h1')!;
    band.classList.remove('long');
    band.classList.toggle('long', title.offsetHeight > 1.5 * parseFloat(getComputedStyle(title).lineHeight));
    this.fade();
  }

  /** Browsers leave a link that got the focus half beyond the edge. */
  protected reveal(view: HTMLElement) {
    const list = this.list()!.nativeElement;
    list.scrollLeft = view.offsetLeft - (list.clientWidth - view.offsetWidth) / 2;
  }

  /** Soft edges say there is more to scroll to. */
  protected fade() {
    const l = this.list()?.nativeElement;
    l?.classList.toggle('more-left', l.scrollLeft > 4);
    l?.classList.toggle('more-right', l.scrollLeft + l.clientWidth < l.scrollWidth - 4);
  }

  protected toggle() {
    const menu = this.menu().nativeElement;
    menu.togglePopover();
    if (!menu.matches(':popover-open')) return;
    const at = this.menuButton()!.nativeElement.getBoundingClientRect();
    menu.style.top = `${at.bottom + 6}px`;
    menu.style.right = `${Math.max(8, document.documentElement.clientWidth - at.right)}px`;
    menu.querySelector<HTMLElement>('a, button')?.focus();
  }

  protected close() {
    const menu = this.menu().nativeElement;
    if (menu.popover && menu.matches(':popover-open')) menu.hidePopover();
  }
}
