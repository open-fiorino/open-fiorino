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
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api';
import { tr } from '../../core/i18n';
import { attempt, type Note } from '../../core/submit';
import {
  Actions,
  Button,
  Dialog,
  Icon,
  Jar,
  longMonth,
  money,
  MoneyPipe,
  monthsOf,
  Notice,
  Stepper,
} from '../../ui';
import { pace } from '../savings/model';
import type { JarView } from './model';

/** One jar: what it has, how it goes to its goal, and its monthly amount. */
@Component({
  selector: 'app-envelope-jar',
  imports: [Actions, Button, Dialog, Icon, Jar, MoneyPipe, Notice, Stepper, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (jar(); as j) {
      <ui-dialog [heading]="j.name" [(open)]="open">
        <div class="top">
          <ui-jar [level]="j.target ? j.saved / j.target : null" />
          <div>
            <strong class="big num">{{ j.saved | money }}</strong>
            <span class="meta">{{ under() }}</span>
          </div>
        </div>
        @if (note(); as n) {
          <ui-notice [kind]="n.kind">{{ n.text }}</ui-notice>
        }
        @if (canWrite()) {
          <div class="field">
            <span class="meta">{{ 'envelopes.monthlyFrom' | transloco: { month: monthOf() } }}</span>
            <div class="row">
              <ui-stepper [label]="'envelopes.amountOf' | transloco: { name: j.name }" [(value)]="amount" />
              @if (changed()) {
                <button uiButton type="button" [busy]="busy()" (click)="save(j)">
                  {{ 'common.save' | transloco }}
                </button>
              }
            </div>
          </div>
        }
        @if (text(); as t) {
          <p [class.down]="j.late > 0 || j.overdue">{{ t }}</p>
        }
        @if (canWrite()) {
          <ui-actions>
            @if (j.saved > 0) {
              <button uiButton type="button" (click)="give.emit(j)">
                {{ 'envelopes.moveMoney' | transloco }}
              </button>
            }
            <button uiButton="secondary" type="button" (click)="edit.emit(j)">
              <ui-icon name="edit" />{{ 'common.change' | transloco }}
            </button>
          </ui-actions>
        }
      </ui-dialog>
    }
  `,
  styles: `
    .top {
      display: flex;
      align-items: center;
      gap: 18px;
    }
    .top > div {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .big {
      font-size: var(--type-2xl);
      line-height: 1.2;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
  `,
})
export class JarDialog {
  private readonly api = inject(Api);
  readonly open = model(false);
  readonly jar = input<JarView | null>(null);
  readonly month = input.required<string>();
  readonly canWrite = input(false);
  readonly saved = output<string>();
  readonly give = output<JarView>();
  readonly edit = output<JarView>();

  protected readonly amount = signal<number | null>(null);
  protected readonly busy = signal(false);
  protected readonly note = signal<Note | null>(null);
  protected readonly changed = computed(() => (this.amount() ?? 0) !== this.jar()?.monthly);
  protected readonly monthOf = computed(() => monthsOf()[Number(this.month().slice(5)) - 1]!);
  protected readonly text = computed(() => pace(this.jar()!));
  protected readonly under = computed(() => {
    const j = this.jar()!;
    if (j.target === null) return tr('envelopes.noGoal');
    const due = j.due ? `, ${longMonth(j.due)}` : '';
    return tr('envelopes.ofGoal', { amount: money(j.target) }) + due;
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      const monthly = this.jar()?.monthly ?? null;
      untracked(() => {
        this.amount.set(monthly);
        this.note.set(null);
      });
    });
  }

  protected async save(j: JarView) {
    this.busy.set(true);
    const amount = this.amount() ?? 0;
    const ok = await attempt(this.note, () =>
      this.api.put('envelopes/amounts', {
        month: this.month(),
        following: true,
        jars: [{ id: j.id, amount }],
      }),
    );
    this.busy.set(false);
    if (ok) this.saved.emit(tr('envelopes.amountSaved', { name: j.name, amount: money(amount) }));
  }
}
