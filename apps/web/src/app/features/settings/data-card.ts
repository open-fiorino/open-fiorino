import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, get } from '../../core/api';
import { Submit } from '../../core/submit';
import { Auth } from '../../core/auth';
import { Actions, Button, Card, Dialog, Field, Form, Icon, UiInput } from '../../ui';
import { TranslocoPipe } from '@jsverse/transloco';

interface Person {
  id: number;
  name: string;
  role: string;
  disabled: boolean;
  you: boolean;
}

/** Download everything as JSON, or delete the account with all its data. */
@Component({
  selector: 'app-data-card',
  imports: [TranslocoPipe, Actions, Button, Card, Dialog, Field, Form, FormsModule, Icon, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card
      [heading]="'settings.yourData' | transloco"
      [lead]="(auth.canImport() ? 'settings.dataLead' : 'settings.dataLeadViewer') | transloco"
    >
      @if (auth.canImport()) {
        <div class="item">
          <div>
            <strong>{{ 'settings.downloadData' | transloco }}</strong>
            <p class="meta">
              {{ 'settings.downloadDataText' | transloco }}
            </p>
          </div>
          <a uiButton="secondary" href="/api/account/export" download
            ><ui-icon name="download" />{{ 'settings.downloadJson' | transloco }}</a
          >
        </div>
      }
      <div class="item">
        <div>
          <strong>{{ 'settings.removeAccount' | transloco }}</strong>
          <p class="meta">{{ 'settings.removeAccountText' | transloco }}</p>
        </div>
        <button uiButton="danger" type="button" (click)="open.set(true)">
          {{ 'settings.removeAccountMore' | transloco }}
        </button>
      </div>
    </ui-card>
    <ui-dialog [heading]="'settings.confirmRemoveAccount' | transloco" [(open)]="open">
      <form [uiForm]="form" (submitted)="remove()">
        <p>
          {{ 'settings.removeAccountWarning' | transloco: { email: auth.user()?.email } }}
        </p>
        @if (heirs().length) {
          <ui-field
            [label]="'settings.whoTakesOver' | transloco"
            [hint]="'settings.whoTakesOverHint' | transloco"
          >
            <select uiInput name="successor" required [(ngModel)]="successor">
              <option [ngValue]="null" disabled>{{ 'settings.pickPerson' | transloco }}</option>
              @for (p of heirs(); track p.id) {
                <option [ngValue]="p.id">{{ p.name }}</option>
              }
            </select>
          </ui-field>
        }
        <ui-field [label]="'common.password' | transloco" [hint]="'settings.confirmHint' | transloco"
          ><input
            uiInput
            type="password"
            name="password"
            autocomplete="current-password"
            required
            [(ngModel)]="password"
        /></ui-field>
        <ui-actions
          ><button uiButton="danger" [busy]="form.busy()">{{ 'settings.removeForever' | transloco }}</button>
          <button uiButton="secondary" type="button" (click)="open.set(false)">
            {{ 'settings.keepAccount' | transloco }}
          </button>
        </ui-actions>
      </form>
    </ui-dialog>
  `,
  styles: `
    .item {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px 24px;
    }
    .item > div {
      flex: 1 1 260px;
    }
    .item p {
      margin: 4px 0 0;
    }
  `,
})
export class DataCard {
  protected readonly auth = inject(Auth);
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  protected readonly open = signal(false);
  protected readonly password = signal('');
  protected readonly successor = signal<number | null>(null);
  private readonly household = get<{ people: Person[] }>(() =>
    this.open() && this.auth.user()?.role === 'owner' ? { url: 'household' } : undefined,
  );
  /** An owner who is the only one with the role hands the household to someone with access. */
  protected readonly heirs = computed(() => {
    const people = this.household.value()?.people ?? [];
    if (people.some((p) => !p.you && !p.disabled && p.role === 'owner')) return [];
    return people.filter((p) => !p.you && !p.disabled);
  });

  protected async remove() {
    if (
      !(await this.form.run(() =>
        this.api.post('auth/delete', {
          password: this.password(),
          successor: this.heirs().length ? (this.successor() ?? undefined) : undefined,
        }),
      ))
    )
      return;
    this.open.set(false);
    this.auth.forget();
  }
}
