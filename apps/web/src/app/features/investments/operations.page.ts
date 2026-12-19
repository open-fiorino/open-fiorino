import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { urlState } from '../../core/url-state';
import { errorText, getPage, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { Button, Card, Empty, Field, FilterBar, Notice, Pagination, UiInput } from '../../ui';
import { type Operation, OPERATION_NAMES, SOURCE_NAMES } from './model';
import { OperationsTable } from './operations-table';
import { InvestmentsStore } from './store';
import { debounce } from '../../core/debounce';

const EMPTY = { type: '', source: '', from: '', to: '' };

/** Everything that happened on the brokerage accounts; a row opens its close look. */
@Component({
  selector: 'app-operations-page',
  imports: [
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
          label="Szukaj operacji"
          [(text)]="text"
          [(open)]="advanced"
          [active]="active()"
          (cleared)="clear()"
        >
          <ui-field label="Rodzaj">
            <select uiInput [ngModel]="filters().type" (ngModelChange)="set('type', $event)">
              <option value="">Wszystkie</option>
              @for (t of types; track t[0]) {
                <option [value]="t[0]">{{ t[1] }}</option>
              }
            </select>
          </ui-field>
          <ui-field label="Skąd">
            <select uiInput [ngModel]="filters().source" (ngModelChange)="set('source', $event)">
              <option value="">Wszędzie</option>
              @for (s of sources; track s[0]) {
                <option [value]="s[0]">{{ s[1] }}</option>
              }
            </select>
          </ui-field>
          <ui-field label="Od"
            ><input uiInput type="date" [ngModel]="filters().from" (ngModelChange)="set('from', $event)"
          /></ui-field>
          <ui-field label="Do"
            ><input uiInput type="date" [ngModel]="filters().to" (ngModelChange)="set('to', $event)"
          /></ui-field>
        </ui-filter-bar>
      }
      @if (operations.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      }
      @if (rows(); as r) {
        @if (r.total) {
          <app-operations-table [rows]="r.items" />
          <ui-pagination [(page)]="page" [total]="r.total" [pageSize]="size" />
        } @else {
          @if (blank()) {
            <ui-empty
              icon="list"
              heading="Tu zobaczysz każdy zakup, sprzedaż i dywidendę"
              [text]="
                canWrite()
                  ? 'Wgraj historię rachunku od maklera albo dodaj transakcję ręcznie, a operacje pojawią się na tej liście.'
                  : 'Operacje pojawią się na tej liście, gdy na rachunkach będą transakcje.'
              "
            >
              @if (canWrite()) {
                <a uiButton routerLink="/import">Wgraj plik od maklera</a>
              }
            </ui-empty>
          } @else {
            <ui-empty icon="search" heading="Nic nie pasuje do filtrów">
              <button uiButton="secondary" type="button" (click)="text.set(''); clear()">
                Wyczyść filtry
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
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly errorText = errorText;
  protected readonly types = Object.entries(OPERATION_NAMES);
  protected readonly sources = Object.entries(SOURCE_NAMES);
  protected readonly size = 25;
  protected readonly text = signal('');
  protected readonly query = signal('');
  protected readonly filters = urlState(EMPTY);
  protected readonly advanced = signal(false);
  protected readonly active = computed(() => Object.values(this.filters()).filter(Boolean).length);
  protected readonly page = linkedSignal<unknown, number>({
    source: () => [this.query(), this.filters(), this.store.scope()],
    computation: () => 1,
  });
  protected readonly operations = getPage<Operation>(() => {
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
