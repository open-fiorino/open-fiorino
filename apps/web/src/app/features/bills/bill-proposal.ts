import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { Api } from '../../core/api';
import { Features } from '../../core/features';
import { Submit } from '../../core/submit';
import { Button, DayPipe, Form, MoneyPipe, Pill } from '../../ui';
import { cycleLabel, type Proposal } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** One payment found in transactions: accept it as a regular one or reject it for good. */
@Component({
  selector: 'app-bill-proposal',
  imports: [TranslocoPipe, Button, DayPipe, Form, MoneyPipe, Pill],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'whole' },
  template: `
    @let p = proposal();
    <form [uiForm]="form" (submitted)="decide('active')">
      <button class="open" type="button" [attr.aria-expanded]="shown()" (click)="shown.set(!shown())">
        <strong class="name" [title]="p.name">{{ p.name }}</strong>
      </button>
      <strong class="amount num"
        >{{ p.estimated ? ('bills.approx' | transloco) : ''
        }}{{ p.amount | money: (p.kind === 'income' ? 'sign' : '') }}</strong
      >
      <span class="meta"
        >{{ 'bills.onDay' | transloco: { day: dayNumber() } }}
        @if (p.cycle !== 'monthly') {
          <ui-pill>{{ cycle() }}</ui-pill>
        }
      </span>
      <span class="acts">
        <button uiButton="secondary" [small]="true" [busy]="form.busy()">
          {{ 'bills.accept' | transloco }}
        </button>
        <button uiButton="link" [small]="true" type="button" (click)="decide('rejected')">
          {{ 'bills.reject' | transloco }}
        </button>
      </span>
      @if (shown()) {
        <p class="meta last">
          {{
            'bills.proposalSource'
              | transloco: { account: p.account, more: p.category && budgeting() ? ', ' + p.category : '' }
          }}
          @for (c of p.charges; track $index; let last = $last) {
            <span class="nowrap num">{{ c.date | day }} {{ abs(c.amount) | money }}</span
            >{{ last ? '.' : ', ' }}
          }
          {{ 'bills.nextAround' | transloco: { next: (p.next | day) } }}
        </p>
      }
    </form>
  `,
  styles: `
    :host {
      display: block;
    }
    form {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: 4px 12px;
      padding: 12px 0;
    }
    :host(:first-child) form {
      padding-top: 0;
    }
    :host(:last-child) form {
      padding-bottom: 0;
    }
    :host(:not(:first-child)) {
      border-top: 1px solid var(--line);
    }
    .open {
      overflow: hidden;
    }
    .name {
      display: block;
      overflow-wrap: anywhere;
    }
    .amount {
      text-align: right;
      white-space: nowrap;
    }
    .acts {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 12px;
    }
    /* The button beside it already ends the card at its padding; a link laid over it would stand lower. */
    .acts > .v-link {
      margin-bottom: 0;
    }
    @media (max-width: 359px) {
      .meta,
      .acts {
        grid-column: 1 / -1;
      }
    }
    .last {
      grid-column: 1 / -1;
      margin: 0;
    }
  `,
})
export class BillProposal {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly proposal = input.required<Proposal>();
  readonly saved = output<string>();
  /** Without a budget the category of the charges is not named. */
  protected readonly budgeting = inject(Features).budgeting;

  protected readonly cycle = computed(() => cycleLabel(this.proposal().cycle).toLowerCase());
  protected readonly abs = Math.abs;
  protected readonly shown = signal(false);
  protected readonly dayNumber = computed(() => Number(this.proposal().next.slice(8)));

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
