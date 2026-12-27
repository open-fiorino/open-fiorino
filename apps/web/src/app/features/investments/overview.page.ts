import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { getPage, latest } from '../../core/api';
import { Button, Card, money, percent } from '../../ui';
import { AssetList, type AssetLine } from './asset-list';
import { SignsCard } from '../badges/sign';
import { GoalCard } from './goal-card';
import type { Holding, Operation } from './model';
import { OperationsTable } from './operations-table';
import { ResultChart } from './result-chart';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

const ROWS = 5;

/** How the portfolio is doing in one look; every short list leads to its full screen. */
@Component({
  selector: 'app-investments-overview',
  imports: [
    TranslocoPipe,
    AssetList,
    Button,
    Card,
    GoalCard,
    OperationsTable,
    ResultChart,
    RouterLink,
    SignsCard,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <app-result-chart />
    <app-goal-card />

    <div class="pair">
      @if (largest().length) {
        <ui-card [heading]="'investments.biggest' | transloco">
          <a uiCardActions uiButton="link" routerLink="/investments/assets" [queryParams]="store.scope()">{{
            'investments.allAssets' | transloco
          }}</a>
          <app-asset-list [lines]="largest()" />
        </ui-card>
      }
      @if (movers().length) {
        <ui-card [heading]="'investments.biggestMoves' | transloco" data-testid="movers">
          <span uiCardActions class="meta">{{ 'investments.lastSessionInline' | transloco }}</span>
          <app-asset-list [lines]="movers()" />
        </ui-card>
      }
    </div>

    @if (operations()?.items; as rows) {
      @if (rows.length) {
        <ui-card [heading]="'investments.latestOperations' | transloco">
          <a
            uiCardActions
            uiButton="link"
            routerLink="/investments/operations"
            [queryParams]="store.scope()"
            >{{ 'investments.allOperations' | transloco }}</a
          >
          <app-operations-table [rows]="rows" [brief]="true" />
        </ui-card>
      }
    }
    <app-signs-card [of]="['regularity', 'orchard']" [heading]="'badges.habits' | transloco" />
  `,
  styles: `
    .pair {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(340px, 100%), 1fr));
      gap: var(--gap);
    }
    .pair:empty {
      display: none;
    }
  `,
})
export class OverviewPage {
  protected readonly store = inject(InvestmentsStore);
  private readonly held = computed(() => (this.store.p()?.holdings ?? []).filter((h) => h.quantity > 0));

  protected readonly largest = computed(() =>
    this.held()
      .slice(0, ROWS)
      .map((h) =>
        line(h, tr('investments.shareOfPortfolio', { share: percent(h.share) }), h.shown.profitPct),
      ),
  );
  protected readonly movers = computed(() =>
    this.held()
      .filter((h) => h.shown.dayPct)
      .sort((a, b) => Math.abs(b.shown.dayPct!) - Math.abs(a.shown.dayPct!))
      .slice(0, ROWS)
      .map((h) => line(h, h.symbol, h.shown.dayPct)),
  );

  private readonly list = getPage<Operation>(() => {
    this.store.version();
    return {
      url: 'investments/operations',
      query: {
        account: this.store.account(),
        accountType: this.store.type(),
        money: this.store.money(),
        pageSize: ROWS,
      },
    };
  });
  protected readonly operations = latest(this.list);
}

const line = (h: Holding, note: string, pct: number | null): AssetLine => ({
  id: h.instrumentId,
  name: h.name,
  note,
  value: money(h.shown.value, { currency: h.shown.currency }),
  change: pct === null ? '' : percent(pct, { sign: true }),
  tone: pct ?? 0,
});
