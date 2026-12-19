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
import { Actions, Button, Card, Check, Details, Field, Form, plural, UiInput } from '../../ui';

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
  imports: [Actions, Button, Card, Check, Details, Field, Form, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card
      heading="Skrzynka mailowa"
      lead="Bilans czyta jeden folder poczty tylko do odczytu i importuje załączniki z wyciągami."
    >
      <form [uiForm]="form" (submitted)="submit()">
        <div class="form-grid">
          <ui-field label="Serwer IMAP" hint="Na przykład imap.example.com"
            ><input uiInput name="host" autocomplete="off" required [(ngModel)]="host"
          /></ui-field>
          <ui-field label="Port" [hint]="tls() ? 'Zwykle 993' : 'Bez TLS zwykle 143'"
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
          <ui-field label="Login"
            ><input uiInput name="username" autocomplete="off" required [(ngModel)]="username"
          /></ui-field>
          <ui-field label="Hasło" [hint]="passwordHint()"
            ><input
              uiInput
              name="password"
              type="password"
              autocomplete="new-password"
              [required]="!mailbox()"
              [(ngModel)]="password"
          /></ui-field>
          <ui-field
            label="Folder"
            hint="Załóż w poczcie folder i filtr, który przenosi tam maile od banku i brokera."
            ><input uiInput name="folder" autocomplete="off" required [(ngModel)]="folder"
          /></ui-field>
        </div>
        <ui-check
          label="Szyfrowanie TLS"
          hint="Zostaw włączone, chyba że serwer go nie obsługuje."
          [checked]="tls()"
          (checkedChange)="setTls($event)"
        />
        <ui-field
          label="Dozwoleni nadawcy"
          hint="Jeden adres albo domena w linii. Maile od innych nadawców są odrzucane."
        >
          <textarea uiInput name="senders" rows="3" [(ngModel)]="senders"></textarea>
        </ui-field>
        <ui-actions>
          <button uiButton [busy]="form.busy()" (click)="intent.set('save')">Zapisz</button>
          <button uiButton="secondary" [busy]="form.busy()" (click)="intent.set('test')">
            Sprawdź połączenie
          </button>
          @if (mailbox()) {
            @if (confirming()) {
              <button uiButton="danger" type="button" (click)="remove()">Tak, odłącz skrzynkę</button>
            } @else {
              <button uiButton="link" type="button" (click)="confirming.set(true)">Odłącz skrzynkę</button>
            }
          }
        </ui-actions>
      </form>
      <ui-details label="Co odbieramy">
        <p>
          Mail do {{ limits().maxMessageMb }} MB, najwyżej {{ attachments() }}, każdy do
          {{ limits().maxAttachmentMb }} MB.
        </p>
        <p>
          Czytamy folder tylko do odczytu: nic nie usuwamy ani nie oznaczamy. Załączniki CSV, MT940 i XLSX idą
          przez te same parsery co wgrany plik. PDF z XTB (potwierdzenie transakcji) rozpoznajemy próbnie.
          Nieznany PDF czeka jako „Nie rozpoznano” i niczego nie dopisuje.
        </p>
      </ui-details>
    </ui-card>
  `,
})
export class MailBox {
  private readonly api = inject(Api);
  readonly mailbox = input<Mailbox | null>(null);
  readonly limits = input.required<MailLimits>();
  /** After a save or a disconnect; the parent reads the mailbox again. */
  readonly changed = output<void>();
  protected readonly form = new Submit();
  protected readonly intent = signal<'save' | 'test'>('save');
  protected readonly confirming = signal(false);

  // A reload after "Sprawdź teraz" must not wipe what is being typed.
  private readonly saved = computed(() => this.mailbox(), { equal: (a, b) => settings(a) === settings(b) });
  protected readonly host = linkedSignal(() => this.saved()?.host ?? '');
  protected readonly port = linkedSignal(() => this.saved()?.port ?? 993);
  protected readonly tls = linkedSignal(() => this.saved()?.tls ?? true);
  protected readonly username = linkedSignal(() => this.saved()?.username ?? '');
  protected readonly folder = linkedSignal(() => this.saved()?.folder ?? 'INBOX');
  protected readonly senders = linkedSignal(() => this.saved()?.senders.join('\n') ?? '');
  protected readonly password = signal('');

  protected readonly passwordHint = computed(() =>
    this.mailbox()
      ? 'Zostaw puste, żeby zachować zapisane hasło. Najlepiej hasło aplikacji, nie główne hasło do poczty.'
      : 'Najlepiej hasło aplikacji, nie główne hasło do poczty.',
  );
  protected readonly attachments = computed(() =>
    plural(this.limits().maxAttachments, 'załącznik', 'załączniki', 'załączników'),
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
        this.form.success.set(
          `Połączenie działa. W folderze jest ${plural(count, 'mail', 'maile', 'maili')}.`,
        );
      }
      return;
    }
    const senders = this.senders()
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!(await this.form.run(() => this.api.put('mail/mailbox', { ...connection, senders })))) return;
    this.password.set('');
    this.form.success.set('Skrzynka zapisana.');
    this.changed.emit();
  }

  protected async remove() {
    this.confirming.set(false);
    if (!(await this.form.run(() => this.api.delete('mail/mailbox')))) return;
    this.password.set('');
    this.form.success.set('Skrzynka odłączona.');
    this.changed.emit();
  }
}
