import { ChangeDetectionStrategy, Component, inject, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { Role } from '../../core/auth';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import {
  Actions,
  Button,
  Check,
  Choices,
  DayPipe,
  Dialog,
  Field,
  Form,
  Icon,
  Notice,
  UiInput,
} from '../../ui';
import { inviteLink, ROLE_CHOICES } from './model';
import { TranslocoPipe } from '@jsverse/transloco';

/** Makes a one-time link for a new person; the owner copies it and hands it over. */
@Component({
  selector: 'app-invite-dialog',
  imports: [
    TranslocoPipe,
    Actions,
    Button,
    Check,
    Choices,
    DayPipe,
    Dialog,
    Field,
    Form,
    FormsModule,
    Icon,
    Notice,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'household.invite' | transloco" [(open)]="open">
      @if (link(); as l) {
        <ui-notice kind="success">
          <p>
            <strong>{{ 'household.linkReady' | transloco }}</strong>
          </p>
          <p class="meta">{{ 'household.linkOnce' | transloco: { expires: (expires() | day) } }}</p>
          <pre tabindex="0" data-testid="invite-link">{{ l }}</pre>
          <button uiButton="secondary" [small]="true" type="button" (click)="copy(l)">
            <ui-icon name="copy" />{{
              copied() ? ('household.copied' | transloco) : ('household.copyLink' | transloco)
            }}
          </button>
        </ui-notice>
        <ui-actions
          ><button uiButton type="button" (click)="open.set(false)">
            {{ 'common.done' | transloco }}
          </button></ui-actions
        >
      } @else {
        <form [uiForm]="form" (submitted)="send()">
          <ui-field [label]="'common.email' | transloco" [hint]="'household.emailHint' | transloco">
            <input uiInput type="email" name="email" required maxlength="200" [(ngModel)]="email" />
          </ui-field>
          <ui-choices [label]="'household.role' | transloco" [options]="roles" [(value)]="role" />
          @if (role() === 'viewer') {
            <ui-check
              [label]="'household.childAccount' | transloco"
              [hint]="'household.childAccountHint' | transloco"
              [(checked)]="child"
            />
          }
          <p class="meta">
            {{ 'household.inviteExplained' | transloco }}
          </p>
          <ui-actions
            ><button uiButton [busy]="form.busy()">
              {{ 'household.createLink' | transloco }}
            </button></ui-actions
          >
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
  protected readonly roles = ROLE_CHOICES;
  protected readonly email = signal('');
  protected readonly role = signal<Role>('importer');
  protected readonly child = signal(false);
  protected readonly link = signal<string | null>(null);
  protected readonly expires = signal('');
  protected readonly copied = signal(false);

  reset() {
    this.email.set('');
    this.role.set('importer');
    this.child.set(false);
    this.link.set(null);
    this.copied.set(false);
    this.form.reset();
  }

  protected async send() {
    const ok = await this.form.run(async () => {
      const r = await this.api.post<{ token: string; expiresAt: string }>('household/invites', {
        email: this.email().trim(),
        role: this.role() === 'viewer' && this.child() ? 'child' : this.role(),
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
