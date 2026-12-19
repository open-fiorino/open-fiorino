import { ChangeDetectionStrategy, Component, computed, inject, input, model, output } from '@angular/core';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Button, money } from '../../ui';
import { coverAmount, type Covered } from './model';
import { TranslocoPipe } from '@jsverse/transloco';

/**
 * "Top up from the Buffer": moves plan from the Buffer to what is over plan (or one envelope that needs an amount),
 * then says what is left in the Buffer and offers "Undo". Used on Envelopes, Dashboard and Bills.
 */
@Component({
  selector: 'app-buffer-cover',
  imports: [TranslocoPipe, Button],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (done(); as d) {
      <span class="status" role="status">{{
        'envelopes.coveredFromBuffer' | transloco: { total: money(d.total), left: money(d.left) }
      }}</span>
      <button uiButton="secondary" [small]="true" type="button" [busy]="form.busy()" (click)="undo(d)">
        {{ 'common.undo' | transloco }}
      </button>
    } @else {
      <button
        uiButton
        [small]="true"
        type="button"
        [disabled]="amount() <= 0"
        [busy]="form.busy()"
        (click)="cover()"
      >
        {{
          amount() > 0
            ? ('envelopes.coverFromBuffer' | transloco: { amount: money(amount()) })
            : ('envelopes.bufferEmpty' | transloco)
        }}
      </button>
    }
    @if (form.message()) {
      <span class="error" role="alert">{{ form.message() }}</span>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .status {
      flex: 1 1 220px;
      min-width: 0;
    }
    .error {
      flex-basis: 100%;
      color: var(--down);
    }
  `,
})
export class BufferCover {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  protected readonly money = money;
  readonly month = input.required<string>();
  /** What the Buffer has in that month. */
  readonly left = input.required<number>();
  /** What is missing: the overspend of the month, or of one envelope. */
  readonly need = input.required<number>();
  /** Only this envelope; without it every envelope over plan. */
  readonly envelopeId = input<number | null>(null);
  readonly changed = output<void>();

  protected readonly amount = computed(() => coverAmount(this.left(), this.need()));
  /** The last cover, kept by the page so "Undo" stays after nothing is over plan any more. */
  readonly done = model<Covered | null>(null);

  protected async cover() {
    const id = this.envelopeId();
    const body = { month: this.month(), ...(id ? { id, amount: this.need() } : {}) };
    let r: Covered | undefined;
    if (!(await this.form.run(async () => (r = await this.api.post<Covered>('envelopes/cover', body)))))
      return;
    this.done.set(r!);
    this.changed.emit();
  }

  protected async undo(d: Covered) {
    const body = { month: this.month(), moves: d.moves };
    if (!(await this.form.run(() => this.api.post('envelopes/uncover', body)))) return;
    this.done.set(null);
    this.changed.emit();
  }
}
