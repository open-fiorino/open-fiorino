import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { urlState } from '../../core/url-state';
import { errorText, getPage, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { Button, Card, Empty, Field, FilterBar, Notice, Pagination, Sort, UiInput } from '../../ui';
import { type Operation, type OperationTotals, OPERATION_NAMES, SOURCE_NAMES } from './model';
import { OperationsTable } from './operations-table';
import { InvestmentsStore } from './store';
import { debounce } from '../../core/debounce';
import { TranslocoPipe } from '@jsverse/transloco';

const EMPTY = { type: '', source: '', from: '', to: '' };

/** Everything that happened on the brokerage accounts; a row opens its close look. */
@Component({
  selector: 'app-operations-page',
  imports: [
    TranslocoPipe,
    Button,
    Card,
    Empty,
    Field,
    FilterBar,
    FormsModule,
    Notice,
    OperationsTable,
    Pagination,
    UiInput,
    RouterLink,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <ui-card>
      @if (!blank()) {
        <ui-filter-bar
          [label]="'investments.searchOperations' | transloco"
          [(text)]="text"
          [(open)]="advanced"
          [active]="active()"
          (cleared)="clear()"
        >
          <ui-field [label]="'common.kind' | transloco">
            <select uiInput [ngModel]="filters().type" (ngModelChange)="set('type', $event)">
              <option value="">{{ 'common.all' | transloco }}</option>
              @for (t of types; track t[0]) {
                <option [value]="t[0]">{{ t[1] }}</option>
              }
            </select>
          </ui-field>
          <ui-field [label]="'investments.source' | transloco">
            <select uiInput [ngModel]="filters().source" (ngModelChange)="set('source', $event)">
              <option value="">{{ 'investments.everywhere' | transloco }}</option>
              @for (s of sources; track s[0]) {
                <option [value]="s[0]">{{ s[1] }}</option>
              }
            </select>
          </ui-field>
          <ui-field [label]="'common.from' | transloco"
            ><input uiInput type="date" [ngModel]="filters().from" (ngModelChange)="set('from', $event)"
          /></ui-field>
          <ui-field [label]="'common.to' | transloco"
            ><input uiInput type="date" [ngModel]="filters().to" (ngModelChange)="set('to', $event)"
          /></ui-field>
        </ui-filter-bar>
      }
      @if (operations.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      }
      @if (rows(); as r) {
        @if (r.total) {
          <app-operations-table [rows]="r.items" [listSort]="sort" [totals]="r.totals" />
          <ui-pagination [(page)]="page" [total]="r.total" [pageSize]="size" />
        } @else {
          @if (blank()) {
            <ui-empty
              small
              scene="investments"
              [heading]="'investments.operationsEmpty' | transloco"
              [text]="
                canImport()
                  ? ('investments.operationsEmptyText' | transloco)
                  : ('investments.operationsEmptyViewer' | transloco)
              "
            >
              @if (canImport()) {
                <a uiButton="secondary" routerLink="/import">{{
                  'investments.uploadBrokerFile' | transloco
                }}</a>
              }
            </ui-empty>
          } @else {
            <ui-empty small scene="search" [heading]="'common.noMatch' | transloco">
              <button uiButton="secondary" type="button" (click)="text.set(''); clear()">
                {{ 'common.clearFilters' | transloco }}
              </button>
            </ui-empty>
          }
        }
      }
    </ui-card>
  `,
})
export class OperationsPage {
  protected readonly store = inject(InvestmentsStore);
  protected readonly canImport = inject(Auth).canImport;
  protected readonly errorText = errorText;
  protected readonly types = Object.entries(OPERATION_NAMES);
  protected readonly sources = Object.entries(SOURCE_NAMES);
  protected readonly sort = new Sort('-time');
  protected readonly size = 25;
  protected readonly text = signal('');
  protected readonly query = signal('');
  protected readonly filters = urlState(EMPTY);
  protected readonly advanced = signal(false);
  protected readonly active = computed(() => Object.values(this.filters()).filter(Boolean).length);
  protected readonly page = linkedSignal<unknown, number>({
    source: () => [this.query(), this.filters(), this.store.scope(), this.sort.order()],
    computation: () => 1,
  });
  protected readonly operations = getPage<Operation, OperationTotals | null>(() => {
    this.store.version();
    return {
      url: 'investments/operations',
      query: {
        q: this.query(),
        ...this.filters(),
        account: this.store.account(),
        accountType: this.store.type(),
        money: this.store.money(),
        page: this.page(),
        pageSize: this.size,
        sort: this.sort.order(),
      },
    };
  });
  protected readonly rows = latest(this.operations);

  /** Nothing saved yet, as opposed to nothing found. */
  protected readonly blank = computed(() => this.rows()?.total === 0 && !this.active() && !this.query());

  constructor() {
    debounce(this.text, this.query);
  }

  protected set(key: keyof typeof EMPTY, value: string) {
    this.filters.update((f) => ({ ...f, [key]: value }));
  }
  protected clear() {
    this.filters.set(EMPTY);
  }
}
