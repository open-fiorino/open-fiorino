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
import { Api } from '../../core/api';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, Icon, money, MoneyPipe, UiInput, UiNumber } from '../../ui';
import { IconMark } from './icon-mark';
import { type Place, proposed } from './model';

export interface Moved {
  text: string;
  /** Takes it back. */
  undo: () => Promise<unknown>;
}

/**
 * Money from one place to another. With both ends known it asks only how much; without the target where to; without
 * the source where from, listing only places that have enough.
 */
@Component({
  selector: 'app-money-move',
  imports: [
    Actions,
    Button,
    Dialog,
    Field,
    Form,
    FormsModule,
    Icon,
    IconMark,
    MoneyPipe,
    TranslocoPipe,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="heading()" [(open)]="open">
      @if (from() && to()) {
        @let a = from()!;
        @let b = to()!;
        <div class="ends">
          <div>
            <app-icon-mark [icon]="a.icon" [color]="a.color" /><span>{{ a.name }}</span>
            <span class="meta num">{{ a.has | money }}</span>
          </div>
          <ui-icon name="arrow" />
          <div>
            <app-icon-mark [icon]="b.icon" [color]="b.color" /><span>{{ b.name }}</span>
            <span class="meta num">{{
              b.missing ? ('envelopes.missing' | transloco: { amount: (b.missing | money) }) : (b.has | money)
            }}</span>
          </div>
        </div>
        <form [uiForm]="form" (submitted)="send(a, b)">
          <ui-field [label]="'common.amount' | transloco" [suffix]="'common.currency' | transloco">
            <input
              uiInput
              name="amount"
              uiNumber
              inputmode="decimal"
              min="0.01"
              step="0.01"
              [max]="a.has"
              required
              [(ngModel)]="amount"
            />
          </ui-field>
          <ui-actions>
            <button uiButton [busy]="form.busy()">{{ 'envelopes.move' | transloco }}</button>
          </ui-actions>
        </form>
      } @else if (from()) {
        <ul>
          @for (p of targets(); track p.key) {
            <li>
              <button type="button" (click)="to.set(p)">
                <app-icon-mark [icon]="p.icon" [color]="p.color" /><strong>{{ p.name }}</strong>
                <span class="meta num">{{
                  p.missing
                    ? ('envelopes.missing' | transloco: { amount: (p.missing | money) })
                    : (p.has | money)
                }}</span>
              </button>
            </li>
          }
        </ul>
      } @else if (to(); as b) {
        <ul>
          @for (p of sources(); track p.key) {
            <li>
              <button type="button" [disabled]="form.busy()" (click)="cover(p, b)">
                <app-icon-mark [icon]="p.icon" [color]="p.color" /><strong>{{ p.name }}</strong>
                <span class="num">{{ p.has | money }}</span>
              </button>
            </li>
          } @empty {
            <li class="none">{{ 'envelopes.nowhereEnough' | transloco }}</li>
          }
        </ul>
        @if (form.message()) {
          <p class="down" role="alert">{{ form.message() }}</p>
        }
      }
    </ui-dialog>
  `,
  styles: `
    .ends {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      gap: 10px;
      align-items: center;
      text-align: center;
    }
    .ends > div {
      display: grid;
      justify-items: center;
      gap: 4px;
      overflow-wrap: anywhere;
    }
    ul {
      display: flex;
      flex-direction: column;
      margin: 0 -8px;
      padding: 0;
      list-style: none;
    }
    li + li {
      border-top: 1px solid var(--line);
    }
    li button {
      display: grid;
      grid-template-columns: 40px minmax(0, 1fr) auto;
      gap: 14px;
      align-items: center;
      width: 100%;
      min-height: 60px;
      padding: 8px;
      border: 0;
      border-radius: var(--radius-s);
      background: none;
      text-align: left;
      overflow-wrap: anywhere;
    }
    li button:hover {
      background: var(--bg);
    }
    .none {
      padding: 8px;
    }
  `,
})
export class MoneyMove {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly open = model(false);
  readonly month = input.required<string>();
  readonly places = input<Place[]>([]);
  /** Keys of the ends known already. */
  readonly start = input<{ from?: string; to?: string }>({});
  readonly moved = output<Moved>();

  protected readonly from = signal<Place | null>(null);
  protected readonly to = signal<Place | null>(null);
  protected readonly amount = signal<number | null>(null);

  protected readonly heading = computed(() => {
    const [from, to] = [this.from(), this.to()];
    if (from && to) return tr('envelopes.howMuch');
    if (from) return tr('envelopes.whereTo');
    return tr('envelopes.whereFrom', { amount: money(to?.missing ?? 0) });
  });
  protected readonly targets = computed(() => this.places().filter((p) => p.key !== this.from()?.key));
  protected readonly sources = computed(() =>
    this.places().filter((p) => p.key !== this.to()?.key && p.has >= (this.to()?.missing ?? 0) && p.has > 0),
  );

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const at = (key?: string) => this.places().find((p) => p.key === key) ?? null;
        this.from.set(at(this.start().from));
        this.to.set(at(this.start().to));
        this.form.reset();
      });
    });
    effect(() => {
      const [from, to] = [this.from(), this.to()];
      if (from && to) this.amount.set(proposed(from, to));
    });
  }

  protected cover(from: Place, to: Place) {
    this.amount.set(to.missing);
    return this.send(from, to);
  }

  protected async send(from: Place, to: Place) {
    const amount = Number(this.amount());
    let id = 0;
    const ok = await this.form.run(async () => {
      id = (
        await this.api.post<{ id: number }>('envelopes/moves', {
          month: this.month(),
          from: from.side,
          to: to.side,
          amount,
        })
      ).id;
    });
    if (!ok) return;
    this.open.set(false);
    this.moved.emit({
      text: tr('envelopes.movedText', { amount: money(amount), from: from.name, to: to.name }),
      undo: () => this.api.delete(`envelopes/moves/${id}`),
    });
  }
}
