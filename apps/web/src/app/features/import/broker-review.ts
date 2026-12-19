import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { tr } from '../../core/i18n';
import {
  Actions,
  Button,
  Card,
  Choices,
  day,
  DayPipe,
  Details,
  MoneyPipe,
  Notice,
  type Option,
  plural,
  QuantityPipe,
  Table,
} from '../../ui';
import { operationName, type Wrapper, wrapperLabel } from '../investments/model';
import { AccountKind } from './account-kind';
import type { ImportPreview } from './broker-model';
import { TranslocoPipe } from '@jsverse/transloco';

/** Before anything is saved: whose account it is, of what kind, and what the file would add. */
@Component({
  selector: 'app-broker-review',
  imports: [
    TranslocoPipe,
    AccountKind,
    Actions,
    Button,
    Card,
    Choices,
    DayPipe,
    Details,
    MoneyPipe,
    Notice,
    QuantityPipe,
    Table,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = preview();
    <ui-card [heading]="file()" [lead]="lead()" data-testid="broker-review">
      @if (p.accounts.length) {
        <section>
          <h3>{{ 'import.whichAccount' | transloco }}</h3>
          <ui-choices
            [label]="'import.whichAccount' | transloco"
            [options]="accounts()"
            [value]="account()"
            (valueChange)="choose($event)"
          />
        </section>
      }
      <section>
        @if (remembered(); as kind) {
          <p>
            {{ 'import.rememberedKind' | transloco }} <strong>{{ label(kind) }}</strong>.
            <button uiButton="link" [small]="true" type="button" (click)="changing.set(true)">
              {{ 'common.change' | transloco }}
            </button>
          </p>
        } @else {
          <h3>{{ 'import.pickKind' | transloco }}</h3>
          <p class="meta">{{ 'import.pickKindText' | transloco }}</p>
          <app-account-kind [broker]="p.broker" [(kind)]="kind" />
        }
      </section>

      <section>
        <h3>{{ 'import.willAdd' | transloco }}</h3>
        <p>{{ summary() }}</p>
        @for (w of p.warnings; track w) {
          <ui-notice kind="warning">{{ w }}</ui-notice>
        }
        @if (p.unrecognizedCount) {
          <ui-details [label]="'import.unrecognized' | transloco: { count: p.unrecognizedCount }">
            <ul>
              @for (u of p.unrecognized; track u.source) {
                <li>{{ 'import.row' | transloco: { source: u.source } }}: {{ u.text }}</li>
              }
            </ul>
          </ui-details>
        }
        <ui-table class="compact">
          <table>
            <caption class="visually-hidden">
              {{
                'import.previewNewest' | transloco
              }}
            </caption>
            <thead>
              <tr>
                <th scope="col">{{ 'investments.operation' | transloco }}</th>
                <th scope="col">{{ 'common.date' | transloco }}</th>
                <th scope="col" class="right">{{ 'investments.quantityShort' | transloco }}</th>
                <th scope="col" class="right">{{ 'common.amount' | transloco }}</th>
              </tr>
            </thead>
            <tbody>
              @for (r of p.rows; track $index) {
                <tr>
                  <th scope="row" class="lead">
                    {{ name(r) }}{{ r.name ? ': ' + r.name : '' }}
                    <span class="sub phone-only">{{ r.time | day }}</span>
                  </th>
                  <td class="nowrap">{{ r.time | day }}</td>
                  <td class="right">{{ r.quantity === null ? '' : (r.quantity | qty) }}</td>
                  <td class="right key nowrap">{{ r.amount | money: 'sign' : p.currency }}</td>
                </tr>
              }
            </tbody>
          </table>
        </ui-table>
        @if (p.count > p.rows.length) {
          <p class="meta">
            {{ 'import.shownNewest' | transloco: { length: p.rows.length, count: p.count } }}
          </p>
        }
      </section>
      @if (error()) {
        <ui-notice kind="error">{{ error() }}</ui-notice>
      }
      <ui-actions>
        <button uiButton type="button" [busy]="busy()" [disabled]="!ready()" (click)="save()">
          {{
            p.rowsNew ? ('import.saveNew' | transloco: { count: p.rowsNew }) : ('import.allThere' | transloco)
          }}
        </button>
        <button uiButton="link" type="button" (click)="cancelled.emit()">
          {{ 'common.cancel' | transloco }}
        </button>
        @if (!ready()) {
          <span class="meta">{{ 'import.kindFirst' | transloco }}</span>
        }
      </ui-actions>
    </ui-card>
  `,
  styles: `
    section {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin-bottom: 8px;
    }
    h3,
    p {
      margin: 0;
    }
    h3 {
      font-size: var(--type-base);
    }
    ul {
      margin: 0;
      padding-left: 20px;
    }
  `,
})
export class BrokerReview {
  readonly file = input.required<string>();
  readonly preview = input.required<ImportPreview>();
  readonly busy = input(false);
  readonly error = input('');
  /** Another account changes what is new, so the file is read again for it. */
  readonly recount = output<Record<string, string>>();
  readonly saved = output<Record<string, string>>();
  readonly cancelled = output();

  /** 0: a new account. */
  protected readonly account = linkedSignal<number, number>({
    source: () => this.preview().match ?? 0,
    computation: (match, before) => before?.value ?? match,
  });
  protected readonly kind = signal<Wrapper | null>(null);
  protected readonly changing = signal(false);
  protected readonly label = wrapperLabel;
  protected readonly name = operationName;

  private readonly chosen = computed(() => this.preview().accounts.find((a) => a.id === this.account()));
  protected readonly accounts = computed<Option<number>[]>(() => [
    ...this.preview().accounts.map((a) => ({
      value: a.id,
      label: a.name,
      note: a.confirmed ? wrapperLabel(a.wrapper) : tr('import.kindUnknown'),
    })),
    { value: 0, label: tr('import.newBrokerAccount'), note: tr('import.newBrokerAccountNote') },
  ]);
  /** The kind picked for this account before; shown instead of asking again. */
  protected readonly remembered = computed(() => {
    const a = this.chosen();
    return a?.confirmed && !this.changing() ? a.wrapper : null;
  });
  protected readonly ready = computed(() => !!(this.remembered() ?? this.kind()));
  protected readonly lead = computed(() => {
    const p = this.preview();
    const range = tr('import.fileRange', { from: day(p.dateFrom), to: day(p.dateTo) });
    return p.kindName ? `${p.kindName}. ${range}` : range;
  });
  protected readonly summary = computed(() => {
    const p = this.preview();
    const fresh = tr('import.newOperations', { count: plural(p.rowsNew, 'import.operationCount') });
    return p.rowsDup ? tr('import.addedAndSkipped', { added: fresh, rowsDup: p.rowsDup }) : fresh;
  });

  protected choose(id: number) {
    this.account.set(id);
    this.kind.set(null);
    this.changing.set(false);
    this.recount.emit(this.target());
  }

  protected save() {
    const kind = this.remembered() ? null : this.kind();
    this.saved.emit({ ...this.target(), ...(kind ? { wrapper: kind } : {}) });
  }

  private target(): Record<string, string> {
    return this.account() ? { accountId: String(this.account()) } : { newAccount: 'true' };
  }
}
