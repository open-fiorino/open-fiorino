import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import type { ReminderKind } from '../../core/reminders';
import { Dialog, Icon } from '../../ui';
import { ReminderOptions } from './reminder-options';

/** Larger settings with a screen of their own. */
const LINKS = {
  methods: { label: 'savings.methods', path: '/savings' },
  envelopes: { label: 'settings.envelopesAndShops', path: '/envelopes' },
} as const;

/** What a screen lets set once in a while, opened from its header: reminders and links to larger settings, never a form. */
@Component({
  selector: 'app-screen-settings',
  imports: [TranslocoPipe, Dialog, Icon, ReminderOptions, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'settings.ofScreen' | transloco: { screen: screen() }" [(open)]="open">
      @if (reminders().length) {
        <app-reminder-options [kinds]="reminders()" />
      }
      <ng-content />
      @if (shown().length) {
        <nav [attr.aria-label]="'settings.larger' | transloco">
          @for (l of shown(); track l.path) {
            <a [routerLink]="l.path">{{ l.label | transloco }}<ui-icon name="arrow" /></a>
          }
        </nav>
      }
    </ui-dialog>
  `,
  styles: `
    :host {
      display: contents;
    }
    nav {
      display: flex;
      flex-direction: column;
    }
    a {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 48px;
      border-top: 1px solid var(--line);
      color: inherit;
      font-weight: 500;
      text-decoration: none;
    }
    nav:first-child a:first-child {
      border-top: 0;
    }
    a:hover {
      text-decoration: underline;
    }
  `,
})
export class ScreenSettings {
  readonly screen = input.required<string>();
  readonly reminders = input<ReminderKind[]>([]);
  readonly links = input<(keyof typeof LINKS)[]>([]);
  protected readonly shown = computed(() => this.links().map((l) => LINKS[l]));
  readonly open = signal(false);
}
