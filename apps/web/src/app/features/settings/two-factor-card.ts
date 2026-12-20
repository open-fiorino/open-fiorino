import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Auth } from '../../core/auth';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Details, Field, Form, Icon, Notice, Pill, Qr, UiInput } from '../../ui';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Two-step sign-in with a code from an authenticator app; the key is shown only while turning it on. */
@Component({
  selector: 'app-two-factor-card',
  imports: [
    TranslocoPipe,
    Actions,
    Button,
    Card,
    Details,
    Field,
    Form,
    FormsModule,
    Icon,
    Notice,
    Pill,
    Qr,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card
      [heading]="'settings.twoFactor' | transloco"
      [lead]="on() ? ('settings.twoFactorOn' | transloco) : ('settings.twoFactorOff' | transloco)"
    >
      <ng-container uiCardActions>
        @if (on()) {
          <ui-pill kind="ok">{{ 'settings.statusOn' | transloco }}</ui-pill>
        } @else {
          <ui-pill kind="warn">{{ 'settings.recommended' | transloco }}</ui-pill>
        }
      </ng-container>

      @if (codes(); as list) {
        <ui-notice kind="success">
          <p>
            <strong>{{ 'settings.backupCodesReady' | transloco }}</strong>
            {{ 'settings.backupCodesText' | transloco }}
          </p>
          <ul class="codes" [attr.aria-label]="'settings.backupCodes' | transloco">
            @for (c of list; track c) {
              <li>{{ c }}</li>
            }
          </ul>
          <ui-actions>
            <button uiButton="secondary" [small]="true" type="button" (click)="copy(list)">
              <ui-icon name="copy" />{{
                copied() ? ('settings.copied' | transloco) : ('settings.copyCodes' | transloco)
              }}
            </button>
            <button uiButton [small]="true" type="button" (click)="codes.set(null)">
              {{ 'settings.savedClose' | transloco }}
            </button>
          </ui-actions>
        </ui-notice>
      } @else if (on()) {
        <form [uiForm]="form" (submitted)="disable()">
          <div class="form-grid">
            <ui-field [label]="'common.password' | transloco"
              ><input
                uiInput
                type="password"
                name="password"
                autocomplete="current-password"
                required
                [(ngModel)]="password"
            /></ui-field>
            <ui-field [label]="'settings.code' | transloco" [hint]="'settings.codeHint' | transloco"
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
          <ui-actions
            ><button uiButton="danger" [busy]="form.busy()">
              {{ 'settings.turnOff' | transloco }}
            </button></ui-actions
          >
        </form>
        <ui-details [label]="'settings.lostPhone' | transloco">
          <p>
            {{ 'settings.lostPhoneText' | transloco }}
          </p>
          <p>
            {{ 'settings.lostEverythingText' | transloco }}
          </p>
        </ui-details>
      } @else if (setup(); as s) {
        <ol class="steps">
          <li>
            {{ 'settings.scanStep' | transloco }}
          </li>
          <li>{{ 'settings.enterStep' | transloco }}</li>
        </ol>
        <ui-qr [text]="s.uri" [label]="'settings.qrLabel' | transloco" />
        <ui-details [label]="'settings.cannotScan' | transloco">
          <p>{{ 'settings.enterKey' | transloco }}</p>
          <p>
            <code class="key">{{ s.secret }}</code>
          </p>
        </ui-details>
        <form [uiForm]="form" (submitted)="enable()">
          <ui-field [label]="'settings.code' | transloco" [hint]="'settings.sixDigits' | transloco"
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
            <button uiButton [busy]="form.busy()">{{ 'settings.confirmTurnOn' | transloco }}</button>
            <button uiButton="secondary" type="button" (click)="cancel()">
              {{ 'common.cancel' | transloco }}
            </button>
          </ui-actions>
        </form>
      } @else {
        <form [uiForm]="form" (submitted)="start()">
          <ui-field
            class="narrow"
            [label]="'common.password' | transloco"
            [hint]="'settings.provesItsYou' | transloco"
            ><input
              uiInput
              type="password"
              name="password"
              autocomplete="current-password"
              required
              [(ngModel)]="password"
          /></ui-field>
          <ui-actions
            ><button uiButton="secondary" [busy]="form.busy()">
              {{ 'settings.turnOn' | transloco }}
            </button></ui-actions
          >
        </form>
      }
    </ui-card>
  `,
  styles: `
    .narrow {
      max-width: 380px;
    }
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
    const ok = await this.form.run(async () =>
      this.setup.set(
        await this.api.post<{ secret: string; uri: string }>('auth/two-factor/setup', {
          password: this.password(),
        }),
      ),
    );
    if (ok) this.password.set('');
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
    this.form.success.set(tr('settings.twoFactorDisabled'));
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
