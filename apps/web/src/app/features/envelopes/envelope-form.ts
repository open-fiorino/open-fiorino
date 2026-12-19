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
import { Api, get } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Check, Dialog, Field, Form, longMonth, Segmented, UiInput } from '../../ui';
import { type BufferView, type EnvelopeView, type Group, GROUPS } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** New envelope, or a change of name, group, plan and categories. */
@Component({
  selector: 'app-envelope-form',
  imports: [TranslocoPipe, Actions, Button, Check, Dialog, Field, Form, FormsModule, Segmented, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog
      [heading]="envelope() ? ('envelopes.edit' | transloco) : ('envelopes.new' | transloco)"
      [(open)]="open"
    >
      <form [uiForm]="form" (submitted)="save()">
        <div class="form-grid">
          <ui-field [label]="'common.name' | transloco"
            ><input uiInput name="name" required maxlength="40" [(ngModel)]="name"
          /></ui-field>
          <ui-field [label]="'envelopes.forWhom' | transloco">
            <select uiInput name="userId" [(ngModel)]="userId">
              <option [ngValue]="null">{{ 'common.wholeHousehold' | transloco }}</option>
              @for (p of people(); track p.id) {
                <option [ngValue]="p.id">{{ p.name }}</option>
              }
            </select>
          </ui-field>
          <ui-field
            [label]="'common.plan' | transloco"
            [suffix]="'common.currency' | transloco"
            [hint]="'envelopes.inMonth' | transloco: { monthLabel: monthLabel() }"
          >
            <input
              uiInput
              name="plan"
              type="number"
              inputmode="decimal"
              min="0"
              step="0.01"
              required
              [(ngModel)]="plan"
            />
          </ui-field>
        </div>
        @if (canMarkBuffer()) {
          <ui-check
            [label]="'envelopes.thisIsBuffer' | transloco"
            [hint]="'envelopes.bufferExplained' | transloco"
            [(checked)]="buffer"
          />
        }
        @if (!buffer()) {
          <ui-segmented [label]="'envelopes.group' | transloco" [options]="groups" [(value)]="group" />
          <fieldset>
            <legend>{{ 'envelopes.categories' | transloco }}</legend>
            <div class="checks">
              @for (c of free(); track c.id) {
                <ui-check
                  [label]="c.name"
                  [checked]="picked().has(c.id)"
                  (checkedChange)="toggle(c.id, $event)"
                />
              } @empty {
                <p class="meta">{{ 'envelopes.allTaken' | transloco }}</p>
              }
            </div>
            @if (taken().length) {
              <p class="meta">
                {{ 'envelopes.takenBy' | transloco: { names: taken().join(', ') } }}
              </p>
            }
          </fieldset>
        }
        <ui-actions
          ><button uiButton [busy]="form.busy()">
            {{ envelope() ? ('common.save' | transloco) : ('envelopes.add' | transloco) }}
          </button></ui-actions
        >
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
      font-weight: 500;
    }
    .checks {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(210px, 100%), 1fr));
      column-gap: 16px;
    }
  `,
})
export class EnvelopeForm {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly open = model(false);
  /** The envelope to change; none for a new one. */
  readonly envelope = input<EnvelopeView | null>(null);
  readonly envelopes = input<EnvelopeView[]>([]);
  readonly categories = input<{ id: number; name: string }[]>([]);
  /** The household's Buffer; a new one can be marked only while there is none. */
  readonly bufferOf = input<BufferView | null>(null, { alias: 'buffer' });
  readonly month = input.required<string>();
  readonly saved = output<string>();

  protected readonly groups = GROUPS;
  protected readonly name = signal('');
  protected readonly plan = signal<number | null>(null);
  protected readonly group = signal<Group>('daily');
  protected readonly picked = signal(new Set<number>());
  protected readonly userId = signal<number | null>(null);
  protected readonly buffer = signal(false);
  protected readonly canMarkBuffer = computed(() => !this.bufferOf() || !!this.envelope()?.buffer);
  /** People of the household an envelope or jar can be for; read only while the form is open. */
  private readonly household = get<{ people: { id: number; name: string; disabled: boolean }[] }>(() =>
    this.open() ? { url: 'household' } : undefined,
  );
  protected readonly people = computed(() =>
    (this.household.value()?.people ?? []).filter((p) => !p.disabled),
  );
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
      .map((c) => (this.owner().get(c.id) === c.name ? c.name : `${c.name} (${this.owner().get(c.id)})`)),
  );

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const e = this.envelope();
        this.name.set(e?.name ?? '');
        this.plan.set(e ? e.plan : null);
        this.group.set(e?.group ?? 'daily');
        this.userId.set(e?.userId ?? null);
        this.buffer.set(!!e?.buffer);
        this.picked.set(new Set(e?.categories.map((c) => c.id)));
        this.form.reset();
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
    const e = this.envelope();
    const body = {
      name: this.name(),
      group: this.group(),
      plan: Number(this.plan()),
      month: this.month(),
      categoryIds: this.buffer() ? [] : [...this.picked()],
      userId: this.userId(),
      ...(this.canMarkBuffer() ? { buffer: this.buffer() } : {}),
    };
    const ok = await this.form.run(() =>
      e ? this.api.patch(`envelopes/${e.id}`, body) : this.api.post('envelopes', body),
    );
    if (!ok) return;
    this.open.set(false);
    this.saved.emit(e ? tr('envelopes.saved') : tr('envelopes.added', { name: body.name.trim() }));
  }
}
