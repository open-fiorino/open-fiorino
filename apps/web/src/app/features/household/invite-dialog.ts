import { ChangeDetectionStrategy, Component, inject, model, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { Role } from '../../core/auth';
import { Api, get } from '../../core/api';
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
  LinkBox,
  Notice,
  UiInput,
} from '../../ui';
import { AskShow } from '../badges/ask-show';
import type { ProfileSettings } from '../badges/public-model';
import { inviteLink, ROLE_CHOICES } from './model';
import { TranslocoPipe } from '@jsverse/transloco';

/** Makes a one-time link for a new person; the owner copies it and hands it over. */
@Component({
  selector: 'app-invite-dialog',
  imports: [
    TranslocoPipe,
    Actions,
    AskShow,
    Button,
    Check,
    Choices,
    DayPipe,
    Dialog,
    Field,
    Form,
    FormsModule,
    LinkBox,
    Notice,
    RouterLink,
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
          <ui-link-box data-testid="invite-link" [link]="l" />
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
          <app-ask-show [settings]="profile.value()" />
          <p class="meta">
            {{ 'household.inviteExplained' | transloco }}
            @if (profile.value()?.invites) {
              {{ 'household.otherInvite' | transloco }}
              <a routerLink="/badges/profile" (click)="open.set(false)">{{
                'badges.inviteApp' | transloco
              }}</a>
            }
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
  `,
})
export class InviteDialog {
  private readonly api = inject(Api);
  readonly open = model(false);
  readonly invited = output();
  protected readonly profile = get<ProfileSettings>(() => (this.open() ? { url: 'profile' } : undefined));
  private readonly ask = viewChild(AskShow);
  protected readonly form = new Submit();
  protected readonly roles = ROLE_CHOICES;
  protected readonly email = signal('');
  protected readonly role = signal<Role>('viewer');
  protected readonly child = signal(false);
  protected readonly link = signal<string | null>(null);
  protected readonly expires = signal('');

  reset() {
    this.email.set('');
    this.role.set('viewer');
    this.child.set(false);
    this.link.set(null);
    this.form.reset();
  }

  protected async send() {
    const ok = await this.form.run(async () => {
      await this.ask()?.save();
      const r = await this.api.post<{ token: string; expiresAt: string }>('household/invites', {
        email: this.email().trim(),
        role: this.role() === 'viewer' && this.child() ? 'child' : this.role(),
      });
      this.link.set(inviteLink(location.origin, r.token));
      this.expires.set(r.expiresAt);
    });
    if (ok) this.invited.emit();
  }
}
