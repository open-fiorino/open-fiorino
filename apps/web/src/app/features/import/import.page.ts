import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, errorText, getPage } from '../../core/api';
import {
  Button,
  Card,
  DayPipe,
  Details,
  Field,
  FileDrop,
  Icon,
  Notice,
  PageHeader,
  Pagination,
  plural,
  Table,
  UiInput,
} from '../../ui';
import { WRAPPERS } from '../investments/model';
import { BankImport } from './bank-import';

interface Result {
  accountName: string;
  rowsNew: number;
  rowsDup: number;
  dateFrom: string;
  dateTo: string;
  warnings: string[];
}
interface Outcome {
  file: string;
  result?: Result;
  error?: string;
}
interface Upload {
  id: number;
  filename: string;
  rowsNew: number;
  rowsDup: number;
  dateFrom: string | null;
  dateTo: string | null;
  createdAt: string;
}

@Component({
  selector: 'app-import-page',
  imports: [
    BankImport,
    Button,
    Card,
    DayPipe,
    Details,
    Field,
    FileDrop,
    FormsModule,
    Icon,
    Notice,
    PageHeader,
    Pagination,
    RouterLink,
    Table,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header
        heading="Import"
        lead="Ten sam plik można wgrać wiele razy, operacje się nie zdublują."
      />
      <ui-card heading="Historia konta z XTB">
        <ui-file-drop
          heading="Upuść tu plik albo wybierz go z dysku"
          hint="Eksport z xStation: .xlsx, .csv albo zestawienie .mhtml. Możesz wybrać kilka plików naraz."
          accept=".xlsx,.csv,.mhtml,.mht,.html,.htm"
          [multiple]="true"
          [busy]="busy()"
          (files)="send($event)"
        />
        <ui-field
          class="narrow"
          label="Rodzaj rachunku"
          hint="Wybierz ręcznie, jeśli plik nie mówi, że to IKE lub IKZE"
        >
          <select uiInput [(ngModel)]="wrapper">
            <option value="">Rozpoznaj z pliku</option>
            @for (w of wrappers; track w.value) {
              <option [value]="w.value">{{ w.label }}</option>
            }
          </select>
        </ui-field>
        @for (o of outcomes(); track $index) {
          @if (o.result; as r) {
            <ui-notice kind="success">
              <strong>{{ o.file }}</strong><br />
              {{ summary(r) }} Zakres: {{ r.dateFrom | day }} – {{ r.dateTo | day }}, rachunek
              {{ r.accountName }}.
            </ui-notice>
            @for (w of r.warnings; track w) {
              <ui-notice kind="warning">{{ w }}</ui-notice>
            }
          } @else {
            <ui-notice kind="error"
              ><strong>{{ o.file }}</strong
              ><br />{{ o.error }}</ui-notice
            >
          }
        }
        @if (done()) {
          <div>
            <a uiButton routerLink="/inwestycje"><ui-icon name="chart" />Zobacz wykres</a>
          </div>
        }
        <ui-details label="Skąd wziąć plik">
          <p>
            W xStation na komputerze otwórz <strong>Historia</strong>, wybierz zakres od początku konta i
            kliknij <strong>Eksport</strong> do Excela. Potrzebny jest arkusz operacji gotówkowych („Cash
            Operations”). Dla IKE i IKZE wyeksportuj osobne pliki.
          </p>
          <p>
            Nie masz starych plików? Transakcje można dopisać ręcznie w Inwestycjach albo przez agenta
            połączonego w Ustawieniach.
          </p>
        </ui-details>
      </ui-card>

      <app-bank-import (imported)="uploads.reload()" />

      @if (uploads.hasValue() && uploads.value().total) {
        <ui-card heading="Wgrane pliki">
          <ui-table>
            <table>
              <thead>
                <tr>
                  <th scope="col">Plik</th>
                  <th scope="col">Wgrany</th>
                  <th scope="col">Zakres</th>
                  <th scope="col" class="right">Nowe</th>
                  <th scope="col" class="right">Już były</th>
                  <th scope="col"><span class="visually-hidden">Akcje</span></th>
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
                    <td class="right">
                      @if (confirming() === u.id) {
                        <button uiButton="danger" [small]="true" type="button" (click)="undo(u.id)">
                          Usuń {{ u.rowsNew }} operacji
                        </button>
                      } @else {
                        <button uiButton="link" [small]="true" type="button" (click)="confirming.set(u.id)">
                          Cofnij
                        </button>
                      }
                    </td>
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
  styles: `
    .narrow {
      max-width: 380px;
    }
  `,
})
export class ImportPage {
  private readonly api = inject(Api);
  protected readonly wrappers = WRAPPERS;
  protected readonly wrapper = signal('');
  protected readonly busy = signal(false);
  protected readonly outcomes = signal<Outcome[]>([]);
  protected readonly done = signal(false);
  protected readonly confirming = signal<number | null>(null);
  protected readonly page = signal(1);
  protected readonly uploads = getPage<Upload>(() => ({
    url: 'imports',
    query: { page: this.page(), pageSize: 20 },
  }));

  protected async send(files: File[]) {
    this.busy.set(true);
    this.outcomes.set([]);
    for (const file of files) {
      let outcome: Outcome;
      try {
        const fields: Record<string, string> = this.wrapper() ? { wrapper: this.wrapper() } : {};
        outcome = { file: file.name, result: await this.api.upload<Result>('imports/xtb', file, fields) };
        this.done.set(true);
      } catch (e) {
        outcome = { file: file.name, error: errorText(e) };
      }
      this.outcomes.update((o) => [...o, outcome]);
    }
    this.busy.set(false);
    this.uploads.reload();
  }

  protected summary(r: Result): string {
    const added = `Dodane: ${plural(r.rowsNew, 'operacja', 'operacje', 'operacji')}.`;
    return r.rowsDup ? `${added} Pominięte, bo już były: ${r.rowsDup}.` : added;
  }

  protected async undo(id: number) {
    this.confirming.set(null);
    try {
      await this.api.delete(`imports/${id}`);
    } catch (e) {
      this.outcomes.set([{ file: 'Cofanie wgrania', error: errorText(e) }]);
    }
    this.uploads.reload();
  }
}
