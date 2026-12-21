import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Actions, Button, Dialog } from '../../ui';
import { SecondWay } from './second-way';

/** Said once, right after a start with a passkey alone: a lost device would otherwise need the administrator. */
@Component({
  selector: 'app-second-way-window',
  imports: [Actions, Button, Dialog, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog
      [heading]="'auth.secondWay' | transloco"
      [open]="way.offer()"
      (openChange)="$event || way.offer.set(false)"
    >
      <p>{{ 'auth.secondWayText' | transloco }}</p>
      <ui-actions>
        <button uiButton type="button" (click)="add()">{{ 'auth.secondWayAdd' | transloco }}</button>
        <button uiButton="secondary" type="button" (click)="way.offer.set(false)">
          {{ 'shell.notNow' | transloco }}
        </button>
      </ui-actions>
    </ui-dialog>
  `,
})
export class SecondWayWindow {
  protected readonly way = inject(SecondWay);
  private readonly router = inject(Router);

  protected add() {
    this.way.offer.set(false);
    void this.router.navigateByUrl('/settings/account?open=ways');
  }
}
