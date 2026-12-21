import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText, get } from '../../core/api';
import { Submit } from '../../core/submit';
import {
  Sort,
  Actions,
  Button,
  Card,
  DayPipe,
  Dialog,
  Field,
  Form,
  HowTo,
  Icon,
  Notice,
  Skeleton,
  SortHead,
  Table,
  UiInput,
} from '../../ui';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

interface PdfPassword {
  id: number;
  name: string;
  sender: string;
  updatedAt: string;
}

/** Passwords to PDF statements, one per broker; they are written, never shown back. */
@Component({
  selector: 'app-pdf-vault',
  imports: [
    SortHead,
    TranslocoPipe,
    Actions,
    Button,
    Card,
    DayPipe,
    Dialog,
    Field,
    Form,
    FormsModule,
    HowTo,
    Icon,
    Notice,
    Skeleton,
    Table,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card
      id="sejf"
      [heading]="'import.passwordVault' | transloco"
      [lead]="'import.passwordVaultLead' | transloco"
    >
      <ui-how-to
        uiCardActions
        [heading]="'import.passwordVault' | transloco"
        scene="passwords"
        [steps]="steps"
      >
        <p class="meta">{{ 'import.vaultSafe' | transloco }}</p>
      </ui-how-to>
      @if (error() || passwords.error(); as e) {
        <ui-notice kind="error">{{ error() || errorText(e) }}</ui-notice>
      }
      @if (passwords.value(); as list) {
        @if (list.length) {
          <ui-table>
            <table>
              <thead>
                <tr>
                  <th scope="col" [uiSort]="sort" key="name">{{ 'common.name' | transloco }}</th>
                  <th scope="col" [uiSort]="sort" key="sender">{{ 'import.sender' | transloco }}</th>
                  <th scope="col" [uiSort]="sort" key="updatedAt" down>
                    {{ 'import.changedAt' | transloco }}
                  </th>
                  <th scope="col">
                    <span class="visually-hidden">{{ 'common.actions' | transloco }}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                @for (p of sort.rows(list); track p.id) {
                  <tr>
                    <th scope="row" class="lead">{{ p.name }}</th>
                    <td [attr.data-label]="'import.sender' | transloco">
                      {{ p.sender || ('import.any' | transloco) }}
                    </td>
                    <td [attr.data-label]="'import.changedAt' | transloco">{{ p.updatedAt | day }}</td>
                    <td class="right">
                      <span class="row">
                        <button
                          uiButton="secondary"
                          [small]="true"
                          type="button"
                          [attr.aria-label]="'import.changePasswordOf' | transloco: { name: p.name }"
                          (click)="edit(p)"
                        >
                          <ui-icon name="edit" />{{ 'common.change' | transloco }}
                        </button>
                        @if (confirming() === p.id) {
                          <button uiButton="danger" [small]="true" type="button" (click)="remove(p.id)">
                            {{ 'import.removePassword' | transloco: { name: p.name } }}
                          </button>
                        } @else {
                          <button
                            uiButton="icon"
                            type="button"
                            [attr.aria-label]="'import.removePasswordOf' | transloco: { name: p.name }"
                            (click)="confirming.set(p.id)"
                          >
                            <ui-icon name="trash" />
                          </button>
                        }
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </ui-table>
        }
      } @else if (passwords.isLoading()) {
        <ui-skeleton [lines]="2" />
      }
      <form [uiForm]="form" (submitted)="add()">
        <div class="form-grid">
          <ui-field [label]="'common.name' | transloco" [hint]="'import.passwordNameHint' | transloco"
            ><input uiInput name="name" autocomplete="off" required [(ngModel)]="name"
          /></ui-field>
          <ui-field [label]="'import.sender' | transloco" [hint]="senderHint"
            ><input uiInput name="sender" autocomplete="off" [(ngModel)]="sender"
          /></ui-field>
          <ui-field [label]="'import.pdfPassword' | transloco"
            ><input
              uiInput
              name="password"
              type="password"
              autocomplete="new-password"
              required
              [(ngModel)]="password"
          /></ui-field>
        </div>
        <ui-actions
          ><button uiButton="secondary" [busy]="form.busy()">
            {{ 'import.addPassword' | transloco }}
          </button></ui-actions
        >
      </form>
    </ui-card>

    <ui-dialog
      [heading]="'import.changePassword' | transloco: { name: editing()?.name ?? '' }"
      [(open)]="editOpen"
    >
      <form [uiForm]="editForm" (submitted)="saveEdit()">
        <ui-field [label]="'common.name' | transloco"
          ><input uiInput name="name" autocomplete="off" required [(ngModel)]="editName"
        /></ui-field>
        <ui-field [label]="'import.sender' | transloco" [hint]="senderHint"
          ><input uiInput name="sender" autocomplete="off" [(ngModel)]="editSender"
        /></ui-field>
        <ui-field
          [label]="'import.newPdfPassword' | transloco"
          [hint]="'import.keepPasswordShort' | transloco"
          ><input
            uiInput
            name="password"
            type="password"
            autocomplete="new-password"
            [(ngModel)]="editPassword"
        /></ui-field>
        <ui-actions
          ><button uiButton [busy]="editForm.busy()">{{ 'common.save' | transloco }}</button></ui-actions
        >
      </form>
    </ui-dialog>
  `,
  styles: `
    td .row {
      flex-wrap: nowrap;
      justify-content: flex-end;
    }
  `,
})
export class PdfVault {
  protected readonly steps = [tr('import.vaultStep1'), tr('import.vaultStep2'), tr('import.vaultStep3')];
  protected readonly sort = new Sort();
  private readonly api = inject(Api);
  protected readonly errorText = errorText;
  protected readonly senderHint = tr('import.senderHint');
  protected readonly passwords = get<PdfPassword[]>(() => ({ url: 'mail/passwords' }));
  protected readonly error = signal('');
  protected readonly confirming = signal<number | null>(null);

  protected readonly form = new Submit();
  protected readonly name = signal('');
  protected readonly sender = signal('');
  protected readonly password = signal('');

  protected readonly editForm = new Submit();
  protected readonly editing = signal<PdfPassword | null>(null);
  protected readonly editOpen = signal(false);
  protected readonly editName = signal('');
  protected readonly editSender = signal('');
  protected readonly editPassword = signal('');

  protected async add() {
    const body = { name: this.name().trim(), sender: this.sender().trim(), password: this.password() };
    if (!(await this.form.run(() => this.api.post('mail/passwords', body)))) return;
    this.password.set('');
    this.name.set('');
    this.sender.set('');
    this.form.success.set(tr('import.passwordSaved'));
    this.passwords.reload();
  }

  protected edit(p: PdfPassword) {
    this.editForm.reset();
    this.editing.set(p);
    this.editName.set(p.name);
    this.editSender.set(p.sender);
    this.editPassword.set('');
    this.editOpen.set(true);
  }

  protected async saveEdit() {
    const p = this.editing();
    if (!p) return;
    const body = {
      name: this.editName().trim(),
      sender: this.editSender().trim(),
      ...(this.editPassword() ? { password: this.editPassword() } : {}),
    };
    if (!(await this.editForm.run(() => this.api.patch(`mail/passwords/${p.id}`, body)))) return;
    this.editPassword.set('');
    this.editOpen.set(false);
    this.passwords.reload();
  }

  protected async remove(id: number) {
    this.confirming.set(null);
    this.error.set('');
    try {
      await this.api.delete(`mail/passwords/${id}`);
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.passwords.reload();
  }
}
