import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get, latest } from '../../core/api';
import { tr } from '../../core/i18n';
import { Reminders } from '../../core/reminders';
import { attempt, type Note, Submit } from '../../core/submit';
import {
  Actions,
  Button,
  Card,
  DayPipe,
  Dialog,
  Field,
  Form,
  Icon,
  MoneyPipe,
  Notice,
  QuotePipe,
  Segmented,
  UiInput,
  UiNumber,
} from '../../ui';

type Direction = 'above' | 'below';
interface Alerts {
  currency: string | null;
  last: { date: string; close: number } | null;
  waits: boolean;
  items: {
    id: number;
    direction: Direction;
    price: number;
    firedOn: string | null;
    firedClose: number | null;
  }[];
}
const WORDS = { above: tr('investments.alertAbove'), below: tr('investments.alertBelow') };

/** Prices of one share the person waits for; the reminder comes with the daily close. */
@Component({
  selector: 'app-alerts-card',
  imports: [
    Actions,
    Button,
    Card,
    DayPipe,
    Dialog,
    Field,
    Form,
    FormsModule,
    Icon,
    MoneyPipe,
    Notice,
    Segmented,
    TranslocoPipe,
    UiInput,
    UiNumber,
    QuotePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (v(); as v) {
      @if (v.items.length || note()) {
        <ui-card [heading]="'investments.alerts' | transloco" data-testid="alerts">
          <button uiCardActions uiButton="secondary" type="button" (click)="adding.set(true)">
            {{ 'investments.addAlert' | transloco }}
          </button>
          @if (v.items.length) {
            <ul>
              @for (a of v.items; track a.id) {
                <li>
                  <span>
                    <strong>{{ words[a.direction] }} {{ a.price | quote: unit() }}</strong>
                    <span class="meta">{{
                      a.firedOn
                        ? ('investments.alertFired'
                          | transloco: { close: (a.firedClose | quote: unit()), day: (a.firedOn | day) })
                        : v.waits
                          ? ('investments.alertNoPrices' | transloco)
                          : ('investments.alertWaits' | transloco)
                    }}</span>
                  </span>
                  <button
                    uiButton="link"
                    [small]="true"
                    type="button"
                    [attr.aria-label]="
                      'investments.removeAlertOf'
                        | transloco: { alert: words[a.direction] + ' ' + (a.price | quote: unit()) }
                    "
                    (click)="remove(a.id)"
                  >
                    {{ 'common.remove' | transloco }}
                  </button>
                </li>
              }
            </ul>
          }
          @if (note(); as n) {
            <ui-notice [kind]="n.kind">{{ n.text }}</ui-notice>
          }
        </ui-card>
      } @else {
        <button uiButton="secondary" class="set" type="button" (click)="adding.set(true)">
          <ui-icon name="plus" [size]="18" />{{ 'investments.addAlert' | transloco }}
        </button>
      }
      <ui-dialog [heading]="'investments.addAlert' | transloco" [(open)]="adding">
        <form [uiForm]="form" (submitted)="add()">
          <p>
            {{
              v.last && !v.waits
                ? ('investments.alertLast'
                  | transloco: { close: (v.last.close | quote: unit()), day: (v.last.date | day) })
                : ('investments.alertNoPrices' | transloco)
            }}
          </p>
          <ui-segmented
            [label]="'investments.alertWhen' | transloco"
            [options]="directions"
            [(value)]="direction"
          />
          <ui-field [label]="'investments.alertPrice' | transloco" [suffix]="unitWord()">
            <input
              uiInput
              name="price"
              uiNumber
              inputmode="decimal"
              min="0.0001"
              step="any"
              required
              [(ngModel)]="price"
            />
          </ui-field>
          <p class="meta">{{ 'investments.alertOnce' | transloco }}</p>
          <ui-actions
            ><button uiButton [busy]="form.busy()">
              {{ 'investments.addAlert' | transloco }}
            </button></ui-actions
          >
        </form>
      </ui-dialog>
    }
  `,
  styles: `
    .set {
      width: fit-content;
    }
    form {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 0;
      border-top: 1px solid var(--line);
    }
    li > span {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
  `,
})
export class AlertsCard {
  private readonly api = inject(Api);
  private readonly reminders = inject(Reminders);
  readonly instrument = input.required<number>();
  protected readonly form = new Submit();
  protected readonly note = signal<Note | null>(null);
  protected readonly adding = signal(false);
  protected readonly direction = signal<Direction>('above');
  protected readonly price = signal<number | null>(null);
  protected readonly words = WORDS;
  protected readonly directions = (['above', 'below'] as const).map((value) => ({
    value,
    label: WORDS[value],
  }));
  private readonly alerts = get<Alerts>(() => ({ url: this.url() }));
  private readonly url = computed(() => `investments/instruments/${this.instrument()}/alerts`);
  protected readonly v = latest(this.alerts);
  protected readonly unit = computed(() => this.v()?.currency ?? 'PLN');
  protected readonly unitWord = computed(() => (this.unit() === 'PLN' ? tr('common.currency') : this.unit()));

  constructor() {
    effect(() => {
      if (this.adding())
        untracked(() => {
          this.price.set(null);
          this.form.reset();
        });
    });
  }

  protected async add() {
    const body = { direction: this.direction(), price: Number(this.price()) };
    if (!(await this.form.run(() => this.api.post(this.url(), body)))) return;
    this.adding.set(false);
    this.note.set(null);
    this.alerts.reload();
  }

  protected async remove(id: number) {
    if (!(await attempt(this.note, () => this.api.delete(`investments/alerts/${id}`)))) return;
    this.alerts.reload();
    // One that fired was a reminder too.
    void this.reminders.load(true);
  }
}
