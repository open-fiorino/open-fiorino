import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Auth } from '../../core/auth';
import { tr } from '../../core/i18n';
import { Button, Card, Empty, Icon, longMonth, Meter, PercentPipe } from '../../ui';
import type { SplitTotals } from '../savings/model';
import { whole } from './model';

/** The month of a home that saves by 50/30/20: the saved share and three bars against their targets. */
@Component({
  selector: 'app-split-card',
  imports: [Button, Card, Empty, Icon, Meter, PercentPipe, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let s = split();
    <ui-card heading="50/30/20" [lead]="longMonth(month())" data-pillar="saving" data-testid="budget">
      @if (s.income > 0) {
        <div>
          <p class="big num">{{ s.saved / s.income | pct }}</p>
          <p>
            {{
              'dashboard.savedOfIncome'
                | transloco: { needs: ((100 - s.ratio.needs - s.ratio.wants) / 100 | pct) }
            }}
          </p>
        </div>
        @for (r of rows(); track r.name) {
          <div class="row-of">
            <div class="row between">
              <strong>{{ r.name }}</strong>
              <span class="num"
                >{{ whole(r.actual) }}
                <span class="meta"
                  >{{ r.saving ? ('dashboard.atTarget' | transloco) : ('dashboard.joiner' | transloco) }}
                  {{ whole(r.plan) }}</span
                ></span
              >
            </div>
            <ui-meter [parts]="[{ share: r.share, tone: r.bad ? (r.saving ? 'warn' : 'err') : 'dark' }]" />
          </div>
        }
      } @else {
        <ui-empty
          small
          scene="noEarnings"
          [heading]="'dashboard.noIncome' | transloco"
          [text]="
            'dashboard.splitFromIncome'
              | transloco: { more: canImport() ? ('dashboard.uploadSalary' | transloco) : '' }
          "
        >
          @if (canImport()) {
            <a uiButton="secondary" routerLink="/import">{{ 'common.uploadStatement' | transloco }}</a>
          }
        </ui-empty>
      }
      <a class="more" uiButton="link" routerLink="/savings/50-30-20">50/30/20<ui-icon name="arrow" /></a>
    </ui-card>
  `,
  styles: `
    .big {
      font-size: var(--type-3xl);
      font-weight: 500;
      line-height: 1.05;
      letter-spacing: var(--tight-display);
    }
    .row-of {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .more {
      align-self: flex-end;
      margin-bottom: -10px;
    }
  `,
})
export class SplitCard {
  readonly split = input.required<SplitTotals>();
  readonly month = input.required<string>();
  protected readonly canImport = inject(Auth).canImport;
  protected readonly longMonth = longMonth;
  protected readonly whole = whole;
  /** Needs, wants and saved against the plan, each as a share of its own plan. */
  protected readonly rows = computed(() => {
    const s = this.split();
    const row = (name: string, actual: number, plan: number, saving = false) => ({
      name,
      actual,
      plan,
      share: plan > 0 ? actual / plan : actual > 0 ? 1 : 0,
      bad: saving ? actual < plan : actual > plan,
      saving,
    });
    return [
      row(tr('common.needs'), s.needs, s.plan.needs),
      row(tr('common.wants'), s.wants, s.plan.wants),
      row(tr('common.saved'), s.saved, s.plan.saved, true),
    ];
  });
}
