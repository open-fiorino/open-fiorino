import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { errorText } from '../../core/api';
import { Auth } from '../../core/auth';
import { BUDGET_TABS } from '../../shell/nav';
import { sectionTitle } from '../../shell/section-title';
import { Button, Card, Empty, MonthPicker, Notice, PageHeader, Skeleton, Tabs } from '../../ui';
import { BudgetStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Frame of the budget: its month and tabs. */
@Component({
  selector: 'app-budget-section',
  imports: [
    TranslocoPipe,
    Button,
    Card,
    Empty,
    MonthPicker,
    Notice,
    PageHeader,
    RouterLink,
    RouterOutlet,
    Skeleton,
    Tabs,
  ],
  providers: [BudgetStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header [heading]="title()" [lead]="'budget.lead' | transloco">
        <ui-month-picker
          [known]="store.months.value() ?? null"
          [value]="store.month()"
          (valueChange)="store.pick($event)"
        />
      </ui-page-header>
      <ui-tabs [label]="'budget.heading' | transloco" [tabs]="tabs" [query]="store.scope()" />
      @if (store.data.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      }
      @if (store.b()) {
        @if (blank()) {
          <ui-card>
            <ui-empty
              icon="envelope"
              [heading]="'budget.empty' | transloco"
              [text]="'budget.emptyText' | transloco"
            >
              @if (canImport()) {
                <a uiButton routerLink="/import" [queryParams]="{ from: 'bank' }">{{
                  'common.uploadStatement' | transloco
                }}</a>
              }
            </ui-empty>
          </ui-card>
        } @else {
          <router-outlet />
        }
      } @else if (!store.data.error()) {
        <ui-card><ui-skeleton [block]="320" /></ui-card>
      }
    </div>
  `,
  styles: `
    router-outlet {
      position: absolute;
    }
  `,
})
export class BudgetSection {
  protected readonly store = inject(BudgetStore);
  protected readonly canImport = inject(Auth).canImport;
  protected readonly errorText = errorText;
  protected readonly tabs = BUDGET_TABS;
  protected readonly title = sectionTitle(tr('budget.heading'), BUDGET_TABS);
  /** Not one transaction in the last year. */
  protected readonly blank = computed(() => this.store.b()!.flow.every((f) => f.income === null));
}
