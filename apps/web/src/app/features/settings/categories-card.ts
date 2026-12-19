import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, get } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Details, Field, Form, Pill, UiInput } from '../../ui';
import type { Category, Rule } from '../transactions/model';
import { RulesList } from '../transactions/rules-list';

/** Categories of bank transactions and the rules that fill them in. */
@Component({
  selector: 'app-categories-card',
  imports: [Actions, Button, Card, Details, Field, Form, FormsModule, Pill, RulesList, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card id="categories" heading="Kategorie i reguły" lead="Dotyczą transakcji z banku.">
      <div class="pills">
        @for (c of categories.value() ?? []; track c.id) {
          <ui-pill>{{ c.name }}</ui-pill>
        }
      </div>
      <form class="inline" [uiForm]="form" (submitted)="add()">
        <ui-field label="Nowa kategoria"
          ><input uiInput name="name" maxlength="40" required [(ngModel)]="name"
        /></ui-field>
        <ui-actions><button uiButton="secondary" [busy]="form.busy()">Dodaj kategorię</button></ui-actions>
      </form>
      @if (rules.value()?.length) {
        <ui-details [label]="'Reguły (' + rules.value()!.length + ')'">
          <p>Transakcja z tym słowem w opisie trafia do kategorii. Wybór ręczny ma pierwszeństwo.</p>
          <app-rules-list [rules]="rules.value()!" (remove)="removeRule($event)" />
        </ui-details>
      } @else {
        <p class="meta">
          Nie ma jeszcze reguł. Powstają w Transakcjach, gdy przy zmianie kategorii zaznaczysz „zawsze tak”.
        </p>
      }
    </ui-card>
  `,
  styles: `
    .pills {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
  `,
})
export class CategoriesCard {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  protected readonly categories = get<Category[]>(() => ({ url: 'bank/categories' }));
  protected readonly rules = get<Rule[]>(() => ({ url: 'bank/rules' }));
  protected readonly name = signal('');

  protected async add() {
    const name = this.name().trim();
    if (!(await this.form.run(() => this.api.post('bank/categories', { name })))) return;
    this.name.set('');
    this.form.success.set('Kategoria dodana.');
    this.categories.reload();
  }

  protected async removeRule(id: number) {
    if (await this.form.run(() => this.api.delete(`bank/rules/${id}`)))
      this.form.success.set('Reguła usunięta.');
    this.rules.reload();
  }
}
