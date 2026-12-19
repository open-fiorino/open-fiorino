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
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Auth } from '../../core/auth';
import { Submit } from '../../core/submit';
import {
  Actions,
  Button,
  Check,
  DayPipe,
  Details,
  Dialog,
  Field,
  Form,
  Icon,
  money,
  MoneyPipe,
  Notice,
  plural,
  UiInput,
} from '../../ui';
import { TxInstallment } from '../loans/tx-installment';
import type { Category, Personal, Transaction } from './model';

interface Part {
  categoryId: number | null;
  amount: number | null;
}

const cents = (x: number | null) => Math.round((x ?? 0) * 100);

/**
 * Everything about one transaction in a side panel (a sheet from the bottom on phones): category or a split
 * into parts, a rule for similar ones, the own-transfer mark, note, tags and a possible duplicate.
 */
@Component({
  selector: 'app-transaction-dialog',
  imports: [
    Actions,
    Button,
    Check,
    DayPipe,
    Details,
    Dialog,
    Field,
    Form,
    FormsModule,
    Icon,
    MoneyPipe,
    Notice,
    TxInstallment,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog heading="Transakcja" [side]="true" [(open)]="open">
      @if (tx(); as t) {
        <form [uiForm]="form" (submitted)="save(t)">
          <div class="head">
            <div>
              <strong>{{ t.description || t.counterparty }}</strong>
              <span class="meta"
                >{{ t.counterparty && t.description ? t.counterparty + ' · ' : '' }}{{ t.date | day }} ·
                {{ t.account }}</span
              >
            </div>
            <strong class="num nowrap">{{ t.amount | money: 'sign' : t.currency }}</strong>
          </div>

          @if (t.duplicate; as d) {
            <ui-notice kind="warning">
              <p>
                Możliwy duplikat: ta sama kwota z tego dnia jest już
                {{ d.file ? 'w wyciągu „' + d.file + '”' : 'wpisana ręcznie' }} jako „{{ d.description }}”.
                Dopóki jest na liście, liczy się dwa razy.
              </p>
              @if (canChange()) {
                <div class="row">
                  <button uiButton="secondary" [small]="true" type="button" (click)="remove(t, true)">
                    Usuń duplikat
                  </button>
                  <button uiButton="link" [small]="true" type="button" (click)="separate(t)">
                    To osobna transakcja
                  </button>
                </div>
              }
            </ui-notice>
          }

          @if (!canChange()) {
            <dl>
              <dt>Kategoria</dt>
              <dd>
                @for (s of t.splits; track $index) {
                  <span class="part-text"
                    >{{ s.category }}:
                    {{ (s.amount < 0 ? -s.amount : s.amount) | money: '' : t.currency }}</span
                  >
                } @empty {
                  {{ t.category ?? 'Bez kategorii' }}
                }
              </dd>
              @if (t.transfer) {
                <dt>Rodzaj</dt>
                <dd>Przelew między własnymi kontami</dd>
              }
              @if (t.note) {
                <dt>Notatka</dt>
                <dd>{{ t.note }}</dd>
              }
              @if (t.tags.length) {
                <dt>Tagi</dt>
                <dd>{{ t.tags.join(', ') }}</dd>
              }
            </dl>
          } @else if (parts(); as ps) {
            <fieldset class="split">
              <legend>Podział na kategorie</legend>
              @for (p of ps; track $index; let i = $index) {
                <div class="part">
                  <ui-field [label]="'Kategoria części ' + (i + 1)">
                    <select
                      uiInput
                      required
                      [name]="'part-category-' + i"
                      [ngModel]="p.categoryId"
                      (ngModelChange)="setPart(i, { categoryId: $event })"
                    >
                      <option [ngValue]="null" disabled>Wybierz</option>
                      @for (c of categories(); track c.id) {
                        <option [ngValue]="c.id">{{ c.name }}</option>
                      }
                    </select>
                  </ui-field>
                  <ui-field [label]="'Kwota części ' + (i + 1)" [suffix]="unit(t)">
                    <input
                      uiInput
                      type="number"
                      inputmode="decimal"
                      min="0.01"
                      step="0.01"
                      required
                      [name]="'part-amount-' + i"
                      [ngModel]="p.amount"
                      (ngModelChange)="setPart(i, { amount: $event })"
                    />
                  </ui-field>
                  @if (ps.length > 2) {
                    <button
                      uiButton="icon"
                      type="button"
                      [attr.aria-label]="'Usuń część ' + (i + 1)"
                      (click)="dropPart(i)"
                    >
                      <ui-icon name="close" />
                    </button>
                  }
                </div>
              }
              <p class="rest" [class.done]="rest() === 0" aria-live="polite">{{ restText(t) }}</p>
              <div class="row">
                <button uiButton="secondary" [small]="true" type="button" (click)="addPart()">
                  <ui-icon name="plus" />Dodaj część
                </button>
                <button uiButton="link" [small]="true" type="button" (click)="unsplit()">
                  Cofnij podział
                </button>
              </div>
            </fieldset>
          } @else {
            <div class="category">
              <ui-field label="Kategoria">
                <select uiInput name="categoryId" [(ngModel)]="categoryId">
                  <option [ngValue]="null">Bez kategorii</option>
                  @for (c of categories(); track c.id) {
                    <option [ngValue]="c.id">{{ c.name }}</option>
                  }
                </select>
              </ui-field>
              <button uiButton="secondary" type="button" (click)="split(t)">Podziel</button>
            </div>
            <ui-check
              label="Zawsze tak dla podobnych"
              hint="Także wcześniejsze transakcje z tym słowem w opisie trafią do tej kategorii."
              [(checked)]="always"
            />
            @if (always()) {
              <ui-field label="Słowo z opisu" hint="Po nim rozpoznamy podobne transakcje.">
                <input uiInput name="rule" required [(ngModel)]="rule" />
              </ui-field>
            }
          }
          @if (canChange()) {
            <ui-check
              label="Przelew między moimi kontami"
              hint="Nie liczy się do wydatków ani wpływów."
              [(checked)]="transfer"
            />
            <ui-field label="Notatka">
              <textarea uiInput name="note" rows="2" maxlength="500" [(ngModel)]="note"></textarea>
            </ui-field>
            <ui-field label="Tagi" hint="Oddziel przecinkami, np. święta, do zwrotu.">
              <input uiInput name="tags" [(ngModel)]="tags" autocomplete="off" />
            </ui-field>
          }
          <ui-details label="Dane z banku">
            <dl>
              <dt>Opis w banku</dt>
              <dd>{{ t.description || '—' }}</dd>
              @if (t.counterparty) {
                <dt>Druga strona</dt>
                <dd>{{ t.counterparty }}</dd>
              }
              <dt>Źródło</dt>
              <dd>{{ t.source === 'file' ? 'Wyciąg z banku' : 'Wpis ręczny' }}</dd>
            </dl>
          </ui-details>
          @if (!canChange()) {
            @if (t.privacy) {
              <p class="meta">Ukryte przed: {{ names(t) }}.</p>
            }
          } @else if (t.amount < 0 && people().length) {
            <fieldset class="who">
              <legend>Kto widzi</legend>
              @if (t.privacy && t.privacy.byId !== me()) {
                <p class="meta">
                  Ukryte przed: {{ names(t) }}. Kto widzi ten zakup, zmienia tylko {{ t.privacy.by }}.
                </p>
              } @else {
                @for (p of people(); track p.userId) {
                  <ui-check
                    [label]="p.name"
                    [checked]="!hiddenFrom().includes(p.userId)"
                    (checkedChange)="see(p.userId, $event)"
                  />
                }
                @if (hiddenFrom().length) {
                  <ui-field label="Odkryj dnia" hint="Puste: dopiero gdy odkryjesz ręcznie.">
                    <input uiInput type="date" name="until" [min]="tomorrow" [(ngModel)]="until" />
                  </ui-field>
                  <p class="meta">
                    Ukryty zakup ta osoba zobaczy tylko w sumie „Wydatki osobiste: {{ myName() }}” za cały
                    miesiąc, bez daty, opisu i kategorii. Sumy i saldo konta się zgadzają.
                  </p>
                }
              }
            </fieldset>
          }
          @if (canChange()) {
            <ui-actions>
              <button uiButton [busy]="form.busy()">Zapisz</button>
              @if (confirming()) {
                <button uiButton="danger" type="button" (click)="remove(t)">Usuń na pewno</button>
              } @else {
                <button uiButton="link" type="button" (click)="confirming.set(true)">Usuń transakcję</button>
              }
            </ui-actions>
          }
          @if (confirming() && t.source === 'file') {
            <p class="meta">Ponowne wgranie tego wyciągu nie doda jej z powrotem.</p>
          }
        </form>
        @if (!t.personal) {
          <app-tx-installment [txId]="t.id" (changed)="saved.emit($event)" />
        }
      }
    </ui-dialog>
  `,
  styles: `
    .head {
      display: flex;
      justify-content: space-between;
      gap: 16px;
    }
    .head > div {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .head span {
      display: block;
    }
    .category {
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }
    .category ui-field {
      flex: 1;
      min-width: 0;
    }
    .split {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
    }
    .who {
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
    .part {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 9rem 44px;
      gap: 10px;
      align-items: start;
    }
    .rest {
      margin: 0;
      color: var(--err);
      font-weight: 600;
    }
    .rest.done {
      color: var(--ok);
    }
    dl {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      gap: 6px 16px;
      margin: 0;
    }
    dt {
      color: var(--text-2);
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .part-text {
      display: block;
    }
    @media (max-width: 480px) {
      .part {
        grid-template-columns: minmax(0, 1fr) 44px;
      }
      .part ui-field:first-child {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class TransactionDialog {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly open = model(false);
  readonly tx = input<Transaction | null>(null);
  readonly categories = input<Category[]>([]);
  /** The other people of the household, from "Wydatki osobiste". */
  readonly people = input<Personal['people']>([]);
  readonly saved = output<string>();

  protected readonly categoryId = signal<number | null>(null);
  protected readonly always = signal(false);
  protected readonly rule = signal('');
  protected readonly transfer = signal(false);
  protected readonly note = signal('');
  protected readonly tags = signal('');
  protected readonly parts = signal<Part[] | null>(null);
  protected readonly confirming = signal(false);
  protected readonly hiddenFrom = signal<number[]>([]);
  protected readonly until = signal('');
  private readonly auth = inject(Auth);
  protected readonly canChange = computed(() => !!this.tx()?.canChange);
  protected readonly me = computed(() => this.auth.user()?.id);
  protected readonly myName = computed(() => this.auth.user()?.name ?? '');
  protected readonly tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('sv-SE');

  /** What is left to split, in grosz of the account currency; negative when the parts are too big. */
  protected readonly rest = computed(() => {
    const t = this.tx();
    const ps = this.parts();
    if (!t || !ps) return 0;
    return Math.abs(cents(t.amount)) - ps.reduce((s, p) => s + cents(p.amount), 0);
  });

  constructor() {
    effect(() => {
      const t = this.tx();
      if (!this.open() || !t) return;
      this.categoryId.set(t.categoryId);
      this.always.set(false);
      this.rule.set(t.pattern);
      this.transfer.set(t.transfer);
      this.note.set(t.note);
      this.tags.set(t.tags.join(', '));
      this.parts.set(
        t.splits.length
          ? t.splits.map((s) => ({ categoryId: s.categoryId, amount: Math.abs(s.amount) }))
          : null,
      );
      this.form.reset();
      this.confirming.set(false);
      this.hiddenFrom.set(t.privacy?.from.map((f) => f.id) ?? []);
      this.until.set(t.privacy?.until ?? '');
    });
  }

  protected unit = (t: Transaction) => (t.currency === 'PLN' ? 'zł' : t.currency);

  protected restText(t: Transaction) {
    const r = this.rest();
    const amount = (grosz: number) => money(Math.abs(grosz) / 100, { currency: t.currency });
    if (r === 0) return `Rozdzielono całe ${amount(cents(t.amount))}`;
    return r > 0 ? `Zostało do podziału: ${amount(r)}` : `Za dużo o ${amount(r)}`;
  }

  protected split(t: Transaction) {
    this.always.set(false);
    this.parts.set([
      { categoryId: this.categoryId(), amount: Math.abs(t.amount) },
      { categoryId: null, amount: null },
    ]);
  }

  protected unsplit() {
    this.parts.set(null);
  }

  protected addPart() {
    this.parts.update((ps) => [
      ...(ps ?? []),
      { categoryId: null, amount: this.rest() > 0 ? this.rest() / 100 : null },
    ]);
  }

  protected dropPart(i: number) {
    this.parts.update((ps) => (ps ?? []).filter((_, n) => n !== i));
  }

  protected setPart(i: number, change: Partial<Part>) {
    this.parts.update((ps) => (ps ?? []).map((p, n) => (n === i ? { ...p, ...change } : p)));
  }

  protected names(t: Transaction) {
    return t.privacy?.from.map((f) => f.name).join(', ') ?? '';
  }

  protected see(id: number, sees: boolean) {
    this.hiddenFrom.update((ids) => (sees ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  private privacyChanged(t: Transaction): boolean {
    if (t.privacy && t.privacy.byId !== this.me()) return false;
    const before = t.privacy?.from.map((f) => f.id) ?? [];
    const now = this.hiddenFrom();
    const until = now.length ? this.until() : '';
    return (
      before.length !== now.length ||
      now.some((id) => !before.includes(id)) ||
      (now.length > 0 && until !== (t.privacy?.until ?? ''))
    );
  }

  protected async save(t: Transaction) {
    const body: Record<string, unknown> = {};
    const parts = this.parts();
    const sign = Math.sign(t.amount);
    if (parts) {
      if (this.rest() !== 0) {
        this.form.fail(
          `Części muszą dać razem ${money(Math.abs(t.amount), { currency: t.currency })}. ${this.restText(t)}.`,
        );
        return;
      }
      body['split'] = parts.map((p) => ({ categoryId: p.categoryId, amount: sign * (p.amount ?? 0) }));
    } else if (t.splits.length && this.categoryId() === null) {
      body['split'] = null;
    } else {
      if (this.categoryId() !== t.categoryId || this.always() || t.splits.length)
        body['categoryId'] = this.categoryId();
      if (this.always()) body['rule'] = this.rule();
    }
    if (this.transfer() !== t.transfer) body['transfer'] = this.transfer();
    if (this.note().trim() !== t.note) body['note'] = this.note();
    const tags = this.tags()
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    if (tags.join(',') !== t.tags.join(',')) body['tags'] = tags;
    let changed = 0;
    const privacy = this.privacyChanged(t);
    const ok = await this.form.run(async () => {
      if (privacy) {
        const hiddenFrom = this.hiddenFrom();
        await this.api.put(`bank/transactions/${t.id}/privacy`, {
          hiddenFrom,
          until: hiddenFrom.length && this.until() ? this.until() : null,
        });
      }
      if (Object.keys(body).length || !privacy)
        changed = (await this.api.patch<{ changed: number }>(`bank/transactions/${t.id}`, body)).changed;
    });
    if (!ok) return;
    this.open.set(false);
    this.saved.emit(
      changed
        ? `Zapisane. Reguła zmieniła też ${plural(changed, 'transakcję', 'transakcje', 'transakcji')}.`
        : 'Zapisane.',
    );
  }

  protected async separate(t: Transaction) {
    if (!(await this.form.run(() => this.api.patch(`bank/transactions/${t.id}`, { notDuplicate: true }))))
      return;
    this.open.set(false);
    this.saved.emit('Zapisane. To osobna transakcja.');
  }

  protected async remove(t: Transaction, duplicate = false) {
    if (!(await this.form.run(() => this.api.delete(`bank/transactions/${t.id}`)))) return;
    this.open.set(false);
    this.saved.emit(duplicate ? 'Duplikat usunięty.' : 'Transakcja usunięta.');
  }
}
