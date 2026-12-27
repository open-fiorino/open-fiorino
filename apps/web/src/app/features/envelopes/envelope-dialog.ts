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
import { Api, get, latest } from '../../core/api';
import { tr } from '../../core/i18n';
import { attempt, type Note } from '../../core/submit';
import {
  Actions,
  Button,
  DayPipe,
  Dialog,
  Icon,
  money,
  MoneyPipe,
  monthsOf,
  Notice,
  type Option,
  Segmented,
  Stepper,
} from '../../ui';
import { IconMark } from './icon-mark';
import type { EnvelopeView } from './model';

/** From `envelopes/3/shops`. */
export interface Shops {
  words: { id: number; pattern: string }[];
  learned: { key: string; name: string }[];
  recent: { id: number; date: string; name: string; amount: number; currency: string; canChange: boolean }[];
}
export type Purchase = Shops['recent'][number];

/** One envelope: what is left, its amount, what happens to the rest, and the last purchases. */
@Component({
  selector: 'app-envelope-dialog',
  imports: [
    Actions,
    Button,
    DayPipe,
    Dialog,
    Icon,
    IconMark,
    MoneyPipe,
    Notice,
    Segmented,
    Stepper,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (envelope(); as e) {
      <ui-dialog [heading]="e.name" [(open)]="open">
        <div class="top">
          <app-icon-mark [icon]="e.icon" [color]="e.color" />
          <div>
            <strong class="big num" [class.down]="e.over">{{ (e.over ? -e.left : e.left) | money }}</strong>
            <span class="meta">{{ under() }}</span>
          </div>
        </div>
        @if (note(); as n) {
          <ui-notice [kind]="n.kind">{{ n.text }}</ui-notice>
        }
        @if (canWrite()) {
          <div class="field">
            <span class="meta">{{ 'envelopes.amountFrom' | transloco: { month: monthOf() } }}</span>
            <div class="row">
              <ui-stepper [label]="'envelopes.amountOf' | transloco: { name: e.name }" [(value)]="amount" />
              @if (changed()) {
                <button uiButton type="button" [busy]="busy()" (click)="save(e)">
                  {{ 'common.save' | transloco }}
                </button>
              }
            </div>
          </div>
          <div class="field">
            <span class="meta">{{ 'envelopes.whenLeft' | transloco }}</span>
            <ui-segmented
              [label]="'envelopes.whenLeft' | transloco"
              [options]="rests"
              [value]="e.keep ? 'keep' : 'back'"
              (valueChange)="setKeep(e, $event === 'keep')"
            />
          </div>
        }
        @if (shops()?.recent?.length) {
          <section>
            <h3>{{ 'envelopes.lastPurchases' | transloco }}</h3>
            <ul>
              @for (t of shops()!.recent; track t.id) {
                <li>
                  @if (canWrite() && moving() && t.canChange) {
                    <button
                      type="button"
                      [attr.aria-label]="'envelopes.moveOne' | transloco: { name: t.name }"
                      (click)="exception.emit(t)"
                    >
                      <span class="who"
                        >{{ t.name }} <span class="meta">{{ t.date | day }}</span></span
                      >
                      <span class="num">{{ t.amount | money: '' : t.currency }}</span>
                    </button>
                  } @else {
                    <span class="line">
                      <span class="who"
                        >{{ t.name }} <span class="meta">{{ t.date | day }}</span></span
                      >
                      <span class="num">{{ t.amount | money: '' : t.currency }}</span>
                    </span>
                  }
                </li>
              }
            </ul>
          </section>
        }
        <ui-actions>
          @if (canWrite() && moving()) {
            @if (e.over) {
              <button uiButton type="button" (click)="cover.emit(e)">
                {{ 'envelopes.addMissing' | transloco: { amount: (-e.left | money) } }}
              </button>
            } @else if (e.left > 0) {
              <button uiButton type="button" (click)="give.emit(e)">
                {{ 'envelopes.moveMoney' | transloco }}
              </button>
            }
          }
          <button uiButton="secondary" type="button" (click)="edit.emit(e)">
            <ui-icon [name]="canWrite() ? 'edit' : 'list'" />{{
              canWrite() ? ('common.change' | transloco) : ('envelopes.whatGoesHere' | transloco)
            }}
          </button>
        </ui-actions>
      </ui-dialog>
    }
  `,
  styles: `
    .top {
      display: flex;
      align-items: center;
      gap: 14px;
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
    .field,
    section {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    h3 {
      font-size: var(--type-m);
    }
    ul {
      margin: 0 -8px;
      padding: 0;
      list-style: none;
    }
    li + li {
      border-top: 1px solid var(--line);
    }
    li button,
    .line {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      width: 100%;
      min-height: 44px;
      align-items: center;
      padding: 6px 8px;
      border: 0;
      border-radius: var(--radius-s);
      background: none;
      text-align: left;
    }
    li button:hover {
      background: var(--sunk);
    }
    .who {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .num {
      white-space: nowrap;
    }
  `,
})
export class EnvelopeDialog {
  private readonly api = inject(Api);
  readonly open = model(false);
  readonly envelope = input<EnvelopeView | null>(null);
  readonly month = input.required<string>();
  readonly canWrite = input(false);
  /** Money moves and purchases sent elsewhere; off where the envelope is only set up. */
  readonly moving = input(true);
  /** After a change that saved; the text says what. */
  readonly saved = output<string>();
  /** "Dołóż …": it is short of money. */
  readonly cover = output<EnvelopeView>();
  readonly give = output<EnvelopeView>();
  readonly edit = output<EnvelopeView>();
  readonly exception = output<Purchase>();

  protected readonly rests: Option<string>[] = [
    { value: 'back', label: tr('envelopes.goesBack') },
    { value: 'keep', label: tr('envelopes.staysHere') },
  ];
  protected readonly amount = signal<number | null>(null);
  protected readonly busy = signal(false);
  protected readonly note = signal<Note | null>(null);
  protected readonly changed = computed(() => (this.amount() ?? 0) !== this.envelope()?.base);
  protected readonly monthOf = computed(() => monthsOf()[Number(this.month().slice(5)) - 1]!);
  private readonly answer = get<Shops>(() =>
    this.open() && this.envelope() ? { url: `envelopes/${this.envelope()!.id}/shops` } : undefined,
  );
  protected readonly shops = latest(this.answer);

  protected readonly under = computed(() => {
    const e = this.envelope()!;
    const more = e.carried ? tr('envelopes.withCarried', { amount: money(e.carried) }) : '';
    const person = e.person ? tr('envelopes.forPerson', { person: e.person }) : '';
    return (
      (e.over ? tr('envelopes.tooMuch') : tr('envelopes.leftOf', { amount: money(e.amount + e.carried) })) +
      more +
      person
    );
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      const base = this.envelope()?.base ?? null;
      untracked(() => {
        this.amount.set(base);
        this.note.set(null);
      });
    });
  }

  protected async save(e: EnvelopeView) {
    this.busy.set(true);
    const amount = this.amount() ?? 0;
    const ok = await attempt(this.note, () =>
      this.api.put('envelopes/amounts', {
        month: this.month(),
        following: true,
        envelopes: [{ id: e.id, amount }],
      }),
    );
    this.busy.set(false);
    if (ok) this.saved.emit(tr('envelopes.amountSaved', { name: e.name, amount: money(amount) }));
  }

  protected async setKeep(e: EnvelopeView, keep: boolean) {
    if (keep === e.keep) return;
    if (await attempt(this.note, () => this.api.patch(`envelopes/${e.id}`, { keep }))) this.saved.emit('');
  }
}
