import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, errorText, get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { tr } from '../../core/i18n';
import { attempt, type Note, Submit } from '../../core/submit';
import { Actions, Button, Card, Empty, Field, Form, Notice, Pill, Skeleton, UiInput } from '../../ui';
import type { Category, Rule } from './model';
import { RulesList } from './rules-list';
import { Header } from '../../shell/header';

/** Categories of bank transactions and the rules that fill them in; opened from the settings of Transactions. */
@Component({
  selector: 'app-rules-page',
  imports: [
    Header,
    Actions,
    Button,
    Card,
    Empty,
    Field,
    Form,
    FormsModule,
    Notice,
    Pill,
    RulesList,
    Skeleton,
    TranslocoPipe,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <app-header
      [heading]="'common.categoriesAndRules' | transloco"
      [lead]="'transactions.rulesLead' | transloco"
    />
    <ui-card [heading]="'transactions.categories' | transloco">
      @if (categories.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      }
      <ul class="names">
        @for (c of names() ?? []; track c.id) {
          <li>
            <ui-pill>{{ c.name }}</ui-pill>
          </li>
        }
      </ul>
      @if (canWrite()) {
        <form class="inline" [uiForm]="form" (submitted)="add()">
          <ui-field [label]="'transactions.newCategory' | transloco"
            ><input uiInput name="name" maxlength="40" required [(ngModel)]="name"
          /></ui-field>
          <ui-actions
            ><button uiButton="secondary" [busy]="form.busy()">
              {{ 'transactions.addCategory' | transloco }}
            </button></ui-actions
          >
        </form>
      }
    </ui-card>

    <ui-card
      [heading]="'transactions.rules' | transloco"
      [lead]="rules()?.length ? ('transactions.rulesExplained' | transloco) : ''"
    >
      @if (note(); as n) {
        <ui-notice [kind]="n.kind">{{ n.text }}</ui-notice>
      }
      @if (list.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      }
      @if (rules(); as r) {
        @if (r.length) {
          <app-rules-list [rules]="r" [editable]="canWrite()" (remove)="remove($event)" />
        } @else {
          <ui-empty
            small
            icon="filter"
            [heading]="'transactions.noRules' | transloco"
            [text]="canWrite() ? ('transactions.noRulesText' | transloco) : ''"
          />
        }
      } @else if (!list.error()) {
        <ui-skeleton [block]="120" />
      }
    </ui-card>
  `,
  styles: `
    .names {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
  `,
})
export class RulesPage {
  private readonly api = inject(Api);
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly errorText = errorText;
  protected readonly form = new Submit();
  protected readonly name = signal('');
  protected readonly categories = get<Category[]>(() => ({ url: 'bank/categories' }));
  protected readonly names = latest(this.categories);
  protected readonly note = signal<Note | null>(null);
  protected readonly list = get<Rule[]>(() => ({ url: 'bank/rules' }));
  protected readonly rules = latest(this.list);

  protected async add() {
    const name = this.name().trim();
    if (!(await this.form.run(() => this.api.post('bank/categories', { name })))) return;
    this.name.set('');
    this.form.success.set(tr('transactions.categoryAdded'));
    this.categories.reload();
  }

  protected async remove(id: number) {
    await attempt(this.note, () => this.api.delete(`bank/rules/${id}`), tr('transactions.ruleRemoved'));
    this.list.reload();
  }
}
