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
import { Auth } from '../../core/auth';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, money, MoneyPipe, Stat, UiInput, Stats } from '../../ui';
import { type EnvelopeView, GROUPS, suggestedMove } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** One envelope: how it stands and, for those who may write, "Top up from …", edit and delete. */
@Component({
  selector: 'app-envelope-dialog',
  imports: [
    TranslocoPipe,
    Stats,
    Actions,
    Button,
    Dialog,
    Field,
    Form,
    FormsModule,
    MoneyPipe,
    Stat,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (envelope(); as e) {
      <ui-dialog [heading]="e.name" [(open)]="open">
        <p class="meta">
          {{ e.buffer ? ('envelopes.buffer' | transloco) : groupLabel() }} · {{ categoryText()
          }}{{ e.person ? ('envelopes.forPerson' | transloco: { person: e.person }) : '' }}
        </p>
        <p [class.down]="e.over">
          <strong>{{ status() }}</strong>
        </p>
        <ui-stats>
          <ui-stat [label]="'common.plan' | transloco">{{ e.plan | money }}</ui-stat>
          <ui-stat [label]="'common.spent' | transloco">{{ e.spent | money }}</ui-stat>
          <ui-stat [label]="'envelopes.left' | transloco" [tone]="e.over ? 'down' : 'none'">{{
            e.left | money
          }}</ui-stat>
        </ui-stats>

        @if (canWrite()) {
          <form class="move" [uiForm]="form" (submitted)="move(e)">
            <h3>{{ 'envelopes.topUpFromOther' | transloco }}</h3>
            @if (sources().length) {
              <div class="form-grid">
                <ui-field [label]="'envelopes.fromEnvelope' | transloco">
                  <select uiInput name="from" [(ngModel)]="sourceId">
                    @for (s of sources(); track s.id) {
                      <option [ngValue]="s.id">
                        {{ 'envelopes.envelopeLeft' | transloco: { name: s.name, left: (s.left | money) } }}
                      </option>
                    }
                  </select>
                </ui-field>
                <ui-field [label]="'common.amount' | transloco" [suffix]="'common.currency' | transloco">
                  <input
                    uiInput
                    name="amount"
                    type="number"
                    inputmode="decimal"
                    min="0.01"
                    step="0.01"
                    required
                    [(ngModel)]="amount"
                  />
                </ui-field>
              </div>
              <p class="meta">
                {{ 'envelopes.topUpExplained' | transloco }}
              </p>
            } @else {
              <p class="meta">{{ 'envelopes.nothingElsewhere' | transloco }}</p>
            }
            <ui-actions>
              @if (sources().length) {
                <button uiButton [busy]="form.busy()">{{ 'envelopes.topUp' | transloco }}</button>
              }
              <button uiButton="secondary" type="button" (click)="edit.emit()">
                {{ 'envelopes.edit' | transloco }}
              </button>
              @if (confirming()) {
                <button uiButton="danger" type="button" (click)="remove(e)">
                  {{ 'common.confirmRemove' | transloco }}
                </button>
              } @else {
                <button uiButton="link" type="button" (click)="confirming.set(true)">
                  {{ 'envelopes.remove' | transloco }}
                </button>
              }
            </ui-actions>
          </form>
        }
      </ui-dialog>
    }
  `,
  styles: `
    .move {
      padding-top: 18px;
      border-top: 1px solid var(--line);
    }
    h3 {
      font-size: var(--type-base);
    }
  `,
})
export class EnvelopeDialog {
  private readonly api = inject(Api);
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly form = new Submit();
  readonly open = model(false);
  readonly envelope = input<EnvelopeView | null>(null);
  readonly envelopes = input<EnvelopeView[]>([]);
  readonly month = input.required<string>();
  readonly saved = output<string>();
  readonly edit = output<void>();

  protected readonly sourceId = signal<number | null>(null);
  protected readonly amount = signal<number | null>(null);
  protected readonly confirming = signal(false);

  protected readonly sources = computed(() =>
    this.envelopes()
      .filter((s) => s.id !== this.envelope()?.id && s.left > 0)
      .sort((a, b) => b.left - a.left),
  );
  protected readonly groupLabel = computed(
    () => GROUPS.find((g) => g.value === this.envelope()?.group)?.label ?? '',
  );
  protected readonly categoryText = computed(() => {
    const c = this.envelope()?.categories ?? [];
    if (this.envelope()?.buffer) return tr('envelopes.bufferPurpose');
    return c.length ? c.map((x) => x.name).join(', ') : tr('envelopes.noCategoryText');
  });
  protected readonly status = computed(() => {
    const e = this.envelope();
    if (!e) return '';
    if (e.buffer) return tr('envelopes.bufferLeft', { left: money(e.left) });
    if (e.over)
      return tr('envelopes.tooMuch', {
        left: money(-e.left),
        more: this.canWrite() ? tr('envelopes.topUpHint') : '',
      });
    if (!e.plan) return tr('envelopes.noPlan');
    return tr('envelopes.leftOf', { left: money(e.left), plan: money(e.plan) });
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const source = this.sources()[0];
        this.sourceId.set(source?.id ?? null);
        this.amount.set(suggestedMove(this.envelope()!, source));
        this.form.reset();
        this.confirming.set(false);
      });
    });
  }

  protected async move(e: EnvelopeView) {
    const amount = Number(this.amount());
    const source = this.sources().find((s) => s.id === this.sourceId());
    const body = { month: this.month(), from: this.sourceId(), to: e.id, amount };
    if (!(await this.form.run(() => this.api.post('envelopes/move', body)))) return;
    this.open.set(false);
    this.saved.emit(
      tr('envelopes.toppedUp', { amount: money(amount), source: source?.name ?? '', target: e.name }),
    );
  }

  protected async remove(e: EnvelopeView) {
    if (!(await this.form.run(() => this.api.delete(`envelopes/${e.id}`)))) return;
    this.open.set(false);
    this.saved.emit(tr('envelopes.removed', { name: e.name }));
  }
}
