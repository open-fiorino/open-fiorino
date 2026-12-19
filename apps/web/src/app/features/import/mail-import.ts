import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { errorText, get } from '../../core/api';
import { Card, Notice, Skeleton } from '../../ui';
import { MailBox, type MailInfo } from './mail-box';
import { MailMessages } from './mail-messages';
import { PdfVault } from './pdf-vault';
import { TranslocoPipe } from '@jsverse/transloco';

/** Statements from the mailbox: the connection, the mails read and the vault of PDF passwords. */
@Component({
  selector: 'app-mail-import',
  imports: [TranslocoPipe, Card, MailBox, MailMessages, Notice, PdfVault, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { id: 'mailbox', class: 'stack' },
  template: `
    @if (mail.value(); as m) {
      @if (m.enabled) {
        <app-mail-box [mailbox]="m.mailbox" [limits]="m.limits" (changed)="mail.reload()" />
        @if (m.mailbox; as box) {
          <app-mail-messages [mailbox]="box" (checkedNow)="checked($event)" />
        }
        <app-pdf-vault />
      } @else {
        <ui-card [heading]="'import.mailbox' | transloco">
          <ui-notice kind="warning">
            {{ 'import.secretMissing' | transloco }}
          </ui-notice>
        </ui-card>
      }
    } @else if (mail.error(); as e) {
      <ui-card [heading]="'import.mailbox' | transloco">
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      </ui-card>
    } @else {
      <ui-card><ui-skeleton /></ui-card>
    }
  `,
})
export class MailImport {
  /** After mails added operations, so the list of uploads can refresh. */
  readonly imported = output<boolean>();
  protected readonly errorText = errorText;
  protected readonly mail = get<MailInfo>(() => ({ url: 'mail' }));

  protected checked(imported: boolean) {
    this.mail.reload();
    if (imported) this.imported.emit(true);
  }
}
