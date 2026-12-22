import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Auth } from '../core/auth';
import { Features } from '../core/features';
import { Avatar, Glass, Icon } from '../ui';
import { CREST } from './nav';

/** The signed-in person in the upper right corner of the band: the name, and behind it the account, the crest and signing out. */
@Component({
  selector: 'app-person-menu',
  imports: [Avatar, Glass, Icon, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      #opener
      type="button"
      uiGlass="dark"
      aria-haspopup="true"
      [attr.aria-expanded]="open()"
      [title]="auth.user()?.name ?? ''"
      (click)="toggle()"
    >
      <ui-avatar [name]="auth.user()?.name ?? ''" [tone]="tone()" [size]="32" />
      <span>{{ auth.user()?.name }}</span>
      <span class="visually-hidden">{{ 'shell.personMenu' | transloco }}</span>
      <ui-icon name="chevron" [size]="16" />
    </button>
    <div #menu popover="auto" (toggle)="open.set(menu.matches(':popover-open'))" (click)="close()">
      <p class="meta">{{ auth.user()?.email }}</p>
      <a routerLink="/settings/account"><ui-icon name="person" />{{ 'settings.yourAccount' | transloco }}</a>
      @if (features.uses(crest.method)) {
        <a [routerLink]="crest.path"><ui-icon [name]="crest.icon" />{{ crest.label }}</a>
      }
      <button type="button" (click)="auth.logout()">
        <ui-icon name="logout" />{{ 'shell.signOut' | transloco }}
      </button>
    </div>
  `,
  styles: `
    /* The line it stands in lets clicks through, itself it takes them. */
    button[uiGlass] {
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 8px;
      max-width: 210px;
      height: 38px;
      padding: 0 12px 0 3px;
      font-size: var(--type-m);
      font-weight: 500;
    }
    button[uiGlass]:hover {
      background: var(--glass-hover);
    }
    button[uiGlass]:focus-visible {
      outline-color: #fff;
    }
    button[uiGlass] > :not(span) {
      flex: none;
    }
    span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    [popover] {
      pointer-events: auto;
      position: fixed;
      inset: auto;
      min-width: 230px;
      max-width: 340px;
      margin: 0;
      padding: 6px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
      box-shadow: 0 8px 24px rgb(6 27 49 / 0.14);
      color: var(--text);
    }
    p {
      margin: 0;
      padding: 8px 12px;
      overflow-wrap: anywhere;
    }
    [popover] :is(a, button) {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      min-height: 44px;
      padding: 0 12px;
      border: 0;
      border-radius: var(--radius-s);
      background: none;
      color: inherit;
      font-size: var(--type-m);
      text-align: left;
      text-decoration: none;
    }
    [popover] :is(a, button):hover {
      background: var(--sunk);
    }
    [popover] ui-icon {
      color: var(--text-2);
    }
    @media (pointer: coarse) {
      button[uiGlass] {
        height: 44px;
      }
    }
  `,
})
export class PersonMenu {
  protected readonly auth = inject(Auth);
  protected readonly features = inject(Features);
  protected readonly crest = CREST;
  readonly tone = input(0);
  protected readonly open = signal(false);
  private readonly opener = viewChild.required<ElementRef<HTMLElement>>('opener');
  private readonly menu = viewChild.required<ElementRef<HTMLElement>>('menu');
  /** How much of the end of the band it takes, so the buttons of the screen stop before it. */
  readonly width = signal(0);

  constructor() {
    const size =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => this.width.set(this.opener().nativeElement.offsetWidth));
    inject(DestroyRef).onDestroy(() => size?.disconnect());
    afterNextRender(() => size?.observe(this.opener().nativeElement));
  }

  protected toggle() {
    const menu = this.menu().nativeElement;
    menu.togglePopover();
    if (!menu.matches(':popover-open')) return;
    const at = this.opener().nativeElement.getBoundingClientRect();
    menu.style.top = `${at.bottom + 6}px`;
    menu.style.right = `${document.documentElement.clientWidth - at.right}px`;
    menu.querySelector('a')?.focus();
  }

  protected close() {
    this.menu().nativeElement.hidePopover();
  }
}
