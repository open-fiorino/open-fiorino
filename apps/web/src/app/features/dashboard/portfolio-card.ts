import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Card, Spark, Stat, Stats } from '../../ui';
import { type Dashboard, portfolioFacts, whole } from './model';

/** The investments in one look: the value today, its year, and the last session, this month and the whole result. */
@Component({
  selector: 'app-portfolio-card',
  imports: [Card, RouterLink, Spark, Stat, Stats, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card class="whole" data-pillar="investing" data-testid="portfolio">
      <div class="head">
        <h2>
          <a class="open" routerLink="/investments">{{ 'common.investments' | transloco }}</a>
        </h2>
        @if (investments().syncing) {
          <span class="meta" role="status">{{ 'dashboard.loadingPrices' | transloco }}</span>
        }
      </div>
      <div class="body">
        <div class="value">
          <div class="today">
            <span class="meta">{{ 'investments.valueToday' | transloco }}</span>
            <strong class="num" data-testid="value">{{ whole(investments().value) }}</strong>
          </div>
          @if (investments().line.length > 1) {
            <ui-spark [values]="investments().line" />
          }
        </div>
        @if (facts().length) {
          <ui-stats>
            @for (f of facts(); track f.id) {
              <ui-stat [label]="f.label" [note]="f.note" [tone]="f.tone" [attr.data-testid]="f.id">{{
                f.amount
              }}</ui-stat>
            }
          </ui-stats>
        }
      </div>
    </ui-card>
  `,
  styles: `
    ui-card {
      container-type: inline-size;
      gap: 12px;
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 4px 16px;
    }
    .body {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .value {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .today {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .today strong {
      font-size: var(--type-2xl);
      font-weight: 500;
      line-height: 1.2;
      white-space: nowrap;
    }
    ui-spark {
      flex: 0 1 112px;
      min-width: 56px;
      height: 58px;
    }
    @container (max-width: 300px) {
      .today strong {
        font-size: var(--type-xl);
      }
    }
    ui-stats {
      --stat-size: var(--type-l);
      --stat-min: 132px;
      padding-top: 12px;
      border-top: 1px solid var(--line);
    }
    /* Across a computer screen the value, its line and the three changes stand in one row. */
    @container (min-width: 760px) {
      .body {
        display: grid;
        grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
        align-items: center;
        gap: 28px;
      }
      ui-stats {
        padding: 0 0 0 28px;
        border-top: 0;
        border-left: 1px solid var(--line);
      }
    }
  `,
})
export class PortfolioCard {
  readonly investments = input.required<NonNullable<Dashboard['investments']>>();
  protected readonly facts = computed(() => portfolioFacts(this.investments()));
  protected readonly whole = whole;
}
