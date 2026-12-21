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
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api';
import { tr } from '../../core/i18n';
import { attempt, type Note } from '../../core/submit';
import { DayPipe, Dialog, MoneyPipe, Notice } from '../../ui';
import type { Purchase } from './envelope-dialog';
import type { EnvelopeView } from './model';

/** One purchase to another envelope, as an exception: the next ones of that shop go where they did. */
@Component({
  selector: 'app-move-purchase',
  imports: [DayPipe, Dialog, MoneyPipe, Notice, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (purchase(); as p) {
      <ui-dialog [heading]="'envelopes.movePurchase' | transloco" [(open)]="open">
        <div>
          <strong class="shop">{{ p.name }}</strong>
          <span class="meta num">{{ p.amount | money: '' : p.currency }}, {{ p.date | day }}</span>
        </div>
        @if (note(); as n) {
          <ui-notice [kind]="n.kind">{{ n.text }}</ui-notice>
        }
        <div class="chips" role="group" [attr.aria-label]="'envelopes.whichEnvelope' | transloco">
          @for (e of others(); track e.id) {
            <button type="button" [disabled]="busy()" (click)="send(p, e)">
              <span class="dot" [style.background]="'var(--env-' + e.color + ')'"></span>{{ e.name }}
            </button>
          }
        </div>
        <p class="meta">{{ 'envelopes.onlyThisOne' | transloco: { name: from()?.name ?? '' } }}</p>
      </ui-dialog>
    }
  `,
  styles: `
    .shop {
      display: block;
      font-size: var(--type-xl);
      overflow-wrap: anywhere;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .chips button {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-height: 44px;
      padding: 0 14px;
      border: 1px solid var(--field);
      border-radius: var(--round);
      background: var(--card);
    }
    .chips button:hover {
      background: var(--sunk);
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: var(--round);
    }
  `,
})
export class MovePurchase {
  private readonly api = inject(Api);
  readonly open = model(false);
  readonly purchase = input<Purchase | null>(null);
  readonly from = input<EnvelopeView | null>(null);
  readonly envelopes = input<EnvelopeView[]>([]);
  readonly saved = output<string>();

  /** An envelope from before one was one category has no single place to put it in. */
  protected readonly others = computed(() =>
    this.envelopes().filter((e) => e.id !== this.from()?.id && e.categories.length === 1),
  );
  protected readonly busy = signal(false);
  protected readonly note = signal<Note | null>(null);

  constructor() {
    effect(() => {
      if (this.open()) this.note.set(null);
    });
  }

  protected async send(p: Purchase, e: EnvelopeView) {
    this.busy.set(true);
    const ok = await attempt(this.note, () =>
      this.api.patch(`bank/transactions/${p.id}`, { categoryId: e.categories[0]!.id, once: true }),
    );
    this.busy.set(false);
    if (!ok) return;
    this.open.set(false);
    this.saved.emit(tr('envelopes.purchaseMoved', { name: p.name, envelope: e.name }));
  }
}
