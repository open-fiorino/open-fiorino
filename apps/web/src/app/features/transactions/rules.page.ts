import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Api, errorText, get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { attempt, type Note } from '../../core/submit';
import { TRANSACTION_TABS } from '../../shell/nav';
import { Card, Empty, Notice, PageHeader, Skeleton, Tabs } from '../../ui';
import type { Rule } from './model';
import { RulesList } from './rules-list';

@Component({
  selector: 'app-rules-page',
  imports: [Card, Empty, Notice, PageHeader, RulesList, Skeleton, Tabs],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <ui-page-header heading="Transakcje" lead="Po czym poznajemy kategorię transakcji." />
    <ui-tabs label="Transakcje" [tabs]="tabs" />
    @if (note(); as n) {
      <ui-notice [kind]="n.kind">{{ n.text }}</ui-notice>
    }
    @if (list.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    }
    @if (rules(); as r) {
      @if (r.length) {
        <ui-card
          heading="Reguły kategorii"
          lead="Transakcja z tym słowem w opisie trafia do kategorii. Wybór ręczny ma pierwszeństwo."
        >
          <app-rules-list [rules]="r" [editable]="canWrite()" (remove)="remove($event)" />
        </ui-card>
      } @else {
        <ui-card>
          <ui-empty
            icon="filter"
            heading="Nie ma jeszcze reguł"
            text="Reguła powstaje, gdy przy zmianie kategorii transakcji zaznaczysz, że zawsze tak ma być."
          />
        </ui-card>
      }
    } @else if (!list.error()) {
      <ui-card><ui-skeleton [block]="200" /></ui-card>
    }
  `,
})
export class RulesPage {
  private readonly api = inject(Api);
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly errorText = errorText;
  protected readonly tabs = TRANSACTION_TABS;
  protected readonly note = signal<Note | null>(null);
  protected readonly list = get<Rule[]>(() => ({ url: 'bank/rules' }));
  protected readonly rules = latest(this.list);

  protected async remove(id: number) {
    await attempt(this.note, () => this.api.delete(`bank/rules/${id}`), 'Reguła usunięta.');
    this.list.reload();
  }
}
