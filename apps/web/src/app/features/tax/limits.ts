import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { errorText, get, latest } from '../../core/api';
import { urlState } from '../../core/url-state';
import { Card, Details, Notice, type Option, Segmented, Skeleton } from '../../ui';
import type { Relief } from './relief-model';
import { ReliefSection } from './relief-section';

/** Deposit limits of retirement accounts in a chosen year, under the accounts themselves. */
@Component({
  selector: 'app-limits',
  imports: [Card, Details, Notice, ReliefSection, Segmented, Skeleton, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="head">
      <h2>{{ 'tax.limitsOf' | transloco: { year: year() } }}</h2>
      @if (years().length > 1) {
        <ui-segmented
          [label]="'tax.depositYear' | transloco"
          [options]="years()"
          [value]="year()"
          (valueChange)="pick($event)"
        />
      }
    </div>
    @if (relief.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    } @else if (r(); as r) {
      <app-relief-section [data]="r" (changed)="relief.reload()" />
      <ui-details [label]="'tax.whereLimits' | transloco">
        <ul>
          @for (s of r.sources; track s.rule) {
            <li>
              {{ s.rule }}.
              <a
                [href]="s.url"
                target="_blank"
                rel="noopener"
                [attr.aria-label]="'tax.sourceNamed' | transloco: { rule: s.rule }"
                >{{ 'tax.source' | transloco }}</a
              >
            </li>
          }
        </ul>
      </ui-details>
    } @else {
      <ui-card><ui-skeleton [lines]="3" [block]="140" /></ui-card>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--gap);
      min-width: 0;
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px 24px;
      margin-top: 12px;
    }
    .head ui-segmented {
      min-width: 0;
    }
    ul {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin: 0 0 12px;
      padding-left: 20px;
    }
  `,
})
export class Limits {
  private readonly thisYear = new Date().getFullYear();
  private readonly url = urlState({ limits: '' });
  protected readonly errorText = errorText;
  protected readonly year = computed(() => Number(this.url().limits) || this.thisYear);
  protected readonly relief = get<Relief>(() => ({ url: `tax/relief/${this.year()}` }));
  protected readonly r = latest(this.relief);
  protected readonly years = computed<Option<number>[]>(() =>
    (this.r()?.years ?? []).map((y) => ({ value: y, label: String(y) })),
  );

  protected pick(year: number) {
    this.url.set({ limits: year === this.thisYear ? '' : String(year) });
  }
}
