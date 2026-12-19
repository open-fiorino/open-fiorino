import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Auth } from '../../core/auth';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Details, Field, Form, Icon, Notice, Pill, Qr, UiInput } from '../../ui';

/** Two-step sign-in with a code from an authenticator app; the key is shown only while turning it on. */
@Component({
  selector: 'app-two-factor-card',
  imports: [Actions, Button, Card, Details, Field, Form, FormsModule, Icon, Notice, Pill, Qr, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card
      heading="Dwuetapowe logowanie"
      [lead]="
        on()
          ? 'Włączone. Do logowania potrzebne są hasło i kod z aplikacji w telefonie.'
          : 'Wyłączone. Po włączeniu samo hasło nie wystarczy: potrzebny będzie też kod z aplikacji w telefonie.'
      "
    >
      <ng-container uiCardActions>
        @if (on()) {
          <ui-pill kind="ok">Włączone</ui-pill>
        } @else {
          <ui-pill kind="warn">Zalecane</ui-pill>
        }
      </ng-container>

      @if (codes(); as list) {
        <ui-notice kind="success">
          <p>
            <strong>Gotowe. Zapisz kody zapasowe teraz, bo drugi raz ich nie pokażemy.</strong> Każdy działa
            raz, gdy nie masz przy sobie telefonu.
          </p>
          <ul class="codes" aria-label="Kody zapasowe">
            @for (c of list; track c) {
              <li>{{ c }}</li>
            }
          </ul>
          <ui-actions>
            <button uiButton="secondary" [small]="true" type="button" (click)="copy(list)">
              <ui-icon name="copy" />{{ copied() ? 'Skopiowane' : 'Kopiuj kody' }}
            </button>
            <button uiButton [small]="true" type="button" (click)="codes.set(null)">Zapisane, zamknij</button>
          </ui-actions>
        </ui-notice>
      } @else if (on()) {
        <form [uiForm]="form" (submitted)="disable()">
          <div class="form-grid">
            <ui-field label="Hasło"
              ><input
                uiInput
                type="password"
                name="password"
                autocomplete="current-password"
                required
                [(ngModel)]="password"
            /></ui-field>
            <ui-field label="Kod z aplikacji" hint="6 cyfr albo kod zapasowy"
              ><input
                uiInput
                name="code"
                autocomplete="one-time-code"
                inputmode="numeric"
                maxlength="20"
                required
                [(ngModel)]="code"
            /></ui-field>
          </div>
          <ui-actions><button uiButton="danger" [busy]="form.busy()">Wyłącz</button></ui-actions>
        </form>
        <ui-details label="Zgubiony telefon">
          <p>
            Zaloguj się jednym z kodów zapasowych i wyłącz tu dwuetapowe logowanie, a potem włącz je od nowa.
          </p>
          <p>
            Bez telefonu i bez kodów poproś administratora serwera. Może wyłączyć dwuetapowe logowanie dla
            Twojego adresu; sposób jest opisany w dokumentacji Bilansu.
          </p>
        </ui-details>
      } @else if (setup(); as s) {
        <ol class="steps">
          <li>
            Otwórz aplikację do kodów (na przykład Aegis, Google Authenticator albo 1Password) i zeskanuj kod
            QR.
          </li>
          <li>Wpisz 6 cyfr, które pokaże aplikacja.</li>
        </ol>
        <ui-qr [text]="s.uri" label="Kod QR z kluczem do aplikacji" />
        <ui-details label="Nie możesz zeskanować?">
          <p>Wpisz w aplikacji ten klucz ręcznie, rodzaj „oparty na czasie”:</p>
          <p>
            <code class="key">{{ s.secret }}</code>
          </p>
        </ui-details>
        <form [uiForm]="form" (submitted)="enable()">
          <ui-field label="Kod z aplikacji" hint="6 cyfr"
            ><input
              uiInput
              name="code"
              autocomplete="one-time-code"
              inputmode="numeric"
              pattern="[0-9 ]*"
              maxlength="7"
              required
              [(ngModel)]="code"
          /></ui-field>
          <ui-actions>
            <button uiButton [busy]="form.busy()">Potwierdź i włącz</button>
            <button uiButton="secondary" type="button" (click)="cancel()">Anuluj</button>
          </ui-actions>
        </form>
      } @else {
        <form [uiForm]="form" (submitted)="start()">
          <ui-actions><button uiButton [busy]="form.busy()">Włącz</button></ui-actions>
        </form>
      }
    </ui-card>
  `,
  styles: `
    .codes {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(11ch, 1fr));
      gap: 6px 16px;
      margin: 12px 0;
      padding: 0;
      list-style: none;
      font-family: ui-monospace, monospace;
      font-size: var(--type-base);
    }
    .steps {
      margin: 0;
      padding-left: 1.25rem;
    }
    .key {
      overflow-wrap: anywhere;
      font-size: var(--type-m);
      letter-spacing: 0.05em;
    }
  `,
})
export class TwoFactorCard {
  private readonly api = inject(Api);
  private readonly auth = inject(Auth);
  protected readonly form = new Submit();
  protected readonly setup = signal<{ secret: string; uri: string } | null>(null);
  protected readonly codes = signal<string[] | null>(null);
  protected readonly copied = signal(false);
  protected readonly password = signal('');
  protected readonly code = signal('');
  protected readonly on = () => !!this.auth.user()?.twoFactor;

  protected async start() {
    await this.form.run(async () =>
      this.setup.set(await this.api.post<{ secret: string; uri: string }>('auth/two-factor/setup')),
    );
  }

  protected async enable() {
    const ok = await this.form.run(async () => {
      const r = await this.api.post<{ recoveryCodes: string[] }>('auth/two-factor/enable', {
        code: this.code().replace(/\s/g, ''),
      });
      this.codes.set(r.recoveryCodes);
    });
    if (!ok) return;
    this.setup.set(null);
    this.code.set('');
    this.copied.set(false);
    this.setUser(true);
  }

  protected async disable() {
    const body = { password: this.password(), code: this.code() };
    if (!(await this.form.run(() => this.api.post('auth/two-factor/disable', body)))) return;
    this.password.set('');
    this.code.set('');
    this.setUser(false);
    this.form.success.set('Dwuetapowe logowanie wyłączone. Do logowania wystarczy teraz hasło.');
  }

  protected cancel() {
    this.setup.set(null);
    this.code.set('');
    this.form.reset();
  }

  protected async copy(list: string[]) {
    await navigator.clipboard.writeText(list.join('\n'));
    this.copied.set(true);
  }

  private setUser(twoFactor: boolean) {
    const u = this.auth.user();
    if (u) this.auth.user.set({ ...u, twoFactor });
  }
}
