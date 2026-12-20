import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, DayPipe, Form, MoneyPipe, Pill } from '../../ui';
import { cycleLabel, type Proposal } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** One payment found in transactions: accept it as a regular one or reject it for good. */
@Component({
  selector: 'app-bill-proposal',
  imports: [TranslocoPipe, Actions, Button, DayPipe, Form, MoneyPipe, Pill],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = proposal();
    <form [uiForm]="form" (submitted)="decide('active')">
      <div class="head">
        <strong class="name">{{ p.name }}</strong>
        <ui-pill>{{ cycle() }}</ui-pill>
        @if (p.kind === 'income') {
          <ui-pill kind="ok">{{ 'bills.incomeInline' | transloco }}</ui-pill>
        }
        <strong class="amount num"
          >{{ p.estimated ? ('bills.approx' | transloco) : ''
          }}{{ p.amount | money: (p.kind === 'income' ? 'sign' : '') }}</strong
        >
      </div>
      <p class="meta">
        {{
          'bills.proposalSource'
            | transloco: { account: p.account, more: p.category ? ', ' + p.category : '' }
        }}
        @for (c of p.charges; track $index; let last = $last) {
          <span class="nowrap num">{{ c.date | day }} {{ abs(c.amount) | money }}</span
          >{{ last ? '.' : ', ' }}
        }
        {{ 'bills.nextAround' | transloco: { next: (p.next | day) } }}
      </p>
      <ui-actions>
        <button uiButton="secondary" [small]="true" [busy]="form.busy()">
          {{ 'bills.accept' | transloco }}
        </button>
        <button uiButton="link" [small]="true" type="button" (click)="decide('rejected')">
          {{ 'bills.reject' | transloco }}
        </button>
      </ui-actions>
    </form>
  `,
  styles: `
    form {
      gap: 8px;
      padding: 14px 0;
      border-bottom: 1px solid var(--line);
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 10px;
    }
    .name {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .amount {
      margin-left: auto;
      white-space: nowrap;
    }
    p {
      margin: 0;
    }
  `,
})
export class BillProposal {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly proposal = input.required<Proposal>();
  readonly saved = output<string>();

  protected readonly cycle = computed(() => cycleLabel(this.proposal().cycle).toLowerCase());
  protected readonly abs = Math.abs;

  protected async decide(status: 'active' | 'rejected') {
    const p = this.proposal();
    const body = {
      status,
      name: p.name,
      kind: p.kind,
      amount: p.amount,
      cycle: p.cycle,
      anchor: p.anchor,
      accountId: p.accountId,
      categoryId: p.categoryId,
      pattern: p.pattern,
      txIds: p.txIds,
    };
    if (!(await this.form.run(() => this.api.post('bills', body)))) return;
    this.saved.emit(
      status === 'active'
        ? tr('bills.proposalAccepted', { name: p.name })
        : tr('bills.proposalRejected', { name: p.name }),
    );
  }
}
