import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { getPage, latest } from '../../core/api';
import { Button, Card, money, percent } from '../../ui';
import { AssetList, type AssetLine } from './asset-list';
import type { Holding, Operation } from './model';
import { OperationsTable } from './operations-table';
import { ResultChart } from './result-chart';
import { InvestmentsStore } from './store';

const ROWS = 5;

/** How the portfolio is doing in one look; every short list leads to its full screen. */
@Component({
  selector: 'app-investments-overview',
  imports: [AssetList, Button, Card, OperationsTable, ResultChart, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <app-result-chart />

    <div class="pair">
      @if (largest().length) {
        <ui-card heading="Największe pozycje">
          <a uiCardActions uiButton="link" routerLink="/inwestycje/aktywa" [queryParams]="store.scope()"
            >Wszystkie aktywa</a
          >
          <app-asset-list [lines]="largest()" />
        </ui-card>
      }
      @if (movers().length) {
        <ui-card heading="Największe ruchy" data-testid="movers">
          <span uiCardActions class="meta">ostatnia sesja</span>
          <app-asset-list [lines]="movers()" />
        </ui-card>
      }
    </div>

    @if (operations()?.items; as rows) {
      @if (rows.length) {
        <ui-card heading="Ostatnie operacje">
          <a uiCardActions uiButton="link" routerLink="/inwestycje/operacje" [queryParams]="store.scope()"
            >Wszystkie operacje</a
          >
          <app-operations-table [rows]="rows" [brief]="true" />
        </ui-card>
      }
    }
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
      .map((h) => line(h, `${percent(h.share)} portfela`, h.profit, h.profitPct)),
  );
  protected readonly movers = computed(() =>
    this.held()
      .filter((h) => h.day?.pct)
      .sort((a, b) => Math.abs(b.day!.pct!) - Math.abs(a.day!.pct!))
      .slice(0, ROWS)
      .map((h) => line(h, h.symbol, h.day!.change, h.day!.pct)),
  );

  private readonly list = getPage<Operation>(() => {
    this.store.version();
    return {
      url: 'investments/operations',
      query: { account: this.store.account(), accountType: this.store.type(), pageSize: ROWS },
    };
  });
  protected readonly operations = latest(this.list);
}

const line = (h: Holding, note: string, change: number, pct: number | null): AssetLine => ({
  id: h.instrumentId,
  name: h.name,
  note,
  value: money(h.value),
  change: `${money(change, { sign: true })}${pct === null ? '' : ` (${percent(pct, { sign: true })})`}`,
  tone: change,
});
