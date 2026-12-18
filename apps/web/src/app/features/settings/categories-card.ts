import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText, get } from '../../core/api';
import { Button, Card, Field, Notice, Pill, UiInput } from '../../ui';
import type { Category, Rule } from '../transactions/model';
import { RulesList } from '../transactions/rules-list';

/** Categories of bank transactions and the rules that fill them in. */
@Component({
  selector: 'app-categories-card',
  imports: [Button, Card, Field, FormsModule, Notice, Pill, RulesList, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card heading="Kategorie i reguły" lead="Dotyczą transakcji z banku.">
      <div class="pills">
        @for (c of categories.value() ?? []; track c.id) {
          <ui-pill>{{ c.name }}</ui-pill>
        }
      </div>
      <form class="row" (ngSubmit)="add()">
        <ui-field label="Nowa kategoria"
          ><input uiInput name="category" maxlength="40" required [(ngModel)]="name"
        /></ui-field>
        <button uiButton="secondary" [disabled]="!name().trim()">Dodaj kategorię</button>
      </form>
      <h3>Reguły</h3>
      @if (rules.value()?.length) {
        <p class="meta">
          Transakcja z tym słowem w opisie trafia do kategorii. Wybór ręczny ma pierwszeństwo.
        </p>
        <app-rules-list [rules]="rules.value()!" (remove)="removeRule($event)" />
      } @else {
        <p class="meta">
          Nie ma jeszcze reguł. Powstają w Transakcjach, gdy przy zmianie kategorii zaznaczysz „zawsze tak”.
        </p>
      }
      @if (message(); as m) {
        <ui-notice [kind]="m.kind">{{ m.text }}</ui-notice>
      }
    </ui-card>
  `,
  styles: `
    .pills {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    form {
      align-items: flex-start;
    }
    form ui-field {
      flex: 1 1 220px;
      max-width: 320px;
    }
    h3 {
      margin: 8px 0 0;
      font-size: 1rem;
    }
  `,
})
export class CategoriesCard {
  private readonly api = inject(Api);
  protected readonly categories = get<Category[]>(() => ({ url: 'bank/categories' }));
  protected readonly rules = get<Rule[]>(() => ({ url: 'bank/rules' }));
  protected readonly name = signal('');
  protected readonly message = signal<{ kind: 'success' | 'error'; text: string } | null>(null);

  protected async add() {
    try {
      await this.api.post('bank/categories', { name: this.name().trim() });
      this.name.set('');
      this.message.set({ kind: 'success', text: 'Kategoria dodana.' });
      this.categories.reload();
    } catch (e) {
      this.message.set({ kind: 'error', text: errorText(e) });
    }
  }

  protected async removeRule(id: number) {
    try {
      await this.api.delete(`bank/rules/${id}`);
      this.message.set({ kind: 'success', text: 'Reguła usunięta.' });
    } catch (e) {
      this.message.set({ kind: 'error', text: errorText(e) });
    }
    this.rules.reload();
  }
}
