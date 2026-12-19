import { ChangeDetectionStrategy, Component, inject, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { Role } from '../../core/auth';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Choices, DayPipe, Dialog, Field, Form, Icon, Notice, UiInput } from '../../ui';
import { INVITE_ROLES, inviteLink } from './model';

/** Makes a one-time link for a new person; the owner copies it and hands it over. */
@Component({
  selector: 'app-invite-dialog',
  imports: [Actions, Button, Choices, DayPipe, Dialog, Field, Form, FormsModule, Icon, Notice, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog heading="Zaproś osobę" [(open)]="open">
      @if (link(); as l) {
        <ui-notice kind="success">
          <p>
            <strong
              >Link jest gotowy. Skopiuj go teraz i przekaż tej osobie, bo drugi raz go nie pokażemy.</strong
            >
          </p>
          <p class="meta">Działa raz, do {{ expires() | day }}. Możesz go cofnąć na liście zaproszeń.</p>
          <pre tabindex="0" data-testid="invite-link">{{ l }}</pre>
          <button uiButton="secondary" [small]="true" type="button" (click)="copy(l)">
            <ui-icon name="copy" />{{ copied() ? 'Skopiowany' : 'Kopiuj link' }}
          </button>
        </ui-notice>
        <ui-actions><button uiButton type="button" (click)="open.set(false)">Gotowe</button></ui-actions>
      } @else {
        <form [uiForm]="form" (submitted)="send()">
          <ui-field label="E-mail" hint="Ta osoba zaloguje się tym adresem">
            <input uiInput type="email" name="email" required maxlength="200" [(ngModel)]="email" />
          </ui-field>
          <ui-choices label="Rola" [options]="roles" [(value)]="role" />
          <p class="meta">
            Bilans nie wysyła maili. Powstanie link ważny 7 dni do przekazania tej osobie, na przykład w
            komunikatorze.
          </p>
          <ui-actions><button uiButton [busy]="form.busy()">Utwórz link</button></ui-actions>
        </form>
      }
    </ui-dialog>
  `,
  styles: `
    form {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    pre {
      margin: 10px 0;
      padding: 12px;
      overflow-x: auto;
      border-radius: var(--radius-s);
      background: var(--card);
      font-size: var(--type-s);
      white-space: pre-wrap;
      word-break: break-all;
    }
  `,
})
export class InviteDialog {
  private readonly api = inject(Api);
  readonly open = model(false);
  readonly invited = output();
  protected readonly form = new Submit();
  protected readonly roles = INVITE_ROLES;
  protected readonly email = signal('');
  protected readonly role = signal<Role>('manager');
  protected readonly link = signal<string | null>(null);
  protected readonly expires = signal('');
  protected readonly copied = signal(false);

  reset() {
    this.email.set('');
    this.role.set('manager');
    this.link.set(null);
    this.copied.set(false);
    this.form.reset();
  }

  protected async send() {
    const ok = await this.form.run(async () => {
      const r = await this.api.post<{ token: string; expiresAt: string }>('household/invites', {
        email: this.email().trim(),
        role: this.role(),
      });
      this.link.set(inviteLink(location.origin, r.token));
      this.expires.set(r.expiresAt);
    });
    if (ok) this.invited.emit();
  }

  protected async copy(link: string) {
    await navigator.clipboard.writeText(link);
    this.copied.set(true);
  }
}
