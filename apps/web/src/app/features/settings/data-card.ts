import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText } from '../../core/api';
import { Auth } from '../../core/auth';
import { Button, Card, Dialog, Field, Icon, Notice, UiInput } from '../../ui';

/** Download everything as JSON, or delete the account with all its data. */
@Component({
  selector: 'app-data-card',
  imports: [Button, Card, Dialog, Field, FormsModule, Icon, Notice, UiInput],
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
          <p class="meta">Znikną wszystkie Twoje dane. Konta innych osób na tym serwerze zostają.</p>
        </div>
        <button uiButton="danger" type="button" (click)="open.set(true)">Usuń konto…</button>
      </div>
    </ui-card>
    <ui-dialog heading="Na pewno usunąć konto?" [(open)]="open">
      <form class="stack" (ngSubmit)="remove()">
        <p>
          Usuniemy konto {{ auth.user()?.email }} i wszystkie jego dane. Tego nie da się cofnąć, więc najpierw
          możesz pobrać kopię.
        </p>
        <ui-field label="Hasło" hint="Wpisz, żeby potwierdzić"
          ><input
            uiInput
            type="password"
            name="password"
            autocomplete="current-password"
            required
            [(ngModel)]="password"
        /></ui-field>
        @if (error()) {
          <ui-notice kind="error">{{ error() }}</ui-notice>
        }
        <div class="row">
          <button uiButton="danger" [disabled]="busy() || !password()">Usuń konto na zawsze</button>
          <button uiButton="secondary" type="button" (click)="open.set(false)">Zostaw konto</button>
        </div>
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
  protected readonly open = signal(false);
  protected readonly password = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  protected async remove() {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.post('auth/delete', { password: this.password() });
      this.open.set(false);
      this.auth.forget();
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.busy.set(false);
    }
  }
}
