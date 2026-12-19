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
import { Actions, Button, Dialog, Form, money, MoneyPipe, UiInput } from '../../ui';
import { type BufferView, type EnvelopeView, splitLeft } from './model';

/** Income without an envelope split between the envelopes and the Buffer; the rest stays in view. */
@Component({
  selector: 'app-income-split',
  imports: [Actions, Button, Dialog, Form, FormsModule, MoneyPipe, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog heading="Rozdziel wpływy bez koperty" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <p class="meta">
          Plan wybranych kopert rośnie o wpisane kwoty. Wpływy w tym miesiącu: {{ income() | money }}.
        </p>
        <ul>
          @for (t of targets(); track t.id; let n = $index) {
            <li>
              <span class="name">
                {{ t.name }}
                <span class="meta num">plan {{ t.plan | money }}</span>
              </span>
              <input
                uiInput
                class="amount"
                type="number"
                inputmode="decimal"
                min="0"
                step="0.01"
                [name]="'amount-' + t.id"
                [attr.aria-label]="'Dołóż do: ' + t.name"
                [ngModel]="amounts()[n]"
                (ngModelChange)="set(n, $event)"
              />
            </li>
          }
        </ul>
        <p class="rest" role="status">
          Zostaje bez koperty: <strong class="num" [class.down]="rest() < 0">{{ rest() | money }}</strong>
        </p>
        <ui-actions>
          <button uiButton [busy]="form.busy()" [disabled]="rest() < 0">Rozdziel</button>
          <button uiButton="secondary" type="button" (click)="fill()">Pokryj braki w planie</button>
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
    .name {
      display: flex;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .amount {
      flex: none;
      width: 120px;
    }
    .rest {
      margin: 12px 0 0;
    }
  `,
})
export class IncomeSplit {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly open = model(false);
  readonly month = input.required<string>();
  readonly free = input.required<number>();
  readonly income = input.required<number>();
  readonly envelopes = input<EnvelopeView[]>([]);
  readonly buffer = input<BufferView | null>(null);
  readonly saved = output<string>();

  protected readonly targets = computed(() => {
    const b = this.buffer();
    const list = this.envelopes().map((e) => ({ id: e.id, name: e.name, plan: e.plan, left: e.left }));
    return b ? [...list, { id: b.id, name: b.name, plan: b.plan, left: b.left }] : list;
  });
  protected readonly amounts = signal<(number | null)[]>([]);
  protected readonly rest = computed(() => splitLeft(this.free(), this.amounts()));

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.amounts.set(this.targets().map(() => null));
        this.form.reset();
      });
    });
  }

  protected set(n: number, value: number | null) {
    this.amounts.update((a) => a.map((x, i) => (i === n ? value : x)));
  }

  /** Each envelope over plan gets its overspend, while the money lasts. */
  protected fill() {
    let free = Math.round(this.free() * 100);
    this.amounts.set(
      this.targets().map((t) => {
        const need = Math.min(Math.max(0, Math.round(-t.left * 100)), free);
        free -= need;
        return need > 0 ? need / 100 : null;
      }),
    );
  }

  protected async save() {
    const items = this.targets()
      .map((t, i) => ({ id: t.id, amount: Number(this.amounts()[i] ?? 0) }))
      .filter((i) => i.amount > 0);
    const total = items.reduce((s, i) => s + Math.round(i.amount * 100), 0) / 100;
    if (!(await this.form.run(() => this.api.post('envelopes/distribute', { month: this.month(), items }))))
      return;
    this.open.set(false);
    this.saved.emit(`Rozdzielone ${money(total)}. Bez koperty zostaje ${money(this.rest())}.`);
  }
}
