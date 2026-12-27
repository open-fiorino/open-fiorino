import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';
import { Card, Icon } from '../../ui';
import { FeaturesCard } from './features-card';
import { RemindersCard } from './reminders-card';

/** Switches of the app; help, the own account and the connection of an agent have screens of their own. */
@Component({
  selector: 'app-settings-page',
  imports: [Card, FeaturesCard, Header, Icon, RemindersCard, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <app-header [heading]="'shell.appSettings' | transloco" />
      <app-features-card />
      <app-reminders-card />
      <ui-card>
        <ul class="rows">
          <li class="whole">
            <ui-icon name="person" />
            <a class="open" routerLink="/settings/account">{{ 'settings.yourAccount' | transloco }}</a>
            <ui-icon name="right" [size]="18" />
          </li>
          <li class="whole">
            <ui-icon name="help" />
            <a class="open" routerLink="/help">{{ 'settings.help' | transloco }}</a>
            <ui-icon name="right" [size]="18" />
          </li>
          <li class="whole">
            <ui-icon name="key" />
            <a class="open" routerLink="/ask" [queryParams]="{ view: 'mcp' }">{{
              'settings.agent' | transloco
            }}</a>
            <ui-icon name="right" [size]="18" />
          </li>
        </ul>
      </ui-card>
    </div>
  `,
  styles: `
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 14px 0;
      border-bottom: 1px solid var(--line);
    }
    li:last-child {
      border-bottom: 0;
    }
    .open.open {
      flex: 1;
      font-weight: 500;
    }
    ui-icon {
      flex: none;
      color: var(--text-2);
    }
  `,
})
export class SettingsPage {}
