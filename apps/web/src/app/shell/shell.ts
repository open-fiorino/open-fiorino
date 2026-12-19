import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Auth } from '../core/auth';
import { Button, Dialog, Icon } from '../ui';
import { NAV } from './nav';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon, Button, Dialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="skip" href="#tresc" (click)="$event.preventDefault(); main.focus()">Przejdź do treści</a>
    <nav class="side" aria-label="Główna nawigacja">
      <a class="brand" routerLink="/"><img src="favicon.svg" width="30" height="30" alt="" />Bilans</a>
      @for (g of nav; track g.heading) {
        <div class="group">
          @if (g.heading) {
            <span class="heading">{{ g.heading }}</span>
          }
          @for (i of g.items; track i.path) {
            <a [routerLink]="i.path" routerLinkActive="on" ariaCurrentWhenActive="page"
              ><ui-icon [name]="i.icon" />{{ i.label }}</a
            >
          }
        </div>
      }
      <div class="user">
        <span
          ><strong>{{ user()?.name }}</strong
          ><span class="meta" [title]="user()?.household ?? ''">{{ user()?.household }}</span></span
        >
        <button
          uiButton="icon"
          type="button"
          aria-label="Wyloguj się"
          title="Wyloguj się"
          (click)="auth.logout()"
        >
          <ui-icon name="logout" />
        </button>
      </div>
    </nav>
    <main #main id="tresc" tabindex="-1"><router-outlet /></main>
    <nav class="bar" aria-label="Nawigacja">
      @for (i of bar(); track i.path) {
        <a [routerLink]="i.path" routerLinkActive="on" ariaCurrentWhenActive="page"
          ><ui-icon [name]="i.icon" [size]="22" /><span>{{ i.label }}</span></a
        >
      }
      <button type="button" (click)="more.set(true)">
        <ui-icon name="more" [size]="22" /><span>Więcej</span>
      </button>
    </nav>
    <ui-dialog [heading]="user()?.household ?? 'Menu'" [(open)]="more">
      <div class="sheet">
        @for (i of rest(); track i.path) {
          <a [routerLink]="i.path" (click)="more.set(false)"><ui-icon [name]="i.icon" />{{ i.label }}</a>
        }
        <button type="button" (click)="more.set(false); auth.logout()">
          <ui-icon name="logout" />Wyloguj się
        </button>
      </div>
    </ui-dialog>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: 248px minmax(0, 1fr);
      min-height: 100dvh;
    }
    .skip {
      position: absolute;
      left: -999px;
    }
    .skip:focus {
      top: 8px;
      left: 8px;
      z-index: 10;
      padding: 8px 12px;
      background: var(--card);
    }
    .side {
      position: sticky;
      top: 0;
      display: flex;
      flex-direction: column;
      gap: 18px;
      height: 100dvh;
      padding: 22px 16px;
      overflow-y: auto;
      border-right: 1px solid var(--line);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 2px 10px 0;
      font-size: 1.375rem;
      font-weight: 700;
      text-decoration: none;
    }
    .group,
    .sheet {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .heading {
      padding: 0 12px 6px;
      color: var(--text-2);
      font-size: 0.875rem;
      font-weight: 600;
    }
    .group a,
    .sheet a,
    .sheet button {
      display: flex;
      align-items: center;
      gap: 14px;
      min-height: 44px;
      padding: 0 14px;
      border: 0;
      border-radius: 10px;
      background: none;
      color: var(--text-2);
      text-decoration: none;
    }
    .group a:hover,
    .sheet a:hover,
    .sheet button:hover {
      background: var(--sunk);
      color: var(--text);
    }
    .group a.on {
      background: var(--card);
      box-shadow: 0 0 0 1px var(--line);
      color: var(--text);
      font-weight: 600;
    }
    .user {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: auto;
      padding: 0 4px 0 12px;
    }
    .user button {
      flex: none;
    }
    .user > span > * {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .user > span {
      display: flex;
      flex-direction: column;
      min-width: 0;
      line-height: 1.3;
    }
    main {
      width: 100%;
      max-width: 1280px;
      margin: 0 auto;
      padding: 28px 36px 56px;
      outline: 0;
    }
    .bar {
      display: none;
    }
    @media (max-width: 960px) {
      :host {
        display: block;
      }
      .side {
        display: none;
      }
      main {
        padding: 20px 16px calc(104px + env(safe-area-inset-bottom));
      }
      .bar {
        position: fixed;
        right: 16px;
        bottom: calc(12px + env(safe-area-inset-bottom));
        left: 16px;
        z-index: 5;
        display: flex;
        max-width: 520px;
        margin: 0 auto;
        padding: 6px;
        border: 1px solid rgb(255 255 255 / 0.7);
        border-radius: 24px;
        background: rgb(255 255 255 / 0.72);
        box-shadow:
          0 8px 30px rgb(19 22 28 / 0.16),
          inset 0 1px 0 rgb(255 255 255 / 0.9);
        backdrop-filter: blur(18px) saturate(1.6);
      }
      .bar > * {
        display: flex;
        flex: 1 1 0;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 2px;
        min-width: 0;
        min-height: 50px;
        padding: 0 2px;
        border: 0;
        border-radius: 18px;
        background: none;
        color: var(--text-2);
        font-size: 0.75rem;
        text-decoration: none;
      }
      .bar > .on {
        background: rgb(19 22 28 / 0.08);
        color: var(--text);
        font-weight: 600;
      }
    }
  `,
})
export class Shell {
  protected readonly auth = inject(Auth);
  protected readonly user = this.auth.user;
  protected readonly nav = NAV;
  protected readonly more = signal(false);
  private readonly all = NAV.flatMap((g) => g.items);
  protected readonly bar = computed(() => this.all.filter((i) => i.phone).slice(0, 4));
  protected readonly rest = computed(() => this.all.filter((i) => !this.bar().includes(i)));
}
