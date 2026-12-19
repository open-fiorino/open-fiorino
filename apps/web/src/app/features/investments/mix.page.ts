import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { errorText, get, latest } from '../../core/api';
import { Card, Empty, Notice, Skeleton } from '../../ui';
import { MixCards } from './mix-cards';
import type { Mix } from './model';
import { InvestmentsStore } from './store';

@Component({
  selector: 'app-mix-page',
  imports: [Card, Empty, MixCards, Notice, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (mixes.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    } @else if (mix(); as m) {
      @if (m.total > 0) {
        <app-mix-cards [mix]="m" (changed)="store.reload()" />
      } @else {
        <ui-card>
          <ui-empty
            icon="scale"
            heading="Nie ma czego dzielić"
            text="Skład pojawi się, gdy na rachunkach będą akcje, fundusze, obligacje albo gotówka."
          />
        </ui-card>
      }
    } @else {
      <ui-card><ui-skeleton [block]="260" /></ui-card>
    }
  `,
})
export class MixPage {
  protected readonly store = inject(InvestmentsStore);
  protected readonly errorText = errorText;
  protected readonly mixes = get<Mix>(() => {
    this.store.version();
    return {
      url: 'investments/mix',
      query: { account: this.store.account(), type: this.store.type(), money: this.store.money() },
    };
  });
  protected readonly mix = latest(this.mixes);
}
