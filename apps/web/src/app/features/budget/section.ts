import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { errorText } from '../../core/api';
import { Auth } from '../../core/auth';
import { BUDGET_VIEWS } from '../../shell/nav';
import { Button, Card, Empty, MonthPicker, Notice, Skeleton } from '../../ui';
import { BudgetStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';

/** Frame of the budget: its month and tabs. */
@Component({
  selector: 'app-budget-section',
  imports: [
    Header,
    TranslocoPipe,
    Button,
    Card,
    Empty,
    MonthPicker,
    Notice,
    RouterLink,
    RouterOutlet,
    Skeleton,
  ],
  providers: [BudgetStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <app-header [heading]="'budget.heading' | transloco" [lead]="'budget.lead' | transloco" [views]="views">
        <ui-month-picker
          [known]="store.months.value() ?? null"
          [value]="store.month()"
          (valueChange)="store.pick($event)"
        />
      </app-header>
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
  protected readonly views = BUDGET_VIEWS;
  /** Not one transaction in the last year. */
  protected readonly blank = computed(() => this.store.b()!.flow.every((f) => f.income === null));
}
