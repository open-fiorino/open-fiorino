import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Api, errorText, getPage } from '../../core/api';
import { Auth } from '../../core/auth';
import { Button, Card, DayPipe, Notice, PageHeader, Pagination, Table } from '../../ui';
import { BankImport } from './bank-import';
import { MailImport } from './mail-import';
import { BrokerImport } from './broker-import';

interface Upload {
  id: number;
  filename: string;
  rowsNew: number;
  rowsDup: number;
  dateFrom: string | null;
  dateTo: string | null;
  createdAt: string;
  canChange: boolean;
}

@Component({
  selector: 'app-import-page',
  imports: [
    BankImport,
    BrokerImport,
    Button,
    Card,
    DayPipe,
    MailImport,
    Notice,
    PageHeader,
    Pagination,
    Table,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header
        heading="Import"
        [lead]="
          canWrite()
            ? 'Ten sam plik można wgrać wiele razy, operacje się nie zdublują.'
            : 'Pliki wgrane do domu.'
        "
      />
      @if (canWrite()) {
        <app-broker-import (imported)="uploads.reload()" />

        <app-bank-import (imported)="uploads.reload()" />

        <app-mail-import (imported)="uploads.reload()" />
      } @else if (uploads.hasValue() && !uploads.value().total) {
        <ui-card><p class="meta">Brak wgranych plików.</p></ui-card>
      }

      @if (uploads.hasValue() && uploads.value().total) {
        <ui-card heading="Wgrane pliki">
          @if (error()) {
            <ui-notice kind="error">{{ error() }}</ui-notice>
          }
          <ui-table>
            <table>
              <thead>
                <tr>
                  <th scope="col">Plik</th>
                  <th scope="col">Wgrany</th>
                  <th scope="col">Zakres</th>
                  <th scope="col" class="right">Nowe</th>
                  <th scope="col" class="right">Już były</th>
                  @if (canWrite()) {
                    <th scope="col"><span class="visually-hidden">Akcje</span></th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (u of uploads.value().items; track u.id) {
                  <tr>
                    <th scope="row" class="lead">{{ u.filename }}</th>
                    <td data-label="Wgrany">{{ u.createdAt | day }}</td>
                    <td data-label="Zakres">{{ u.dateFrom | day }} – {{ u.dateTo | day }}</td>
                    <td class="right" data-label="Nowe">{{ u.rowsNew }}</td>
                    <td class="right" data-label="Już były">{{ u.rowsDup }}</td>
                    @if (canWrite()) {
                      <td class="right">
                        @if (!u.canChange) {
                          <span class="meta">tylko właściciel konta</span>
                        } @else if (confirming() === u.id) {
                          <button uiButton="danger" [small]="true" type="button" (click)="undo(u.id)">
                            Usuń {{ u.rowsNew }} operacji
                          </button>
                        } @else {
                          <button uiButton="link" [small]="true" type="button" (click)="confirming.set(u.id)">
                            Cofnij
                          </button>
                        }
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </ui-table>
          <ui-pagination [(page)]="page" [total]="uploads.value().total" [pageSize]="20" />
        </ui-card>
      }
    </div>
  `,
})
export class ImportPage {
  private readonly api = inject(Api);
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly error = signal('');
  protected readonly confirming = signal<number | null>(null);
  protected readonly page = signal(1);
  protected readonly uploads = getPage<Upload>(() => ({
    url: 'imports',
    query: { page: this.page(), pageSize: 20 },
  }));

  protected async undo(id: number) {
    this.confirming.set(null);
    this.error.set('');
    try {
      await this.api.delete(`imports/${id}`);
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.uploads.reload();
  }
}
