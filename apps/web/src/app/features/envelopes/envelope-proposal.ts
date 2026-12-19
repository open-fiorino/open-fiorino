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
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Button, Card, Check, longMonth, money, MoneyPipe, Notice, plural, UiInput } from '../../ui';
import { GROUPS, type Proposal } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Starting envelopes, one per category, planned at the average of the last 3 months. */
@Component({
  selector: 'app-envelope-proposal',
  imports: [TranslocoPipe, Button, Card, Check, FormsModule, MoneyPipe, Notice, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'envelopes.proposal' | transloco" [lead]="lead()">
      <ul>
        @for (i of proposal().items; track i.categoryId; let n = $index) {
          <li>
            <ui-check
              [label]="i.name"
              [hint]="
                'envelopes.proposalItem' | transloco: { group: group(i.group), average: (i.average | money) }
              "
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
              [attr.aria-label]="'envelopes.planOf' | transloco: { name: i.name }"
              [ngModel]="rows()[n].plan"
              (ngModelChange)="set(n, { plan: $event })"
            />
          </li>
        }
      </ul>
      @if (act.message()) {
        <ui-notice kind="error">{{ act.message() }}</ui-notice>
      }
      <div class="row">
        <button uiButton type="button" [busy]="act.busy()" [disabled]="!count()" (click)="create()">
          {{ 'envelopes.create' | transloco: { countLabel: countLabel() } }}
        </button>
        <span class="meta num">{{ 'envelopes.monthTotal' | transloco: { total: (total() | money) } }}</span>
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
      border-radius: var(--radius-s);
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
  protected readonly act = new Submit();
  protected readonly count = computed(() => this.rows().filter((r) => r.on).length);
  protected readonly countLabel = computed(() => plural(this.count(), 'envelopes.envelopeCountAccusative'));
  protected readonly total = computed(
    () => this.rows().reduce((s, r) => s + (r.on ? Math.round(Number(r.plan || 0) * 100) : 0), 0) / 100,
  );
  protected readonly lead = computed(() => {
    const p = this.proposal();
    return tr('envelopes.proposalExplained', { from: longMonth(p.from), to: longMonth(p.to) });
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
      this.act.fail(tr('envelopes.planNegative'));
      return;
    }
    if (!(await this.act.run(() => this.api.post('envelopes/start', { month: this.month(), items })))) return;
    this.saved.emit(
      tr('envelopes.createdCount', {
        count: plural(items.length, 'envelopes.envelopeCount'),
        total: money(this.total()),
      }),
    );
  }
}
