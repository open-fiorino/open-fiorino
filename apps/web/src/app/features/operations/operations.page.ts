import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { urlState } from '../../core/url-state';
import { Api, errorText, get, getPage, type Page } from '../../core/api';
import { Auth } from '../../core/auth';
import {
  Button,
  Card,
  DayPipe,
  Empty,
  Field,
  FilterBar,
  Icon,
  MoneyPipe,
  Notice,
  PageHeader,
  Pagination,
  Pill,
  QuantityPipe,
  Table,
  UiInput,
} from '../../ui';
import type { Portfolio } from '../investments/model';

interface Operation {
  id: number;
  time: string;
  type: string;
  source: 'file' | 'manual' | 'mcp' | 'mail';
  quantity: number | null;
  price: number | null;
  amount: number;
  comment: string;
  account: string;
  currency: string;
  symbol: string | null;
  name: string | null;
  canChange: boolean;
}

const TYPES: Record<string, string> = {
  buy: 'Zakup',
  sell: 'Sprzedaż',
  dividend: 'Dywidenda',
  tax: 'Podatek',
  fee: 'Opłata',
  interest: 'Odsetki',
  deposit: 'Wpłata',
  withdrawal: 'Wypłata',
  cfd: 'CFD',
  other: 'Inna',
  value: 'Wartość rachunku',
};
const EMPTY = { account: '', type: '', source: '', from: '', to: '' };

@Component({
  selector: 'app-operations-page',
  imports: [
    Button,
    Card,
    DayPipe,
    Empty,
    Field,
    FilterBar,
    FormsModule,
    Icon,
    MoneyPipe,
    Notice,
    PageHeader,
    Pagination,
    Pill,
    QuantityPipe,
    Table,
    UiInput,
    RouterLink,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header heading="Operacje" lead="Wszystko, co działo się na rachunkach maklerskich." />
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
            <ui-field label="Rachunek">
              <select uiInput [ngModel]="filters().account" (ngModelChange)="set('account', $event)">
                <option value="">Wszystkie</option>
                @for (a of portfolio.value()?.accounts ?? []; track a.id) {
                  <option [value]="a.id">{{ a.name }} · {{ a.brokerLabel }}</option>
                }
              </select>
            </ui-field>
            <ui-field label="Skąd">
              <select uiInput [ngModel]="filters().source" (ngModelChange)="set('source', $event)">
                <option value="">Wszędzie</option>
                <option value="file">Plik od maklera</option>
                <option value="manual">Dodane ręcznie</option>
                <option value="mcp">Dodane przez agenta</option>
                <option value="mail">Z maila</option>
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
        @if (error() || operations.error(); as e) {
          <ui-notice kind="error">{{ error() || errorText(e) }}</ui-notice>
        }
        @if (rows(); as r) {
          @if (r.total) {
            <ui-table class="compact">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Operacja</th>
                    <th scope="col">Data</th>
                    <th scope="col" class="right">Sztuki</th>
                    <th scope="col" class="right">Cena</th>
                    <th scope="col" class="right">Kwota</th>
                    <th scope="col">Rachunek</th>
                    <th scope="col"><span class="visually-hidden">Akcje</span></th>
                  </tr>
                </thead>
                <tbody>
                  @for (o of r.items; track o.id) {
                    <tr>
                      <th scope="row" class="lead">
                        {{ label(o.type) }}{{ o.name ? ': ' + o.name : '' }}
                        <span class="sub hide-phone">{{ o.symbol ?? o.comment }}</span>
                        <span class="sub phone-only"
                          >{{ o.time | day
                          }}{{ o.quantity === null ? '' : ', ' + (o.quantity | qty) + ' szt.' }}</span
                        >
                      </th>
                      <td data-label="Data" class="nowrap">{{ o.time | day }}</td>
                      <td class="right" data-label="Sztuki">
                        {{ o.quantity | qty }}
                      </td>
                      <td class="right" data-label="Cena">
                        {{ o.price | qty }}
                      </td>
                      <td class="right key">
                        <strong>{{ o.amount | money: 'sign' : o.currency }}</strong>
                      </td>
                      <td data-label="Rachunek">{{ o.account }}</td>
                      <td class="right actions">
                        @if (o.source !== 'file') {
                          <span class="row">
                            <ui-pill>{{
                              o.source === 'mcp'
                                ? 'przez agenta'
                                : o.source === 'mail'
                                  ? 'z maila'
                                  : 'ręcznie'
                            }}</ui-pill>
                            @if (o.canChange) {
                              @if (confirming() === o.id) {
                                <button uiButton="danger" [small]="true" type="button" (click)="remove(o.id)">
                                  Usuń
                                </button>
                              } @else {
                                <button
                                  uiButton="icon"
                                  type="button"
                                  [attr.aria-label]="'Usuń operację ' + label(o.type)"
                                  (click)="confirming.set(o.id)"
                                >
                                  <ui-icon name="trash" />
                                </button>
                              }
                            }
                          </span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </ui-table>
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
    </div>
  `,
  styles: `
    td .row {
      flex-wrap: nowrap;
      justify-content: flex-end;
    }
  `,
})
export class OperationsPage {
  private readonly api = inject(Api);
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly errorText = errorText;
  protected readonly types = Object.entries(TYPES);
  protected readonly size = 50;
  protected readonly text = signal('');
  protected readonly query = signal('');
  protected readonly filters = urlState(EMPTY);
  protected readonly advanced = signal(false);
  protected readonly active = computed(() => Object.values(this.filters()).filter(Boolean).length);
  protected readonly page = linkedSignal<unknown, number>({
    source: () => [this.query(), this.filters()],
    computation: () => 1,
  });
  protected readonly confirming = signal<number | null>(null);
  protected readonly error = signal('');

  protected readonly portfolio = get<Portfolio>(() => ({ url: 'investments/portfolio' }));
  protected readonly operations = getPage<Operation>(() => ({
    url: 'investments/operations',
    query: { q: this.query(), ...this.filters(), page: this.page(), pageSize: this.size },
  }));
  protected readonly rows = linkedSignal<Page<Operation> | undefined, Page<Operation> | undefined>({
    source: () => (this.operations.hasValue() ? this.operations.value() : undefined),
    computation: (now, before) => now ?? before?.value,
  });

  /** Nothing saved yet, as opposed to nothing found. */
  protected readonly blank = computed(() => this.rows()?.total === 0 && !this.active() && !this.query());

  constructor() {
    effect((done) => {
      const text = this.text().trim();
      const timer = setTimeout(() => this.query.set(text), 250);
      done(() => clearTimeout(timer));
    });
  }

  protected label = (type: string) => TYPES[type] ?? type;
  protected set(key: keyof typeof EMPTY, value: string) {
    this.filters.update((f) => ({ ...f, [key]: value }));
  }
  protected clear() {
    this.filters.set(EMPTY);
  }

  protected async remove(id: number) {
    this.confirming.set(null);
    this.error.set('');
    try {
      await this.api.delete(`investments/operations/${id}`);
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.operations.reload();
  }
}
