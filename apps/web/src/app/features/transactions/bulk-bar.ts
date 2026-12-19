import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Button, Field, Form, Icon, plural, UiInput } from '../../ui';
import type { Category } from './model';

const many = (n: number) => plural(n, 'transakcję', 'transakcje', 'transakcji');

/** One change for every selected transaction: category, tag, own transfer or removal. */
@Component({
  selector: 'app-bulk-bar',
  imports: [Button, Field, Form, FormsModule, Icon, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-label="Zaznaczone transakcje">
      <div class="row between">
        <strong aria-live="polite">Zaznaczone: {{ ids().length }}</strong>
        <button uiButton="link" [small]="true" type="button" (click)="cleared.emit()">
          Wyczyść zaznaczenie
        </button>
      </div>
      <form class="inline" [uiForm]="form" (submitted)="send({ categoryId: categoryId() })">
        <ui-field label="Kategoria">
          <select uiInput name="categoryId" [(ngModel)]="categoryId">
            <option [ngValue]="null">Bez kategorii</option>
            @for (c of categories(); track c.id) {
              <option [ngValue]="c.id">{{ c.name }}</option>
            }
          </select>
        </ui-field>
        <button uiButton="secondary" [busy]="form.busy()">Przypisz kategorię</button>
      </form>
      <form class="inline" [uiForm]="tagForm" (submitted)="addTag()">
        <ui-field label="Tag">
          <input
            uiInput
            name="tag"
            required
            maxlength="30"
            autocomplete="off"
            [attr.list]="'bulk-tags'"
            [(ngModel)]="tag"
          />
          <datalist id="bulk-tags">
            @for (t of tags(); track t) {
              <option [value]="t"></option>
            }
          </datalist>
        </ui-field>
        <button uiButton="secondary" [busy]="tagForm.busy()">Dodaj tag</button>
      </form>
      <div class="row">
        <button uiButton="secondary" type="button" (click)="send({ transfer: true })">
          To przelew własny
        </button>
        @if (confirming()) {
          <button uiButton="danger" type="button" (click)="send({ remove: true })">
            <ui-icon name="trash" />Usuń na pewno {{ count() }}
          </button>
          <button uiButton="link" type="button" (click)="confirming.set(false)">Nie usuwaj</button>
        } @else {
          <button uiButton="link" type="button" (click)="confirming.set(true)">Usuń zaznaczone</button>
        }
      </div>
    </section>
  `,
  styles: `
    section {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 16px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--sunk);
    }
  `,
})
export class BulkBar {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  protected readonly tagForm = new Submit();
  readonly ids = input.required<number[]>();
  readonly categories = input<Category[]>([]);
  readonly tags = input<string[]>([]);
  readonly done = output<string>();
  readonly cleared = output<void>();
  protected readonly categoryId = signal<number | null>(null);
  protected readonly tag = signal('');
  protected readonly confirming = signal(false);

  protected count = () => many(this.ids().length);

  protected async addTag() {
    if (await this.send({ tag: this.tag() }, this.tagForm)) this.tag.set('');
  }

  protected async send(action: Record<string, unknown>, form = this.form): Promise<boolean> {
    let changed = 0;
    const ok = await form.run(async () => {
      changed = (
        await this.api.post<{ changed: number }>('bank/transactions/bulk', { ids: this.ids(), ...action })
      ).changed;
    });
    if (!ok) return false;
    this.confirming.set(false);
    const what =
      'remove' in action
        ? `Usunięte: ${many(changed)}.`
        : 'tag' in action
          ? `Tag „${String(action['tag']).trim()}” dodany do: ${many(changed)}.`
          : 'transfer' in action
            ? `Oznaczone jako przelew własny: ${many(changed)}.`
            : `Kategoria zmieniona w: ${many(changed)}.`;
    this.done.emit(what);
    return true;
  }
}
