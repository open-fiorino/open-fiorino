import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText, getPage, type Page } from '../../core/api';
import { Submit } from '../../core/submit';
import { urlState } from '../../core/url-state';
import {
  Actions,
  Button,
  Card,
  DayPipe,
  Empty,
  Field,
  FilterBar,
  Form,
  Notice,
  Pagination,
  Pill,
  plural,
  shortDay,
  Skeleton,
  Table,
  UiInput,
} from '../../ui';
import type { Mailbox } from './mail-box';

type Status = 'imported' | 'duplicate' | 'password' | 'unrecognized' | 'skipped' | 'rejected' | 'failed';
interface Message {
  id: number;
  sender: string;
  subject: string;
  sentAt: string | null;
  status: Status;
  reason: string;
  attachments: { name: string; kind: string }[];
}

const STATUSES: Record<Status, { label: string; kind: 'neutral' | 'ok' | 'warn' | 'err' }> = {
  imported: { label: 'Dopisano', kind: 'ok' },
  duplicate: { label: 'Już było', kind: 'neutral' },
  password: { label: 'Czeka na hasło', kind: 'warn' },
  unrecognized: { label: 'Nie rozpoznano', kind: 'warn' },
  skipped: { label: 'Pominięty', kind: 'neutral' },
  rejected: { label: 'Odrzucony', kind: 'err' },
  failed: { label: 'Błąd', kind: 'err' },
};

/** Mails read from the folder, with what became of each; "Sprawdź teraz" reads new ones. */
@Component({
  selector: 'app-mail-messages',
  imports: [
    Actions,
    Button,
    Card,
    DayPipe,
    Empty,
    Field,
    FilterBar,
    Form,
    FormsModule,
    Notice,
    Pagination,
    Pill,
    Skeleton,
    Table,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card heading="Skrzynka importu" [lead]="checked()">
      <form class="inline" [uiForm]="form" (submitted)="check()">
        <ui-actions><button uiButton [busy]="form.busy()">Sprawdź teraz</button></ui-actions>
      </form>
      @if (mailbox().lastError; as e) {
        <ui-notice kind="warning">Ostatnie sprawdzenie się nie udało: {{ e }}</ui-notice>
      }
      @if (!blank()) {
        <ui-filter-bar
          label="Szukaj maili"
          [(text)]="text"
          [(open)]="advanced"
          [active]="filters().status ? 1 : 0"
          (cleared)="setStatus('')"
        >
          <ui-field label="Status">
            <select uiInput [ngModel]="filters().status" (ngModelChange)="setStatus($event)">
              <option value="">Wszystkie</option>
              @for (s of statuses; track s[0]) {
                <option [value]="s[0]">{{ s[1].label }}</option>
              }
            </select>
          </ui-field>
        </ui-filter-bar>
      }
      @if (messages.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      }
      @if (rows(); as r) {
        @if (r.total) {
          <ui-table class="compact">
            <table>
              <thead>
                <tr>
                  <th scope="col">Mail</th>
                  <th scope="col">Wysłany</th>
                  <th scope="col">Załączniki</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                @for (m of r.items; track m.id) {
                  <tr>
                    <th scope="row" class="lead">
                      {{ m.sender }}
                      <span class="sub">{{ m.subject || '(bez tematu)' }}</span>
                      @if (m.reason) {
                        <span class="sub">{{ m.reason }}</span>
                      }
                      <span class="sub phone-only">{{ m.sentAt | day }}</span>
                    </th>
                    <td data-label="Wysłany" class="nowrap">{{ m.sentAt | day }}</td>
                    <td data-label="Załączniki" class="files">{{ files(m) }}</td>
                    <td class="key">
                      <ui-pill [kind]="status(m.status).kind">{{ status(m.status).label }}</ui-pill>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </ui-table>
          <ui-pagination [(page)]="page" [total]="r.total" [pageSize]="size" />
        } @else if (blank()) {
          <ui-empty icon="import" heading="Nic jeszcze nie przyszło" text="Kliknij Sprawdź teraz." />
        } @else {
          <ui-empty icon="search" heading="Nic nie pasuje do filtrów">
            <button uiButton="secondary" type="button" (click)="text.set(''); setStatus('')">
              Wyczyść filtry
            </button>
          </ui-empty>
        }
      } @else if (messages.isLoading()) {
        <ui-skeleton />
      }
    </ui-card>
  `,
  styles: `
    .files {
      overflow-wrap: anywhere;
    }
  `,
})
export class MailMessages {
  private readonly api = inject(Api);
  readonly mailbox = input.required<Mailbox>();
  /** After "Sprawdź teraz", also a failed one; true when some mail added operations. */
  readonly checkedNow = output<boolean>();
  protected readonly errorText = errorText;
  protected readonly statuses = Object.entries(STATUSES);
  protected readonly size = 20;
  protected readonly form = new Submit();
  protected readonly text = signal('');
  protected readonly query = signal('');
  protected readonly filters = urlState({ status: '' });
  protected readonly advanced = signal(false);
  protected readonly page = linkedSignal<unknown, number>({
    source: () => [this.query(), this.filters()],
    computation: () => 1,
  });
  protected readonly messages = getPage<Message>(() => ({
    url: 'mail/messages',
    query: { q: this.query(), status: this.filters().status, page: this.page(), pageSize: this.size },
  }));
  protected readonly rows = linkedSignal<Page<Message> | undefined, Page<Message> | undefined>({
    source: () => (this.messages.hasValue() ? this.messages.value() : undefined),
    computation: (now, before) => now ?? before?.value,
  });
  /** Nothing came yet, as opposed to nothing found. */
  protected readonly blank = computed(
    () => this.rows()?.total === 0 && !this.filters().status && !this.query(),
  );
  protected readonly checked = computed(() => {
    const at = this.mailbox().checkedAt;
    return at ? `Sprawdzono ${shortDay(at)}.` : 'Jeszcze nie sprawdzono.';
  });

  constructor() {
    effect((done) => {
      const text = this.text().trim();
      const timer = setTimeout(() => this.query.set(text), 250);
      done(() => clearTimeout(timer));
    });
  }

  protected status = (s: Status) => STATUSES[s] ?? { label: s, kind: 'neutral' as const };
  protected files = (m: Message) => m.attachments.map((a) => a.name).join(', ') || '–';
  protected setStatus(status: string) {
    this.filters.set({ status });
  }

  protected async check() {
    let result = { fetched: 0, imported: 0 };
    const ok = await this.form.run(async () => {
      result = await this.api.post<{ fetched: number; imported: number }>('mail/check');
    });
    this.messages.reload();
    this.checkedNow.emit(ok && result.imported > 0);
    if (!ok) return;
    const { fetched, imported } = result;
    this.form.success.set(
      !fetched
        ? imported
          ? `Nie ma nowych maili. Dopisano operacje z ${plural(imported, 'maila', 'maili', 'maili')}, które czekały na hasło.`
          : 'Nie ma nowych maili.'
        : `Nowe maile: ${fetched}. ${imported ? `Operacje dopisano z ${plural(imported, 'maila', 'maili', 'maili')}.` : 'Nic z nich nie dopisano.'}`,
    );
  }
}
