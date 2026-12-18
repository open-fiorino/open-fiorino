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
import { Button, Check, Dialog, Field, longMonth, Notice, Segmented, UiInput } from '../../ui';
import { type EnvelopeView, type Group, GROUPS } from './model';

/** New envelope, or a change of name, group, plan and categories. */
@Component({
  selector: 'app-envelope-form',
  imports: [Button, Check, Dialog, Field, FormsModule, Notice, Segmented, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="envelope() ? 'Zmień kopertę' : 'Nowa koperta'" [(open)]="open">
      <form class="stack" (ngSubmit)="save()">
        <div class="form-grid">
          <ui-field label="Nazwa"><input uiInput name="name" [(ngModel)]="name" maxlength="40" /></ui-field>
          <ui-field label="Plan" suffix="zł" [hint]="'na ' + monthLabel()">
            <input
              uiInput
              name="plan"
              type="number"
              inputmode="decimal"
              min="0"
              step="0.01"
              [(ngModel)]="plan"
            />
          </ui-field>
        </div>
        <ui-segmented label="Grupa" [options]="groups" [(value)]="group" />
        <fieldset>
          <legend>Kategorie, które liczą się do koperty</legend>
          @for (c of free(); track c.id) {
            <ui-check
              [label]="c.name"
              [checked]="picked().has(c.id)"
              (checkedChange)="toggle(c.id, $event)"
            />
          } @empty {
            <p class="meta">Wszystkie kategorie są już w kopertach.</p>
          }
          @if (taken().length) {
            <p class="meta">
              Już w innych kopertach: {{ taken().join(', ') }}. Kategoria należy do jednej koperty.
            </p>
          }
        </fieldset>
        @if (error()) {
          <ui-notice kind="error">{{ error() }}</ui-notice>
        }
        <div class="row">
          <button uiButton type="submit" [busy]="busy()">
            {{ envelope() ? 'Zapisz' : 'Dodaj kopertę' }}
          </button>
        </div>
      </form>
    </ui-dialog>
  `,
  styles: `
    fieldset {
      display: flex;
      flex-direction: column;
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
    }
    legend {
      margin-bottom: 4px;
      padding: 0;
      font-weight: 600;
    }
    fieldset ui-check + ui-check {
      border-top: 1px solid var(--sunk);
    }
  `,
})
export class EnvelopeForm {
  private readonly api = inject(Api);
  readonly open = model(false);
  /** The envelope to change; none for a new one. */
  readonly envelope = input<EnvelopeView | null>(null);
  readonly envelopes = input<EnvelopeView[]>([]);
  readonly categories = input<{ id: number; name: string }[]>([]);
  readonly month = input.required<string>();
  readonly saved = output<string>();

  protected readonly groups = GROUPS;
  protected readonly name = signal('');
  protected readonly plan = signal<number | null>(null);
  protected readonly group = signal<Group>('daily');
  protected readonly picked = signal(new Set<number>());
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly monthLabel = computed(() => longMonth(this.month()));

  private readonly owner = computed(() => {
    const own = new Map<number, string>();
    for (const e of this.envelopes()) {
      if (e.id === this.envelope()?.id) continue;
      for (const c of e.categories) own.set(c.id, e.name);
    }
    return own;
  });
  protected readonly free = computed(() => this.categories().filter((c) => !this.owner().has(c.id)));
  protected readonly taken = computed(() =>
    this.categories()
      .filter((c) => this.owner().has(c.id))
      .map((c) => `${c.name} (${this.owner().get(c.id)})`),
  );

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const e = this.envelope();
        this.name.set(e?.name ?? '');
        this.plan.set(e ? e.plan : null);
        this.group.set(e?.group ?? 'daily');
        this.picked.set(new Set(e?.categories.map((c) => c.id)));
        this.error.set('');
      });
    });
  }

  protected toggle(id: number, on: boolean) {
    this.picked.update((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  protected async save() {
    const plan = Number(this.plan() ?? 0);
    if (!this.name().trim()) {
      this.error.set('Podaj nazwę koperty.');
      return;
    }
    if (!(plan >= 0)) {
      this.error.set('Plan nie może być ujemny.');
      return;
    }
    const body = {
      name: this.name(),
      group: this.group(),
      plan,
      month: this.month(),
      categoryIds: [...this.picked()],
    };
    this.busy.set(true);
    this.error.set('');
    try {
      const e = this.envelope();
      if (e) await this.api.patch(`envelopes/${e.id}`, body);
      else await this.api.post('envelopes', body);
      this.open.set(false);
      this.saved.emit(e ? 'Koperta zapisana.' : `Koperta ${body.name.trim()} dodana.`);
    } catch (err) {
      this.error.set(errorText(err));
    }
    this.busy.set(false);
  }
}
