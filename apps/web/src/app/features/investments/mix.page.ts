import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { errorText, get, latest } from '../../core/api';
import { Card, Empty, Notice, Skeleton } from '../../ui';
import { MixCards } from './mix-cards';
import type { Mix } from './model';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';

@Component({
  selector: 'app-mix-page',
  imports: [TranslocoPipe, Card, Empty, MixCards, Notice, Skeleton],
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
            small
            icon="scale"
            [heading]="'investments.nothingToSplit' | transloco"
            [text]="'investments.nothingToSplitText' | transloco"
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
