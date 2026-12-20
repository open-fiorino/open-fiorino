import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText } from '../../core/api';
import { tr } from '../../core/i18n';
import {
  Button,
  Card,
  DayPipe,
  Field,
  Icon,
  money,
  MoneyPipe,
  Notice,
  Sort,
  SortHead,
  sumOf,
  Table,
  UiInput,
} from '../../ui';
import {
  type BankRow,
  compareSchedules,
  type Compared,
  type Installment,
  type Links,
  readSchedule,
} from './model';
import { TranslocoPipe } from '@jsverse/transloco';

/** The bank's schedule or history beside ours: which installments agree and by how much the others differ. */
@Component({
  selector: 'app-bank-compare',
  imports: [
    TranslocoPipe,
    Button,
    Card,
    DayPipe,
    Field,
    FormsModule,
    Icon,
    MoneyPipe,
    Notice,
    SortHead,
    Table,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'loans.compare' | transloco" [lead]="'loans.compareLead' | transloco">
      <ui-field [label]="'loans.pasteSchedule' | transloco" [hint]="'loans.pasteHint' | transloco">
        <textarea uiInput rows="4" [ngModel]="text()" (ngModelChange)="paste($event)"></textarea>
      </ui-field>
      @if (canUpload()) {
        <div class="row">
          <button uiButton="secondary" class="wraps" type="button" [busy]="busy()" (click)="file.click()">
            <ui-icon name="import" />{{ 'loans.readHistory' | transloco }}
          </button>
          <input #file type="file" hidden accept=".csv" (change)="read(file.files); file.value = ''" />
        </div>
      }
      @if (canUpload() && unsaved().length) {
        <div class="row">
          <button uiButton type="button" [busy]="busy()" (click)="keep()">
            {{ 'loans.keepHistory' | transloco }}
          </button>
          <span class="meta">{{ 'loans.keepHistoryText' | transloco }}</span>
        </div>
      }
      @if (links(); as l) {
        <p class="meta">{{ 'loans.linkedCount' | transloco: { linked: l.linked, count: kept().length } }}</p>
        @for (o of l.open; track o.date) {
          <section [attr.aria-label]="'loans.whichPaid' | transloco: { date: (o.date | day) }">
            <strong>{{ 'loans.whichPaid' | transloco: { date: (o.date | day) } }}</strong>
            @for (t of o.maybe; track t.id) {
              <div class="row">
                <span>{{ t.date | day }}, {{ t.description }}, {{ -t.amount | money }}</span>
                @if (canChange()) {
                  <button uiButton="secondary" [small]="true" type="button" (click)="link(t.id)">
                    {{ 'loans.thisOne' | transloco }}
                  </button>
                }
              </div>
            }
          </section>
        }
      }
      @if (error()) {
        <ui-notice kind="error">{{ error() }}</ui-notice>
      }
      @if (text().trim() && !rows().length) {
        <ui-notice kind="warning">{{ 'loans.nothingPasted' | transloco }}</ui-notice>
      }
      @if (rows().length) {
        <ui-notice [kind]="wrong().length ? 'warning' : 'success'" data-testid="compare-result">{{
          verdict()
        }}</ui-notice>
        <ui-table class="compact">
          <table>
            <thead>
              <tr>
                <th scope="col" [uiSort]="sort" key="bank.date">{{ 'common.date' | transloco }}</th>
                <th scope="col" class="right" [uiSort]="sort" key="bank.payment">
                  {{ 'loans.atBank' | transloco }}
                </th>
                <th scope="col" class="right" [uiSort]="sort" key="own.payment">
                  {{ 'loans.inApp' | transloco }}
                </th>
                <th scope="col" class="right" [uiSort]="sort" key="payment">
                  {{ 'loans.difference' | transloco }}
                </th>
                <th scope="col" class="right" [uiSort]="sort" key="balance">
                  {{ 'loans.balanceDifference' | transloco }}
                </th>
              </tr>
            </thead>
            <tbody>
              @for (r of sort.rows(rows()); track $index) {
                <tr>
                  <th scope="row" class="lead">
                    {{ r.bank.date | day }}
                    <span class="sub phone-only">{{ r.bank.payment | money }}</span>
                  </th>
                  <td class="right nowrap">{{ r.bank.payment | money }}</td>
                  <td class="right nowrap">{{ r.own ? (r.own.payment | money) : '–' }}</td>
                  <td class="right key nowrap">
                    <strong>{{ said(r) }}</strong>
                  </td>
                  <td class="right nowrap">
                    {{ r.bank.balance === null || !r.own ? '–' : (r.balance | money: 'sign') }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </ui-table>
      }
    </ui-card>
  `,
})
export class BankCompare {
  private readonly api = inject(Api);
  readonly loanId = input.required<number>();
  readonly schedule = input.required<Installment[]>();
  /** The bank's installments kept with the loan. */
  readonly kept = input<BankRow[]>([]);
  readonly links = input<Links | null>(null);
  readonly canChange = input(false);
  readonly canUpload = input(false);
  readonly changed = output();
  protected readonly sort = new Sort();
  protected readonly text = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private readonly bank = linkedSignal(() => this.kept());
  /** Installments read from a file and not kept yet. */
  protected readonly unsaved = signal<BankRow[]>([]);

  protected readonly rows = computed(() => compareSchedules(this.bank(), this.schedule()));
  protected readonly wrong = computed(() => this.rows().filter((r) => !r.own || r.payment || r.balance));
  protected readonly verdict = computed(() => {
    const all = this.rows();
    const good = all.length - this.wrong().length;
    if (good === all.length) return tr('loans.allAgree', { count: all.length });
    return tr('loans.someDiffer', {
      good,
      count: all.length,
      sum: money(
        sumOf(all, (r) => r.payment),
        { sign: true },
      ),
    });
  });

  protected said(r: Compared) {
    if (!r.own) return tr('loans.noSuchInstallment');
    return r.payment ? money(r.payment, { sign: true }) : tr('loans.agrees');
  }

  protected paste(text: string) {
    this.text.set(text);
    this.error.set('');
    this.unsaved.set([]);
    this.bank.set(readSchedule(text));
  }

  protected async keep() {
    await this.change(() => this.api.put(`loans/${this.loanId()}/history`, { installments: this.unsaved() }));
  }

  protected async link(txId: number) {
    await this.change(() => this.api.post(`loans/${this.loanId()}/payments`, { txId }));
  }

  private async change(work: () => Promise<unknown>) {
    this.busy.set(true);
    this.error.set('');
    try {
      await work();
      this.unsaved.set([]);
      this.changed.emit();
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.busy.set(false);
  }

  protected async read(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    this.busy.set(true);
    this.error.set('');
    this.text.set('');
    try {
      const h = await this.api.upload<{ installments: BankRow[] }>('loans/history', file);
      this.bank.set(h.installments);
      this.unsaved.set(h.installments);
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.busy.set(false);
  }
}
