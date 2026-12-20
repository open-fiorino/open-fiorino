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
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { today } from '../../core/today';
import {
  Actions,
  Button,
  Card,
  Details,
  Dialog,
  Field,
  Form,
  longMonth,
  Meter,
  money,
  MoneyPipe,
  percent,
  plural,
  Stat,
  Stats,
  UiInput,
} from '../../ui';
import { InvestmentsStore } from './store';

interface Goal {
  amount: number;
  month: string;
  /** Typed; null: the average of past payments. */
  monthly: number | null;
  yearly: number;
}
interface Pace {
  monthly: number;
  months: number;
}
interface GoalView {
  goal: Goal | null;
  value: number;
  pace: Pace | null;
  silent: string[];
  outlook: {
    status: 'reached' | 'onTime' | 'late' | 'passed' | 'unknown';
    reached: string | null;
    needed: number | null;
  } | null;
}

/** Sets, changes and removes the goal. */
@Component({
  selector: 'app-goal-dialog',
  imports: [Actions, Button, Dialog, Field, Form, FormsModule, TranslocoPipe, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'investments.goal' | transloco" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <div class="form-grid">
          <ui-field [label]="'investments.goalAmount' | transloco" [suffix]="'common.currency' | transloco">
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
          <ui-field [label]="'investments.goalMonth' | transloco">
            <input uiInput name="month" type="month" required [min]="earliest" [(ngModel)]="month" />
          </ui-field>
          <ui-field
            [label]="'investments.goalMonthly' | transloco"
            [suffix]="'common.currency' | transloco"
            [hint]="monthlyHint()"
          >
            <input
              uiInput
              name="monthly"
              type="number"
              inputmode="decimal"
              min="0"
              step="0.01"
              [required]="!pace()"
              [(ngModel)]="monthly"
            />
          </ui-field>
          <ui-field
            [label]="'investments.goalYearly' | transloco"
            suffix="%"
            [hint]="'investments.goalYearlyHint' | transloco"
          >
            <input
              uiInput
              name="yearly"
              type="number"
              inputmode="decimal"
              min="0"
              max="30"
              step="0.1"
              [(ngModel)]="yearly"
            />
          </ui-field>
        </div>
        <ui-actions>
          <button uiButton [busy]="form.busy()">{{ 'common.save' | transloco }}</button>
          @if (goal()) {
            <button uiButton="secondary" type="button" (click)="remove()">
              {{ 'investments.removeGoal' | transloco }}
            </button>
          }
        </ui-actions>
      </form>
    </ui-dialog>
  `,
})
export class GoalDialog {
  private readonly api = inject(Api);
  readonly goal = input<Goal | null>(null);
  readonly pace = input<Pace | null>(null);
  readonly silent = input<string[]>([]);
  readonly open = model(false);
  readonly saved = output();
  protected readonly form = new Submit();
  protected readonly amount = signal<number | null>(null);
  protected readonly month = signal('');
  protected readonly monthly = signal<number | null>(null);
  protected readonly yearly = signal<number | null>(0);
  protected readonly earliest = today().slice(0, 7);
  protected readonly monthlyHint = computed(() => {
    const p = this.pace();
    if (p) return tr('investments.goalMonthlyHint', { average: money(p.monthly) });
    return this.silent().length
      ? tr('investments.goalSilent', { names: this.silent().join(', ') })
      : tr('investments.goalNoHistory');
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const g = this.goal();
        this.amount.set(g?.amount ?? null);
        this.month.set(g?.month ?? '');
        this.monthly.set(g?.monthly ?? null);
        this.yearly.set(g?.yearly ?? 0);
        this.form.reset();
      });
    });
  }

  protected async save() {
    const body = {
      amount: Number(this.amount()),
      month: this.month(),
      monthly: this.monthly() === null ? null : Number(this.monthly()),
      yearly: Number(this.yearly() ?? 0),
    };
    await this.done(() => this.api.put('investments/goal', body));
  }
  protected remove() {
    return this.done(() => this.api.delete('investments/goal'));
  }
  private async done(work: () => Promise<unknown>) {
    if (!(await this.form.run(work))) return;
    this.open.set(false);
    this.saved.emit();
  }
}

/** An amount and a month to reach it by, and whether the home will at the present pace. */
@Component({
  selector: 'app-goal-card',
  imports: [Button, Card, Details, GoalDialog, Meter, MoneyPipe, Stat, Stats, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (v(); as v) {
      @if (v.goal; as g) {
        <ui-card [heading]="heading()" [lead]="message()" data-testid="goal">
          @if (canWrite()) {
            <button uiCardActions uiButton="link" type="button" (click)="editing.set(true)">
              {{ 'investments.changeGoal' | transloco }}
            </button>
          }
          <ui-meter [parts]="[{ share: share() }]" />
          <ui-stats>
            <ui-stat
              [label]="'investments.goalNow' | transloco"
              [note]="'investments.goalPart' | transloco: { part: part() }"
              >{{ v.value | money }}</ui-stat
            >
            @if (v.outlook!.reached; as reached) {
              <ui-stat
                [label]="'investments.goalReachedIn' | transloco"
                [note]="paceNote()"
                [tone]="v.outlook!.status === 'onTime' ? 'up' : 'down'"
                >{{ longMonth(reached) }}</ui-stat
              >
            }
            @if (v.outlook!.needed; as needed) {
              <ui-stat
                [label]="'investments.goalNeeded' | transloco"
                [note]="'investments.goalNeededNote' | transloco"
                >{{ needed | money }}</ui-stat
              >
            }
          </ui-stats>
          <ui-details [label]="'common.howWeCount' | transloco">
            <p>{{ 'investments.goalExplained' | transloco }}</p>
            <p>{{ 'investments.goalPaceExplained' | transloco }}</p>
            <p>{{ 'investments.goalReturnExplained' | transloco }}</p>
          </ui-details>
        </ui-card>
      } @else if (canWrite()) {
        <ui-card
          [heading]="'investments.goal' | transloco"
          [lead]="'investments.goalLead' | transloco"
          data-testid="goal"
        >
          <button uiCardActions uiButton="secondary" type="button" (click)="editing.set(true)">
            {{ 'investments.setGoal' | transloco }}
          </button>
        </ui-card>
      }
      <app-goal-dialog
        [goal]="v.goal"
        [pace]="v.pace"
        [silent]="v.silent"
        [(open)]="editing"
        (saved)="view.reload()"
      />
    }
  `,
  styles: `
    :host:empty {
      display: none;
    }
  `,
})
export class GoalCard {
  private readonly store = inject(InvestmentsStore);
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly longMonth = longMonth;
  protected readonly editing = signal(false);
  protected readonly view = get<GoalView>(() => {
    this.store.version();
    return { url: 'investments/goal' };
  });
  protected readonly v = latest(this.view);
  private readonly goal = computed(() => this.v()!.goal!);
  protected readonly heading = computed(() =>
    tr('investments.goalTitle', {
      amount: money(this.goal().amount, { digits: 0 }),
      month: longMonth(this.goal().month),
    }),
  );
  protected readonly share = computed(() => Math.min(1, this.v()!.value / this.goal().amount));
  /** Never a whole before it is one. */
  protected readonly part = computed(() =>
    percent(this.share() < 1 ? Math.floor(this.share() * 1000) / 1000 : 1, {
      digits: this.share() < 1 ? 1 : 0,
    }),
  );
  protected readonly message = computed(() => {
    const { status, reached } = this.v()!.outlook!;
    if (status === 'reached') return tr('investments.goalReached');
    if (status === 'passed') return tr('investments.goalPassed');
    if (status === 'onTime') return tr('investments.goalOnTime');
    if (status === 'unknown')
      return this.v()!.silent.length
        ? tr('investments.goalSilent', { names: this.v()!.silent.join(', ') })
        : tr('investments.goalNoHistory');
    return reached ? tr('investments.goalLate') : tr('investments.goalNever');
  });
  protected readonly paceNote = computed(() => {
    const { monthly, yearly } = this.goal();
    const pace = this.v()!.pace;
    const said =
      monthly === null && pace
        ? tr('investments.goalPaceOf', {
            monthly: money(pace.monthly),
            months: plural(pace.months, 'common.monthCount'),
          })
        : tr('investments.goalPaceTyped', { monthly: money(monthly ?? 0) });
    return yearly ? tr('investments.goalWithReturn', { said, yearly: percent(yearly / 100) }) : said;
  });
}
