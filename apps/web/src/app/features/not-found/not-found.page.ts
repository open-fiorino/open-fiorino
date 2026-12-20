import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';
import { Button, Card, Empty } from '../../ui';

/** An address that leads nowhere. */
@Component({
  selector: 'app-not-found-page',
  imports: [Button, Card, Empty, Header, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <app-header [heading]="'core.notFound' | transloco" />
      <ui-card>
        <ui-empty
          scene="notFound"
          [heading]="'core.nothingHere' | transloco"
          [text]="'core.notFoundText' | transloco"
        >
          <a uiButton routerLink="/dashboard">{{ 'core.toDashboard' | transloco }}</a>
        </ui-empty>
      </ui-card>
    </div>
  `,
})
export class NotFoundPage {}
