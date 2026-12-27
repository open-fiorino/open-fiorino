import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { booleanAttribute, ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Button, Card, Empty, type SceneName } from '../ui';
import { errorText } from './api';
import { tr } from './i18n';

interface Said {
  scene: SceneName;
  heading: string;
  text: string;
  /** Whether asking again may help. */
  again: boolean;
}

/** What a screen says when its data did not come: no connection, no access, no such thing, or a fault. */
export function failureOf(e: unknown): Said {
  const status = e instanceof HttpErrorResponse ? e.status : 500;
  if (status === 0)
    return { scene: 'offline', heading: tr('core.offlineTitle'), text: tr('core.offlineText'), again: true };
  if (status === 403)
    return { scene: 'noAccess', heading: tr('core.noAccess'), text: tr('core.noAccessText'), again: false };
  if (status === 404)
    return { scene: 'notFound', heading: tr('core.notHere'), text: errorText(e), again: false };
  if (status < 500) return { scene: 'broken', heading: tr('core.broken'), text: errorText(e), again: true };
  return { scene: 'broken', heading: tr('core.broken'), text: tr('core.brokenText'), again: true };
}

/** In place of a screen whose data did not come; `of` is what was read, `small` inside a card of its own. */
@Component({
  selector: 'app-failure',
  imports: [Button, Card, Empty, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'alert' },
  template: `
    @let s = said();
    <ng-template #body>
      <ui-empty [scene]="s.scene" [heading]="s.heading" [text]="s.text" [small]="small()">
        @if (s.again) {
          <button uiButton="secondary" type="button" (click)="of().reload()">{{ again }}</button>
        }
      </ui-empty>
    </ng-template>
    @if (small()) {
      <ng-container [ngTemplateOutlet]="body" />
    } @else {
      <ui-card><ng-container [ngTemplateOutlet]="body" /></ui-card>
    }
  `,
})
export class Failure {
  readonly of = input.required<{ error: () => unknown; reload: () => unknown }>();
  readonly small = input(false, { transform: booleanAttribute });
  protected readonly again = tr('core.tryAgain');
  protected readonly said = computed(() => failureOf(this.of().error()));
}
