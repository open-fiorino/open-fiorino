import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, DayPipe, Dialog, Form, LinkBox, Notice } from '../../ui';
import { AskShow } from './ask-show';
import { appInviteLink, type ProfileSettings } from './public-model';

/** Makes a one-time link to the app for someone who will have an account and a home of their own. */
@Component({
  selector: 'app-app-invite-dialog',
  imports: [Actions, AskShow, Button, DayPipe, Dialog, Form, LinkBox, Notice, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'badges.inviteApp' | transloco" [(open)]="open">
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
          <p>{{ 'badges.inviteAppText' | transloco }}</p>
          <app-ask-show [settings]="settings()" />
          <ui-actions
            ><button uiButton [busy]="form.busy()">
              {{ 'household.createLink' | transloco }}
            </button></ui-actions
          >
        </form>
      }
    </ui-dialog>
  `,
})
export class AppInviteDialog {
  private readonly api = inject(Api);
  readonly open = model(false);
  readonly settings = input<ProfileSettings>();
  readonly invited = output();
  protected readonly form = new Submit();
  protected readonly link = signal<string | null>(null);
  protected readonly expires = signal('');
  private readonly ask = viewChild(AskShow);

  constructor() {
    effect(() => {
      if (this.open()) return;
      this.link.set(null);
      this.form.reset();
    });
  }

  protected async send() {
    const ok = await this.form.run(async () => {
      await this.ask()?.save();
      const r = await this.api.post<{ token: string; expiresAt: string }>('profile/invites');
      this.link.set(appInviteLink(location.origin, r.token));
      this.expires.set(r.expiresAt);
    });
    if (ok) this.invited.emit();
  }
}
