import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText } from '../../core/api';
import { Button, Card, Check, longMonth, money, MoneyPipe, Notice, plural, UiInput } from '../../ui';
import { GROUPS, type Proposal } from './model';

/** Starting envelopes, one per category, planned at the average of the last 3 months. */
@Component({
  selector: 'app-envelope-proposal',
  imports: [Button, Card, Check, FormsModule, MoneyPipe, Notice, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card heading="Propozycja kopert" [lead]="lead()">
      <ul>
        @for (i of proposal().items; track i.categoryId; let n = $index) {
          <li>
            <ui-check
              [label]="i.name"
              [hint]="group(i.group) + ' · średnio ' + (i.average | money)"
              [checked]="rows()[n].on"
              (checkedChange)="set(n, { on: $event })"
            />
            <input
              uiInput
              class="plan"
              type="number"
              inputmode="decimal"
              min="0"
              step="10"
              [attr.aria-label]="'Plan: ' + i.name"
              [ngModel]="rows()[n].plan"
              (ngModelChange)="set(n, { plan: $event })"
            />
          </li>
        }
      </ul>
      @if (error()) {
        <ui-notice kind="error">{{ error() }}</ui-notice>
      }
      <div class="row">
        <button uiButton type="button" [busy]="busy()" [disabled]="!count()" (click)="create()">
          Utwórz {{ countLabel() }}
        </button>
        <span class="meta num">Razem {{ total() | money }} na miesiąc</span>
      </div>
    </ui-card>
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
      border-bottom: 1px solid var(--line);
    }
    li ui-check {
      flex: 1;
      min-width: 0;
    }
    .plan {
      flex: none;
      width: 120px;
      height: 44px;
      padding: 0 10px;
      border: 1px solid var(--field);
      border-radius: 10px;
      background: var(--card);
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class EnvelopeProposal {
  private readonly api = inject(Api);
  readonly proposal = input.required<Proposal>();
  readonly month = input.required<string>();
  readonly saved = output<string>();

  protected readonly rows = signal<{ on: boolean; plan: number }[]>([]);
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly count = computed(() => this.rows().filter((r) => r.on).length);
  protected readonly countLabel = computed(() => plural(this.count(), 'kopertę', 'koperty', 'kopert'));
  protected readonly total = computed(
    () => this.rows().reduce((s, r) => s + (r.on ? Math.round(Number(r.plan || 0) * 100) : 0), 0) / 100,
  );
  protected readonly lead = computed(() => {
    const p = this.proposal();
    return `Jedna koperta na kategorię. Plan to średnie wydatki z miesięcy ${longMonth(p.from)} – ${longMonth(p.to)}, w górę do 10 zł. Możesz go zmienić.`;
  });

  constructor() {
    effect(() => this.rows.set(this.proposal().items.map((i) => ({ on: true, plan: i.plan }))));
  }

  protected group(g: string) {
    return GROUPS.find((x) => x.value === g)?.label ?? '';
  }

  protected set(n: number, patch: Partial<{ on: boolean; plan: number }>) {
    this.rows.update((rows) => rows.map((r, i) => (i === n ? { ...r, ...patch } : r)));
  }

  protected async create() {
    const items = this.proposal()
      .items.map((i, n) => ({ ...i, ...this.rows()[n] }))
      .filter((i) => i.on)
      .map((i) => ({ categoryId: i.categoryId, name: i.name, group: i.group, plan: Number(i.plan || 0) }));
    if (items.some((i) => !(i.plan >= 0))) {
      this.error.set('Plan nie może być ujemny.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.post('envelopes/start', { month: this.month(), items });
      this.saved.emit(
        `Utworzone: ${plural(items.length, 'koperta', 'koperty', 'kopert')} na ${money(this.total())}.`,
      );
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.busy.set(false);
  }
}
