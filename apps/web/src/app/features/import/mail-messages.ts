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
import { Api, errorText, getPage, latest } from '../../core/api';
import { Submit } from '../../core/submit';
import { urlState } from '../../core/url-state';
import {
  Sort,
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
  SortHead,
  Table,
  UiInput,
} from '../../ui';
import type { Mailbox } from './mail-box';
import { debounce } from '../../core/debounce';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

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
  imported: { label: tr('import.statusImported'), kind: 'ok' },
  duplicate: { label: tr('import.statusDuplicate'), kind: 'neutral' },
  password: { label: tr('import.statusPassword'), kind: 'warn' },
  unrecognized: { label: tr('import.statusUnknown'), kind: 'warn' },
  skipped: { label: tr('import.statusSkipped'), kind: 'neutral' },
  rejected: { label: tr('import.statusRejected'), kind: 'err' },
  failed: { label: tr('import.statusFailed'), kind: 'err' },
};

/** Mails read from the folder, with what became of each; "Check now" reads new ones. */
@Component({
  selector: 'app-mail-messages',
  imports: [
    SortHead,
    TranslocoPipe,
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
    <ui-card [heading]="'import.importMailbox' | transloco" [lead]="checked()">
      <form class="inline" [uiForm]="form" (submitted)="check()">
        <ui-actions
          ><button uiButton [busy]="form.busy()">{{ 'import.checkNow' | transloco }}</button></ui-actions
        >
      </form>
      @if (mailbox().lastError; as e) {
        <ui-notice kind="warning">{{ 'import.lastCheckFailed' | transloco: { e: e } }}</ui-notice>
      }
      @if (!blank()) {
        <ui-filter-bar
          [label]="'import.searchMail' | transloco"
          [(text)]="text"
          [(open)]="advanced"
          [active]="filters().status ? 1 : 0"
          (cleared)="setStatus('')"
        >
          <ui-field [label]="'import.status' | transloco">
            <select uiInput [ngModel]="filters().status" (ngModelChange)="setStatus($event)">
              <option value="">{{ 'common.all' | transloco }}</option>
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
                  <th scope="col" [uiSort]="sort" key="sender">{{ 'import.mail' | transloco }}</th>
                  <th scope="col" [uiSort]="sort" key="received" down>{{ 'import.sentAt' | transloco }}</th>
                  <th scope="col">{{ 'import.attachments' | transloco }}</th>
                  <th scope="col" [uiSort]="sort" key="status">{{ 'import.status' | transloco }}</th>
                </tr>
              </thead>
              <tbody>
                @for (m of r.items; track m.id) {
                  <tr>
                    <th scope="row" class="lead">
                      {{ m.sender }}
                      <span class="sub">{{ m.subject || ('import.noSubject' | transloco) }}</span>
                      @if (m.reason) {
                        <span class="sub">{{ m.reason }}</span>
                      }
                      <span class="sub phone-only">{{ m.sentAt | day }}</span>
                    </th>
                    <td [attr.data-label]="'import.sentAt' | transloco" class="nowrap">
                      {{ m.sentAt | day }}
                    </td>
                    <td [attr.data-label]="'import.attachments' | transloco" class="files">{{ files(m) }}</td>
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
          <ui-empty
            small
            scene="emptyMailbox"
            [heading]="'import.nothingYet' | transloco"
            [text]="'import.pressCheck' | transloco"
          />
        } @else {
          <ui-empty small scene="search" [heading]="'common.noMatch' | transloco">
            <button uiButton="secondary" type="button" (click)="text.set(''); setStatus('')">
              {{ 'common.clearFilters' | transloco }}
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
  protected readonly sort = new Sort('-received');
  private readonly api = inject(Api);
  readonly mailbox = input.required<Mailbox>();
  /** After "Check now", also a failed one; true when some mail added operations. */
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
    source: () => [this.query(), this.filters(), this.sort.order()],
    computation: () => 1,
  });
  protected readonly messages = getPage<Message>(() => ({
    url: 'mail/messages',
    query: {
      q: this.query(),
      status: this.filters().status,
      page: this.page(),
      pageSize: this.size,
      sort: this.sort.order(),
    },
  }));
  protected readonly rows = latest(this.messages);
  /** Nothing came yet, as opposed to nothing found. */
  protected readonly blank = computed(
    () => this.rows()?.total === 0 && !this.filters().status && !this.query(),
  );
  protected readonly checked = computed(() => {
    const at = this.mailbox().checkedAt;
    return at ? tr('import.checkedAt', { at: shortDay(at) }) : tr('import.neverChecked');
  });

  constructor() {
    debounce(this.text, this.query);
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
          ? tr('import.importedAfterPassword', { count: plural(imported, 'import.mailCountGenitive') })
          : tr('import.noNewMail')
        : tr('import.newMail', {
            fetched,
            word: imported
              ? tr('import.importedFrom', { count: plural(imported, 'import.mailCountGenitive') })
              : tr('import.nothingImported'),
          }),
    );
  }
}
