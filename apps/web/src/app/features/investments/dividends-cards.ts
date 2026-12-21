import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get, latest } from '../../core/api';
import { tr } from '../../core/i18n';
import { attempt, type Note } from '../../core/submit';
import {
  Button,
  Card,
  DayPipe,
  Details,
  money,
  MoneyPipe,
  Notice,
  Pagination,
  Pill,
  QuantityPipe,
  Stat,
  Stats,
  Table,
} from '../../ui';
import { InvestmentsStore } from './store';

interface Missing {
  accountId: number;
  instrumentId: number;
  symbol: string;
  name: string;
  account: string;
  /** The first day without the right to the dividend. */
  date: string;
  quantity: number;
  perShare: number;
  total: number;
  currency: string;
  approximate: boolean;
  amount: number | null;
  accountCurrency: string;
}
interface Overview {
  missing: Missing[];
  estimate: {
    currency: string;
    total: number;
    items: {
      instrumentId: number;
      name: string;
      symbol: string;
      perShare: number;
      perShareCurrency: string;
      total: number;
      approximate: boolean;
    }[];
    unknown: string[];
    held: number;
  };
}
const ROWS = 5;

/** Under the payouts: dividends the history may lack, and what the next 12 months may bring. */
@Component({
  selector: 'app-dividends-cards',
  imports: [
    Button,
    Card,
    DayPipe,
    Details,
    MoneyPipe,
    Notice,
    Pagination,
    Pill,
    QuantityPipe,
    Stat,
    Stats,
    Table,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (note(); as n) {
      <ui-notice
        [kind]="n.kind"
        [action]="added().length ? ('common.undo' | transloco) : ''"
        [busy]="busy()"
        (act)="undo()"
        >{{ n.text }}</ui-notice
      >
    }
    @if (v(); as v) {
      @if (v.missing.length) {
        <ui-card
          [heading]="'investments.missingDividends' | transloco"
          [lead]="'investments.missingLead' | transloco"
          data-testid="missing-dividends"
        >
          @if (sure().length > 1) {
            <button uiCardActions uiButton="secondary" type="button" [busy]="busy()" (click)="addAll()">
              {{ 'investments.addAllDividends' | transloco: { count: sure().length } }}
            </button>
          }
          <ul>
            @for (d of missing(); track d.accountId + '|' + d.instrumentId + '|' + d.date) {
              <li>
                <span>
                  <strong>{{ d.name }}</strong>
                  <span class="meta">{{
                    'investments.missingLine'
                      | transloco
                        : {
                            day: (d.date | day),
                            quantity: (d.quantity | qty),
                            perShare: each(d.perShare, d.currency),
                            account: d.account,
                          }
                  }}</span>
                </span>
                <span class="amount">
                  <strong class="num">{{ d.total | money: '' : d.currency }}</strong>
                  @if (d.approximate) {
                    <ui-pill>{{ 'investments.approximate' | transloco }}</ui-pill>
                  }
                </span>
                <span class="row">
                  <button
                    uiButton="secondary"
                    [small]="true"
                    type="button"
                    [attr.aria-label]="'investments.addDividendOf' | transloco: { name: d.name }"
                    (click)="add(d)"
                  >
                    {{ 'investments.add' | transloco }}
                  </button>
                  <button
                    uiButton="link"
                    [small]="true"
                    type="button"
                    [attr.aria-label]="'investments.notReceivedOf' | transloco: { name: d.name }"
                    (click)="skip(d)"
                  >
                    {{ 'investments.notReceived' | transloco }}
                  </button>
                </span>
              </li>
            }
          </ul>
          <ui-pagination
            [page]="page()"
            (pageChange)="picked.set($event)"
            [total]="v.missing.length"
            [pageSize]="size"
          />
          <ui-details [label]="'common.howWeCount' | transloco">
            <p>{{ 'investments.missingExplained' | transloco }}</p>
            <p>{{ 'investments.approximateExplained' | transloco }}</p>
          </ui-details>
        </ui-card>
      }
      @if (v.estimate.items.length || v.estimate.unknown.length) {
        <ui-card
          [heading]="'investments.nextDividends' | transloco"
          [lead]="'investments.nextLead' | transloco"
          data-testid="next-dividends"
        >
          <ui-stats>
            <ui-stat
              [label]="'investments.nextTotal' | transloco"
              [note]="'investments.nextTotalNote' | transloco"
              >{{ v.estimate.total | money: '' : v.estimate.currency }}</ui-stat
            >
            <ui-stat [label]="'investments.nextMonthly' | transloco">{{
              v.estimate.total / 12 | money: '' : v.estimate.currency
            }}</ui-stat>
          </ui-stats>
          @if (v.estimate.items.length) {
            <ui-table class="compact">
              <table>
                <thead>
                  <tr>
                    <th scope="col">{{ 'investments.fromWhat' | transloco }}</th>
                    <th scope="col" class="right">{{ 'investments.perShare' | transloco }}</th>
                    <th scope="col" class="right">{{ 'investments.nextTotal' | transloco }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of v.estimate.items; track e.instrumentId) {
                    <tr>
                      <th scope="row" class="lead">
                        {{ e.name }}
                        <span class="sub"
                          >{{ e.symbol
                          }}{{ e.approximate ? ' · ' + ('investments.approximate' | transloco) : '' }}</span
                        >
                        <span class="sub phone-only">{{
                          'investments.perShareLine'
                            | transloco: { amount: each(e.perShare, e.perShareCurrency) }
                        }}</span>
                      </th>
                      <td class="right nowrap" [attr.data-label]="'investments.perShare' | transloco">
                        {{ each(e.perShare, e.perShareCurrency) }}
                      </td>
                      <td class="right key nowrap">
                        <strong>{{ e.total | money: '' : v.estimate.currency }}</strong>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </ui-table>
          }
          @if (v.estimate.unknown.length) {
            <p class="meta">
              {{
                'investments.nextUnknown'
                  | transloco: { count: v.estimate.unknown.length, names: v.estimate.unknown.join(', ') }
              }}
            </p>
          }
          <ui-details [label]="'common.howWeCount' | transloco">
            <p>{{ 'investments.nextExplained' | transloco }}</p>
            <p>{{ 'investments.approximateExplained' | transloco }}</p>
          </ui-details>
        </ui-card>
      }
    }
  `,
  styles: `
    :host:empty {
      display: none;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto auto;
      align-items: center;
      gap: 6px 20px;
      padding: 12px 0;
      border-top: 1px solid var(--line);
    }
    li > span:first-child,
    .amount {
      display: flex;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .amount {
      align-items: flex-end;
    }
    @media (max-width: 760px) {
      li {
        grid-template-columns: minmax(0, 1fr) auto;
      }
      li > .row {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class DividendsCards {
  private readonly api = inject(Api);
  protected readonly store = inject(InvestmentsStore);
  private readonly overview = get<Overview>(() => {
    this.store.version();
    return {
      url: 'investments/dividends',
      query: { account: this.store.account(), type: this.store.type(), money: this.store.money() },
    };
  });
  protected readonly v = latest(this.overview);
  protected readonly note = signal<Note | null>(null);
  protected readonly size = ROWS;
  protected readonly picked = signal(1);
  /** Never past the last page, which gets shorter as rows are dealt with. */
  protected readonly page = computed(() =>
    Math.min(this.picked(), Math.max(1, Math.ceil((this.v()?.missing.length ?? 0) / ROWS))),
  );
  protected readonly missing = computed(() =>
    (this.v()?.missing ?? []).slice((this.page() - 1) * ROWS, this.page() * ROWS),
  );
  /** Dividends of a few grosze need more places than money. */
  protected readonly each = (x: number, currency: string) => money(x, { currency, digits: x < 0.1 ? 4 : 2 });

  protected add(d: Missing) {
    this.store.add({
      type: 'dividend',
      accountId: d.accountId,
      symbol: d.symbol,
      date: d.date,
      amount: d.amount,
      exDate: d.date,
      hint: tr(d.approximate ? 'investments.dividendTypeAmount' : 'investments.dividendCheckDay'),
    });
  }

  /** Those with a certain amount; an approximate one is typed from the statement. */
  protected readonly sure = computed(() => (this.v()?.missing ?? []).filter((d) => d.amount !== null));
  protected readonly busy = signal(false);
  /** Operations of the last "add all", for one undo. */
  protected readonly added = signal<number[]>([]);

  protected async addAll() {
    const all = this.sure();
    const ids: number[] = [];
    this.busy.set(true);
    const done = await attempt(this.note, async () => {
      for (const accountId of new Set(all.map((d) => d.accountId))) {
        const items = all
          .filter((d) => d.accountId === accountId)
          .map((d) => ({
            type: 'dividend',
            symbol: d.symbol,
            date: d.date,
            amount: d.amount,
            exDate: d.date,
          }));
        const r = await this.api.post<{ rows: { id?: number; message?: string }[] }>(
          'investments/operations',
          {
            accountId,
            items: items.slice(0, 200),
            allowDuplicates: true,
          },
        );
        ids.push(...r.rows.flatMap((x) => x.id ?? []));
      }
    });
    this.busy.set(false);
    // What went in before a failure can be taken back too.
    this.added.set(ids);
    if (done)
      this.note.set({ kind: 'success', text: tr('investments.dividendsAdded', { count: ids.length }) });
    this.store.reload();
  }

  protected async undo() {
    const ids = this.added();
    this.busy.set(true);
    const done = await attempt(this.note, async () => {
      for (const id of ids) {
        await this.api.delete(`investments/operations/${id}`);
        this.added.update((left) => left.filter((x) => x !== id));
      }
    });
    this.busy.set(false);
    if (done) this.note.set(null);
    this.store.reload();
  }

  protected async skip(d: Missing) {
    const body = { accountId: d.accountId, instrumentId: d.instrumentId, date: d.date };
    if (await attempt(this.note, () => this.api.post('investments/dividends/skip', body)))
      this.overview.reload();
  }
}
