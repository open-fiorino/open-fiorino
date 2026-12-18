import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText, get } from '../../core/api';
import { Card, Field, Notice, UiInput } from '../../ui';
import { type Account, type Portfolio, WRAPPERS } from '../investments/model';

/** Name, kind and currency of brokerage accounts, saved as they change. */
@Component({
  selector: 'app-accounts-card',
  imports: [Card, Field, FormsModule, Notice, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (portfolio.value()?.accounts?.length) {
      <ui-card heading="Rachunki maklerskie" lead="Zmiany zapisują się od razu.">
        @for (a of portfolio.value()!.accounts; track a.id) {
          <div class="form-grid">
            <ui-field label="Nazwa"
              ><input uiInput [ngModel]="a.name" (change)="save(a, 'name', $any($event.target).value)"
            /></ui-field>
            <ui-field label="Rodzaj">
              <select uiInput [ngModel]="a.wrapper" (ngModelChange)="save(a, 'wrapper', $event)">
                @for (w of wrappers; track w.value) {
                  <option [value]="w.value">{{ w.label }}</option>
                }
              </select>
            </ui-field>
            <ui-field label="Waluta rachunku">
              <select uiInput [ngModel]="a.currency" (ngModelChange)="save(a, 'currency', $event)">
                @for (c of currencies; track c) {
                  <option>{{ c }}</option>
                }
              </select>
            </ui-field>
          </div>
        }
        @if (message(); as m) {
          <ui-notice [kind]="m.kind">{{ m.text }}</ui-notice>
        }
      </ui-card>
    }
  `,
})
export class AccountsCard {
  private readonly api = inject(Api);
  protected readonly wrappers = WRAPPERS;
  protected readonly currencies = ['PLN', 'EUR', 'USD', 'GBP', 'CZK', 'HUF', 'RON', 'CHF'];
  protected readonly portfolio = get<Portfolio>(() => ({ url: 'investments/portfolio' }));
  protected readonly message = signal<{ kind: 'success' | 'error'; text: string } | null>(null);

  protected async save(a: Account, key: 'name' | 'wrapper' | 'currency', value: string) {
    try {
      await this.api.patch(`investments/accounts/${a.id}`, { [key]: value });
      this.message.set({ kind: 'success', text: 'Zapisane.' });
    } catch (e) {
      this.message.set({ kind: 'error', text: errorText(e) });
    }
    this.portfolio.reload();
  }
}
