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
import { Api, errorText } from '../../core/api';
import { Button, Dialog, Field, MoneyPipe, money, Notice, Stat, UiInput } from '../../ui';
import { type EnvelopeView, GROUPS, suggestedMove } from './model';

/** One envelope: how it stands, "Dołóż z …", edit and delete. */
@Component({
  selector: 'app-envelope-dialog',
  imports: [Button, Dialog, Field, FormsModule, MoneyPipe, Notice, Stat, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (envelope(); as e) {
      <ui-dialog [heading]="e.name" [(open)]="open">
        <p class="meta">{{ groupLabel() }} · {{ categoryText() }}</p>
        <p [class.down]="e.over">
          <strong>{{ status() }}</strong>
        </p>
        <div class="stats">
          <ui-stat label="Plan">{{ e.plan | money }}</ui-stat>
          <ui-stat label="Wydane">{{ e.spent | money }}</ui-stat>
          <ui-stat label="Zostało" [tone]="e.over ? 'down' : 'none'">{{ e.left | money }}</ui-stat>
        </div>

        <form class="stack move" (ngSubmit)="move(e)">
          <h3>Dołóż z innej koperty</h3>
          @if (sources().length) {
            <div class="form-grid">
              <ui-field label="Z koperty">
                <select uiInput name="source" [(ngModel)]="sourceId">
                  @for (s of sources(); track s.id) {
                    <option [ngValue]="s.id">{{ s.name }}: zostało {{ s.left | money }}</option>
                  }
                </select>
              </ui-field>
              <ui-field label="Kwota" suffix="zł">
                <input
                  uiInput
                  name="amount"
                  type="number"
                  inputmode="decimal"
                  min="0.01"
                  step="0.01"
                  [(ngModel)]="amount"
                />
              </ui-field>
            </div>
            <p class="meta">
              Plan tej koperty rośnie, a wybranej maleje. Suma planu miesiąca się nie zmienia.
            </p>
            <div class="row">
              <button uiButton type="submit" [busy]="busy()">Dołóż</button>
            </div>
          } @else {
            <p class="meta">W innych kopertach nic nie zostało.</p>
          }
        </form>

        @if (error()) {
          <ui-notice kind="error">{{ error() }}</ui-notice>
        }

        <div class="row">
          <button uiButton="secondary" type="button" (click)="edit.emit()">Zmień kopertę</button>
          @if (confirming()) {
            <button uiButton="danger" type="button" (click)="remove(e)">Usuń na pewno</button>
            <button uiButton="link" type="button" (click)="confirming.set(false)">Anuluj</button>
          } @else {
            <button uiButton="link" type="button" (click)="confirming.set(true)">Usuń kopertę</button>
          }
        </div>
      </ui-dialog>
    }
  `,
  styles: `
    .stats {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
    .move {
      padding-top: 18px;
      border-top: 1px solid var(--line);
    }
    h3 {
      font-size: 1rem;
    }
    @media (max-width: 400px) {
      .stats ::ng-deep strong {
        font-size: 1rem;
      }
    }
  `,
})
export class EnvelopeDialog {
  private readonly api = inject(Api);
  readonly open = model(false);
  readonly envelope = input<EnvelopeView | null>(null);
  readonly envelopes = input<EnvelopeView[]>([]);
  readonly month = input.required<string>();
  readonly saved = output<string>();
  readonly edit = output<void>();

  protected readonly sourceId = signal<number | null>(null);
  protected readonly amount = signal<number | null>(null);
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly confirming = signal(false);

  protected readonly sources = computed(() =>
    this.envelopes()
      .filter((s) => s.id !== this.envelope()?.id && s.left > 0)
      .sort((a, b) => b.left - a.left),
  );
  protected readonly groupLabel = computed(
    () => GROUPS.find((g) => g.value === this.envelope()?.group)?.label ?? '',
  );
  protected readonly categoryText = computed(() => {
    const c = this.envelope()?.categories ?? [];
    return c.length ? c.map((x) => x.name).join(', ') : 'bez kategorii, więc nic się tu nie liczy';
  });
  protected readonly status = computed(() => {
    const e = this.envelope();
    if (!e) return '';
    if (e.over) return `Za dużo o ${money(-e.left)}. Dołóż z innej koperty.`;
    if (!e.plan) return 'Brak planu na ten miesiąc.';
    return `Zostało ${money(e.left)} z ${money(e.plan)}.`;
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const source = this.sources()[0];
        this.sourceId.set(source?.id ?? null);
        this.amount.set(suggestedMove(this.envelope()!, source));
        this.error.set('');
        this.confirming.set(false);
      });
    });
  }

  protected async move(e: EnvelopeView) {
    const amount = Number(this.amount());
    if (!amount || amount <= 0) {
      this.error.set('Wpisz kwotę większą od zera.');
      return;
    }
    const source = this.sources().find((s) => s.id === this.sourceId());
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.post('envelopes/move', { month: this.month(), from: this.sourceId(), to: e.id, amount });
      this.open.set(false);
      this.saved.emit(`Dołożone ${money(amount)} z koperty ${source?.name ?? ''} do ${e.name}.`);
    } catch (err) {
      this.error.set(errorText(err));
    }
    this.busy.set(false);
  }

  protected async remove(e: EnvelopeView) {
    try {
      await this.api.delete(`envelopes/${e.id}`);
      this.open.set(false);
      this.saved.emit(`Koperta ${e.name} usunięta.`);
    } catch (err) {
      this.error.set(errorText(err));
    }
  }
}
