import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText, get } from '../../core/api';
import { Submit } from '../../core/submit';
import {
  Actions,
  Button,
  Card,
  DayPipe,
  Dialog,
  Field,
  Form,
  Icon,
  Notice,
  Skeleton,
  Table,
  UiInput,
} from '../../ui';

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
    Actions,
    Button,
    Card,
    DayPipe,
    Dialog,
    Field,
    Form,
    FormsModule,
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
      heading="Sejf haseł do PDF"
      lead="Hasło podajesz raz dla brokera. Hasła są zaszyfrowane i trzymane osobno od danych. To hasła do plików: nie zalogujesz się nimi do rachunku. Nie widzą ich domownicy."
    >
      @if (error() || passwords.error(); as e) {
        <ui-notice kind="error">{{ error() || errorText(e) }}</ui-notice>
      }
      @if (passwords.value(); as list) {
        @if (list.length) {
          <ui-table>
            <table>
              <thead>
                <tr>
                  <th scope="col">Nazwa</th>
                  <th scope="col">Nadawca</th>
                  <th scope="col">Zmienione</th>
                  <th scope="col"><span class="visually-hidden">Akcje</span></th>
                </tr>
              </thead>
              <tbody>
                @for (p of list; track p.id) {
                  <tr>
                    <th scope="row" class="lead">{{ p.name }}</th>
                    <td data-label="Nadawca">{{ p.sender || 'każdy' }}</td>
                    <td data-label="Zmienione">{{ p.updatedAt | day }}</td>
                    <td class="right">
                      <span class="row">
                        <button
                          uiButton="secondary"
                          [small]="true"
                          type="button"
                          [attr.aria-label]="'Zmień hasło ' + p.name"
                          (click)="edit(p)"
                        >
                          <ui-icon name="edit" />Zmień
                        </button>
                        @if (confirming() === p.id) {
                          <button uiButton="danger" [small]="true" type="button" (click)="remove(p.id)">
                            Usuń hasło {{ p.name }}
                          </button>
                        } @else {
                          <button
                            uiButton="icon"
                            type="button"
                            [attr.aria-label]="'Usuń hasło ' + p.name"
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
          <ui-field label="Nazwa" hint="Na przykład XTB"
            ><input uiInput name="name" autocomplete="off" required [(ngModel)]="name"
          /></ui-field>
          <ui-field label="Nadawca" [hint]="senderHint"
            ><input uiInput name="sender" autocomplete="off" [(ngModel)]="sender"
          /></ui-field>
          <ui-field label="Hasło do PDF"
            ><input
              uiInput
              name="password"
              type="password"
              autocomplete="new-password"
              required
              [(ngModel)]="password"
          /></ui-field>
        </div>
        <ui-actions><button uiButton="secondary" [busy]="form.busy()">Dodaj hasło</button></ui-actions>
      </form>
    </ui-card>

    <ui-dialog [heading]="'Zmień hasło ' + (editing()?.name ?? '')" [(open)]="editOpen">
      <form [uiForm]="editForm" (submitted)="saveEdit()">
        <ui-field label="Nazwa"
          ><input uiInput name="name" autocomplete="off" required [(ngModel)]="editName"
        /></ui-field>
        <ui-field label="Nadawca" [hint]="senderHint"
          ><input uiInput name="sender" autocomplete="off" [(ngModel)]="editSender"
        /></ui-field>
        <ui-field label="Nowe hasło do PDF" hint="Zostaw puste, żeby zachować zapisane hasło."
          ><input
            uiInput
            name="password"
            type="password"
            autocomplete="new-password"
            [(ngModel)]="editPassword"
        /></ui-field>
        <ui-actions><button uiButton [busy]="editForm.busy()">Zapisz</button></ui-actions>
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
  private readonly api = inject(Api);
  protected readonly errorText = errorText;
  protected readonly senderHint = 'Adres albo domena, np. xtb.com. Puste: próbujemy przy każdym nadawcy.';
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
    this.form.success.set('Hasło zapisane w sejfie.');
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
