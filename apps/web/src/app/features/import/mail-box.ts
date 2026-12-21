import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Check, Field, Form, HowTo, plural, UiInput, Scene } from '../../ui';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

export interface Mailbox {
  host: string;
  port: number;
  tls: boolean;
  username: string;
  folder: string;
  senders: string[];
  checkedAt: string | null;
  lastError: string | null;
}
export interface MailLimits {
  maxMessageMb: number;
  maxAttachmentMb: number;
  maxAttachments: number;
}
export interface MailInfo {
  enabled: boolean;
  limits: MailLimits;
  mailbox: Mailbox | null;
}

const settings = (m: Mailbox | null) =>
  m && JSON.stringify([m.host, m.port, m.tls, m.username, m.folder, m.senders]);

/** Connection to the IMAP folder Bilans reads: test, save, disconnect. */
@Component({
  selector: 'app-mail-box',
  imports: [TranslocoPipe, Actions, Button, Card, Check, Field, Form, FormsModule, HowTo, Scene, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'import.mailbox' | transloco" [lead]="'import.mailboxLead' | transloco">
      <ui-how-to
        uiCardActions
        [heading]="'import.connectMailbox' | transloco"
        scene="mailboxReady"
        [steps]="steps"
      >
        <p class="meta">
          {{
            'import.mailLimits'
              | transloco
                : {
                    maxMessageMb: limits().maxMessageMb,
                    attachments: attachments(),
                    maxAttachmentMb: limits().maxAttachmentMb,
                  }
          }}
        </p>
        <p class="meta">
          {{ 'import.mailExplained' | transloco }}
        </p>
      </ui-how-to>
      @if (saved()) {
        <ui-scene name="mailboxReady" [size]="88" />
      }
      <form [uiForm]="form" (submitted)="submit()">
        <div class="form-grid">
          <ui-field [label]="'import.imapServer' | transloco" [hint]="'import.imapExample' | transloco"
            ><input uiInput name="host" autocomplete="off" required [(ngModel)]="host"
          /></ui-field>
          <ui-field
            [label]="'import.port' | transloco"
            [hint]="tls() ? ('import.portTls' | transloco) : ('import.portPlain' | transloco)"
            ><input
              uiInput
              name="port"
              type="number"
              inputmode="numeric"
              min="1"
              max="65535"
              step="1"
              required
              [(ngModel)]="port"
          /></ui-field>
          <ui-field [label]="'import.login' | transloco"
            ><input uiInput name="username" autocomplete="off" required [(ngModel)]="username"
          /></ui-field>
          <ui-field [label]="'common.password' | transloco" [hint]="passwordHint()"
            ><input
              uiInput
              name="password"
              type="password"
              autocomplete="new-password"
              [required]="!mailbox()"
              [(ngModel)]="password"
          /></ui-field>
          <ui-field [label]="'import.folder' | transloco"
            ><input uiInput name="folder" autocomplete="off" required [(ngModel)]="folder"
          /></ui-field>
        </div>
        <ui-check
          [label]="'import.tls' | transloco"
          [hint]="'import.tlsHint' | transloco"
          [checked]="tls()"
          (checkedChange)="setTls($event)"
        />
        <ui-field [label]="'import.senders' | transloco" [hint]="'import.sendersHint' | transloco">
          <textarea uiInput name="senders" rows="3" [(ngModel)]="senders"></textarea>
        </ui-field>
        <ui-actions>
          <button uiButton [busy]="form.busy()" (click)="intent.set('save')">
            {{ 'common.save' | transloco }}
          </button>
          <button uiButton="secondary" [busy]="form.busy()" (click)="intent.set('test')">
            {{ 'import.testConnection' | transloco }}
          </button>
          @if (mailbox()) {
            @if (confirming()) {
              <button uiButton="danger" type="button" (click)="remove()">
                {{ 'import.confirmDisconnect' | transloco }}
              </button>
            } @else {
              <button uiButton="link" type="button" (click)="confirming.set(true)">
                {{ 'import.disconnect' | transloco }}
              </button>
            }
          }
        </ui-actions>
      </form>
    </ui-card>
  `,
})
export class MailBox {
  protected readonly steps = [tr('import.mailStep1'), tr('import.mailStep2'), tr('import.mailStep3')];
  private readonly api = inject(Api);
  readonly mailbox = input<Mailbox | null>(null);
  readonly limits = input.required<MailLimits>();
  /** After a save or a disconnect; the parent reads the mailbox again. */
  readonly changed = output<void>();
  protected readonly form = new Submit();
  protected readonly intent = signal<'save' | 'test'>('save');
  protected readonly confirming = signal(false);

  // A reload after "Check now" must not wipe what is being typed.
  private readonly saved = computed(() => this.mailbox(), { equal: (a, b) => settings(a) === settings(b) });
  protected readonly host = linkedSignal(() => this.saved()?.host ?? '');
  protected readonly port = linkedSignal(() => this.saved()?.port ?? 993);
  protected readonly tls = linkedSignal(() => this.saved()?.tls ?? true);
  protected readonly username = linkedSignal(() => this.saved()?.username ?? '');
  protected readonly folder = linkedSignal(() => this.saved()?.folder ?? 'INBOX');
  protected readonly senders = linkedSignal(() => this.saved()?.senders.join('\n') ?? '');
  protected readonly password = signal('');

  protected readonly passwordHint = computed(() =>
    this.mailbox() ? tr('import.keepPassword') : tr('import.appPassword'),
  );
  protected readonly attachments = computed(() =>
    plural(this.limits().maxAttachments, 'import.attachmentCount'),
  );

  protected setTls(on: boolean) {
    this.tls.set(on);
    if (!on && Number(this.port()) === 993) this.port.set(143);
    if (on && Number(this.port()) === 143) this.port.set(993);
  }

  protected async submit() {
    const connection = {
      host: this.host().trim(),
      port: Number(this.port()),
      tls: this.tls(),
      username: this.username().trim(),
      folder: this.folder().trim(),
      ...(this.password() ? { password: this.password() } : {}),
    };
    if (this.intent() === 'test') {
      let count = 0;
      const ok = await this.form.run(async () => {
        count = (await this.api.post<{ messages: number }>('mail/test', connection)).messages;
      });
      if (ok) {
        this.form.success.set(tr('import.connectionWorks', { count: plural(count, 'import.mailCount') }));
      }
      return;
    }
    const senders = this.senders()
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!(await this.form.run(() => this.api.put('mail/mailbox', { ...connection, senders })))) return;
    this.password.set('');
    this.form.success.set(tr('import.mailboxSaved'));
    this.changed.emit();
  }

  protected async remove() {
    this.confirming.set(false);
    if (!(await this.form.run(() => this.api.delete('mail/mailbox')))) return;
    this.password.set('');
    this.form.success.set(tr('import.mailboxDisconnected'));
    this.changed.emit();
  }
}
