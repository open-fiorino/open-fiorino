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
import { tr } from '../../core/i18n';
import { attempt, type Note, Submit } from '../../core/submit';
import {
  Actions,
  Button,
  Dialog,
  envelopeColor,
  envelopeDark,
  Field,
  Form,
  Icon,
  type IconName,
  Notice,
  UiInput,
} from '../../ui';
import type { Shops } from './envelope-dialog';
import type { EnvelopeView } from './model';
import { ShopKinds } from './shop-kinds';

const COLORS = tr('envelopes.colors').split(', ');
export const ICONS: { name: IconName; label: string }[] = (
  [
    'envelope',
    'shopping',
    'food',
    'transport',
    'clothes',
    'health',
    'fun',
    'children',
    'home',
    'gift',
    'travel',
    'education',
    'pets',
    'sport',
    'phone',
    'energy',
    'insurance',
    'other',
  ] as const
).map((name, i) => ({ name, label: tr('envelopes.icons').split(', ')[i]! }));

/** How an envelope looks, whom it is for, and which shops go to it by themselves. */
@Component({
  selector: 'app-envelope-edit',
  imports: [
    Actions,
    Button,
    Dialog,
    Field,
    Form,
    FormsModule,
    Icon,
    Notice,
    ShopKinds,
    TranslocoPipe,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (envelope(); as e) {
      <ui-dialog [heading]="canWrite() ? ('envelopes.change' | transloco) : e.name" [(open)]="open">
        <form [uiForm]="form" (submitted)="save(e)">
          @if (canWrite()) {
            <ui-field [label]="'common.name' | transloco"
              ><input uiInput name="name" required maxlength="40" [(ngModel)]="name"
            /></ui-field>
            <fieldset>
              <legend>{{ 'envelopes.color' | transloco }}</legend>
              <div class="picks">
                @for (label of colors; track label; let i = $index) {
                  <button
                    type="button"
                    class="color"
                    [style.--c]="tone(i)"
                    [style.--d]="dark(i)"
                    [attr.aria-label]="label"
                    [attr.aria-pressed]="color() === i"
                    (click)="color.set(i)"
                  >
                    @if (color() === i) {
                      <span class="seal"><ui-icon name="check" [size]="18" /></span>
                    }
                  </button>
                }
              </div>
            </fieldset>
            <fieldset>
              <legend>{{ 'envelopes.icon' | transloco }}</legend>
              <div class="picks">
                @for (i of icons; track i.name) {
                  <button
                    type="button"
                    class="icon"
                    [style.--c]="tone(color())"
                    [style.--d]="dark(color())"
                    [attr.aria-label]="i.label"
                    [attr.aria-pressed]="icon() === i.name"
                    (click)="icon.set(i.name)"
                  >
                    <ui-icon [name]="i.name" [size]="20" />
                  </button>
                }
              </div>
            </fieldset>
            @if (people().length > 1) {
              <ui-field [label]="'envelopes.forWhom' | transloco">
                <select uiInput name="userId" [(ngModel)]="userId">
                  <option [ngValue]="null">{{ 'common.wholeHousehold' | transloco }}</option>
                  @for (p of people(); track p.id) {
                    <option [ngValue]="p.id">{{ p.name }}</option>
                  }
                </select>
              </ui-field>
            }
          }

          <fieldset>
            <legend>{{ 'envelopes.whatGoesHere' | transloco }}</legend>
            <app-shop-kinds
              [place]="e.id"
              [name]="name()"
              [active]="open()"
              [canWrite]="canWrite()"
              (changed)="changed.emit()"
            />
            @if (canWrite() || shops()?.words?.length || shops()?.learned?.length) {
              <h3>{{ 'envelopes.ownShops' | transloco }}</h3>
            }
            @if (note(); as n) {
              <ui-notice [kind]="n.kind">{{ n.text }}</ui-notice>
            }
            @if (shops(); as s) {
              <ul class="chips">
                @for (w of s.words; track w.id) {
                  <li>
                    {{ w.pattern }}
                    @if (canWrite()) {
                      <button
                        type="button"
                        [attr.aria-label]="'envelopes.removeShop' | transloco: { name: w.pattern }"
                        (click)="removeWord(w)"
                      >
                        <ui-icon name="close" [size]="14" />
                      </button>
                    }
                  </li>
                }
                @for (l of s.learned; track l.key) {
                  <li>
                    {{ l.name }}
                    @if (canWrite()) {
                      <button
                        type="button"
                        [attr.aria-label]="'envelopes.removeShop' | transloco: { name: l.name }"
                        (click)="forget(l)"
                      >
                        <ui-icon name="close" [size]="14" />
                      </button>
                    }
                  </li>
                }
              </ul>
            }
            @if (canWrite()) {
              <div class="add">
                <ui-field [label]="'envelopes.shopOrWord' | transloco">
                  <input
                    uiInput
                    name="word"
                    maxlength="60"
                    autocomplete="off"
                    [(ngModel)]="word"
                    (keydown.enter)="$event.preventDefault(); addWord(e)"
                  />
                </ui-field>
                <button uiButton="secondary" type="button" [busy]="adding()" (click)="addWord(e)">
                  {{ 'common.add' | transloco }}
                </button>
              </div>
            }
          </fieldset>

          @if (canWrite()) {
            <ui-actions>
              <button uiButton [busy]="form.busy()">{{ 'common.save' | transloco }}</button>
              @if (confirming()) {
                <button uiButton="danger" type="button" (click)="remove(e)">
                  {{ 'common.confirmRemove' | transloco }}
                </button>
              } @else {
                <button uiButton="link" type="button" (click)="confirming.set(true)">
                  {{ 'envelopes.remove' | transloco }}
                </button>
              }
            </ui-actions>
          }
        </form>
      </ui-dialog>
    }
  `,
  styles: `
    fieldset {
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      margin-bottom: 8px;
      padding: 0;
      color: var(--text-2);
      font-size: var(--type-m);
    }
    h3 {
      margin-top: 6px;
      font-size: var(--type-m);
    }
    .picks {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .picks button {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      padding: 0;
      border: 0;
      border-radius: var(--round);
      color: var(--text);
    }
    .color {
      background: var(--c);
      color: var(--d);
    }
    .color .seal {
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border-radius: var(--round);
      background: var(--card);
    }
    .picks .icon {
      border-radius: var(--radius-s);
      background: color-mix(in srgb, var(--c) 14%, #fff);
      color: var(--d);
    }
    .picks button[aria-pressed='true'] {
      box-shadow:
        0 0 0 2px var(--card),
        0 0 0 4px var(--text);
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .chips li {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      min-height: 40px;
      padding: 0 12px;
      border: 1px solid var(--field);
      border-radius: var(--round);
      overflow-wrap: anywhere;
    }
    .chips button {
      display: grid;
      flex: none;
      place-items: center;
      width: 32px;
      height: 36px;
      margin-right: -10px;
      padding: 0;
      border: 0;
      border-radius: var(--round);
      background: none;
      color: var(--text-2);
    }
    .chips button:hover {
      color: var(--text);
    }
    .add {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 10px;
    }
    .add button {
      min-height: 54px;
    }
  `,
})
export class EnvelopeEdit {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly open = model(false);
  readonly envelope = input<EnvelopeView | null>(null);
  readonly canWrite = input(false);
  /** Names of envelopes by id, to say where a shop came from. */
  readonly saved = output<string>();
  /** Shops changed: sums of the month are not what they were. */
  readonly changed = output<void>();

  protected readonly colors = COLORS;
  protected readonly icons = ICONS;
  protected readonly tone = envelopeColor;
  protected readonly dark = envelopeDark;
  protected readonly name = signal('');
  protected readonly color = signal(0);
  protected readonly icon = signal<IconName>('envelope');
  protected readonly userId = signal<number | null>(null);
  protected readonly word = signal('');
  protected readonly adding = signal(false);
  protected readonly confirming = signal(false);
  protected readonly note = signal<Note | null>(null);

  private readonly answer = get<Shops>(() =>
    this.open() && this.envelope() ? { url: `envelopes/${this.envelope()!.id}/shops` } : undefined,
  );
  protected readonly shops = latest(this.answer);
  private readonly household = get<{ people: { id: number; name: string; disabled: boolean }[] }>(() =>
    this.open() && this.canWrite() ? { url: 'household' } : undefined,
  );
  protected readonly people = computed(() =>
    (this.household.value()?.people ?? []).filter((p) => !p.disabled),
  );

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const e = this.envelope();
        if (!e) return;
        this.name.set(e.name);
        this.color.set(e.color);
        this.icon.set(e.icon);
        this.userId.set(e.userId);
        this.word.set('');
        this.note.set(null);
        this.confirming.set(false);
        this.form.reset();
      });
    });
  }

  protected async save(e: EnvelopeView) {
    const body = { name: this.name(), color: this.color(), icon: this.icon(), userId: this.userId() };
    if (!(await this.form.run(() => this.api.patch(`envelopes/${e.id}`, body)))) return;
    this.open.set(false);
    this.saved.emit(tr('envelopes.saved'));
  }

  protected async remove(e: EnvelopeView) {
    if (!(await this.form.run(() => this.api.delete(`envelopes/${e.id}`)))) return;
    this.open.set(false);
    this.saved.emit(tr('envelopes.removed', { name: e.name }));
  }

  protected async addWord(e: EnvelopeView) {
    const word = this.word().trim();
    if (!word || this.adding()) return;
    this.adding.set(true);
    let from: { name: string } | null = null;
    const ok = await attempt(this.note, async () => {
      from = (await this.api.post<{ from: { name: string } | null }>(`envelopes/${e.id}/shops`, { word }))
        .from;
    });
    this.adding.set(false);
    if (!ok) return;
    this.word.set('');
    const other = from as { name: string } | null;
    this.after(
      other
        ? tr('envelopes.shopMoved', { name: word, from: other.name })
        : tr('envelopes.shopAdded', { name: word }),
    );
  }

  protected async removeWord(w: { id: number; pattern: string }) {
    if (await attempt(this.note, () => this.api.delete(`bank/rules/${w.id}`)))
      this.after(tr('envelopes.shopRemoved', { name: w.pattern }));
  }

  protected async forget(l: { key: string; name: string }) {
    if (await attempt(this.note, () => this.api.post('envelopes/shops/forget', { key: l.key })))
      this.after(tr('envelopes.shopRemoved', { name: l.name }));
  }

  private after(text: string) {
    this.note.set({ kind: 'success', text });
    this.answer.reload();
    this.changed.emit();
  }
}
