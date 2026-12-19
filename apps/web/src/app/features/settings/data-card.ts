import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, get } from '../../core/api';
import { Submit } from '../../core/submit';
import { Auth } from '../../core/auth';
import { Actions, Button, Card, Dialog, Field, Form, Icon, UiInput } from '../../ui';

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
  imports: [Actions, Button, Card, Dialog, Field, Form, FormsModule, Icon, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card heading="Twoje dane" lead="Wszystko zostaje na tym serwerze.">
      <div class="item">
        <div>
          <strong>Pobierz swoje dane</strong>
          <p class="meta">
            Jeden plik JSON: rachunki, operacje, transakcje, kategorie, reguły i kredyty. Bez haseł i tokenów.
          </p>
        </div>
        <a uiButton="secondary" href="/api/account/export" download><ui-icon name="import" />Pobierz JSON</a>
      </div>
      <div class="item">
        <div>
          <strong>Usuń konto</strong>
          <p class="meta">Znikną Twoje konta i ich dane. Wspólne konta i koperty zostają dla reszty domu.</p>
        </div>
        <button uiButton="danger" type="button" (click)="open.set(true)">Usuń konto…</button>
      </div>
    </ui-card>
    <ui-dialog heading="Na pewno usunąć konto?" [(open)]="open">
      <form [uiForm]="form" (submitted)="remove()">
        <p>
          Usuniemy konto {{ auth.user()?.email }} i wszystkie jego dane. Tego nie da się cofnąć, więc najpierw
          możesz pobrać kopię.
        </p>
        @if (heirs().length) {
          <ui-field label="Kto przejmie dom" hint="Ta osoba zostanie właścicielem domu">
            <select uiInput name="successor" required [(ngModel)]="successor">
              <option [ngValue]="null" disabled>Wybierz osobę</option>
              @for (p of heirs(); track p.id) {
                <option [ngValue]="p.id">{{ p.name }}</option>
              }
            </select>
          </ui-field>
        }
        <ui-field label="Hasło" hint="Wpisz, żeby potwierdzić"
          ><input
            uiInput
            type="password"
            name="password"
            autocomplete="current-password"
            required
            [(ngModel)]="password"
        /></ui-field>
        <ui-actions
          ><button uiButton="danger" [busy]="form.busy()">Usuń konto na zawsze</button>
          <button uiButton="secondary" type="button" (click)="open.set(false)">Zostaw konto</button>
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
