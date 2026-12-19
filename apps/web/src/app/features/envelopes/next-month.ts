import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import {
  Actions,
  addMonths,
  Button,
  Choices,
  Dialog,
  Form,
  longMonth,
  money,
  MoneyPipe,
  UiInput,
} from '../../ui';
import { type BufferView, type EnvelopeView, leftover } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

type Rest = 'keep' | 'buffer';

/** The next month's plan: a copy to change, and what happens with what is left this month. */
@Component({
  selector: 'app-next-month',
  imports: [TranslocoPipe, Actions, Button, Choices, Dialog, Form, FormsModule, MoneyPipe, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'envelopes.planForMonth' | transloco: { nextLabel: nextLabel() }" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <p class="meta">{{ 'envelopes.planCopyOf' | transloco: { monthLabel: monthLabel() } }}</p>
        <ul>
          @for (e of envelopes(); track e.id; let n = $index) {
            <li>
              <span class="name">{{ e.name }}</span>
              <input
                uiInput
                class="amount"
                type="number"
                inputmode="decimal"
                min="0"
                step="0.01"
                required
                [name]="'plan-' + e.id"
                [attr.aria-label]="
                  'envelopes.planForEnvelope' | transloco: { nextLabel: nextLabel(), name: e.name }
                "
                [ngModel]="plans()[n]"
                (ngModelChange)="set(n, $event)"
              />
            </li>
          }
        </ul>
        <h3 class="num">
          {{ 'envelopes.restOfMonth' | transloco: { monthLabel: monthLabel(), rest: (rest() | money) } }}
        </h3>
        <ui-choices [label]="'envelopes.whatWithRest' | transloco" [options]="options()" [(value)]="choice" />
        <p class="meta num">
          {{
            'envelopes.nextPlanSummary'
              | transloco
                : { nextLabel: nextLabel(), total: (total() | money), bufferNext: (bufferNext() | money) }
          }}
        </p>
        <ui-actions>
          <button uiButton [busy]="form.busy()">
            {{ 'envelopes.setPlanFor' | transloco: { nextLabel: nextLabel() } }}
          </button>
        </ui-actions>
      </form>
    </ui-dialog>
  `,
  styles: `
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
      padding: 6px 0;
      border-bottom: 1px solid var(--line);
    }
    h3 {
      margin: 8px 0 0;
      font-size: var(--type-base);
    }
    .name {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .amount {
      flex: none;
      width: 120px;
    }
  `,
})
export class NextMonth {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  protected readonly money = money;
  readonly open = model(false);
  readonly month = input.required<string>();
  readonly envelopes = input<EnvelopeView[]>([]);
  readonly buffer = input.required<BufferView>();
  /** The message and the id that "Cofnij" needs. */
  readonly saved = output<{ text: string; undo: number }>();

  protected readonly plans = signal<(number | null)[]>([]);
  protected readonly choice = signal<Rest>('keep');
  protected readonly monthLabel = computed(() => longMonth(this.month()));
  protected readonly nextLabel = computed(() => longMonth(addMonths(this.month(), 1)));
  protected readonly rest = computed(() => leftover(this.envelopes()));
  protected readonly options = computed(() => [
    {
      value: 'keep' as Rest,
      label: tr('envelopes.staysInEnvelopes'),
      note: tr('envelopes.staysNote'),
    },
    {
      value: 'buffer' as Rest,
      label: tr('envelopes.goesToBuffer'),
      note: tr('envelopes.bufferWillBe', { left: money(this.buffer().left + this.rest()) }),
    },
  ]);
  private readonly cents = (xs: number[]) => xs.reduce((s, x) => s + Math.round(x * 100), 0) / 100;
  protected readonly total = computed(() =>
    this.cents([
      ...this.plans().map((p) => Number(p ?? 0)),
      ...(this.choice() === 'keep' ? [this.rest()] : []),
    ]),
  );
  protected readonly bufferNext = computed(() =>
    this.cents([Math.max(0, this.buffer().left), this.choice() === 'buffer' ? this.rest() : 0]),
  );

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.plans.set(this.envelopes().map((e) => e.plan));
        this.choice.set('keep');
        this.form.reset();
      });
    });
  }

  protected set(n: number, value: number | null) {
    this.plans.update((a) => a.map((x, i) => (i === n ? value : x)));
  }

  protected async save() {
    const body = {
      month: this.month(),
      plans: this.envelopes().map((e, i) => ({ id: e.id, plan: Number(this.plans()[i] ?? 0) })),
      rest: this.choice(),
    };
    let r: { undo: number } | undefined;
    if (
      !(await this.form.run(async () => (r = await this.api.post<{ undo: number }>('envelopes/next', body))))
    )
      return;
    this.open.set(false);
    this.saved.emit({
      text: tr('envelopes.planSet', { nextLabel: this.nextLabel(), total: money(this.total()) }),
      undo: r!.undo,
    });
  }
}
