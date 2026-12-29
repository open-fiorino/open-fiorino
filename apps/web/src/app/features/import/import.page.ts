import { ChangeDetectionStrategy, Component, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { Api, errorText, getPage } from '../../core/api';
import { Auth } from '../../core/auth';
import { Failure } from '../../core/failure';
import { SortHead, Sort, Button, Card, DayPipe, Details, Notice, Pagination, Table } from '../../ui';
import { SourceImport } from './source-import';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';

interface Upload {
  id: number;
  filename: string;
  rowsNew: number;
  rowsDup: number;
  dateFrom: string | null;
  dateTo: string | null;
  createdAt: string;
  warnings: string[];
  canChange: boolean;
}

@Component({
  selector: 'app-import-page',
  imports: [
    Failure,
    Header,
    TranslocoPipe,
    Button,
    Card,
    DayPipe,
    Details,
    Notice,
    Pagination,
    SortHead,
    SourceImport,
    Table,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <app-header [heading]="'import.heading' | transloco" />
      @if (canImport()) {
        <app-source-import (imported)="uploads.reload()" />
      } @else if (uploads.hasValue() && !uploads.value().total) {
        <ui-card
          ><p class="meta">{{ 'import.noUploads' | transloco }}</p></ui-card
        >
      }

      @if (uploads.error() && !source()?.done()) {
        <app-failure [of]="uploads" />
      } @else if (uploads.hasValue() && uploads.value().total && !source()?.done()) {
        <ui-card [heading]="'import.uploads' | transloco">
          @if (error()) {
            <ui-notice kind="error">{{ error() }}</ui-notice>
          }
          <ui-table>
            <table>
              <thead>
                <tr>
                  <th scope="col" [uiSort]="sort" key="filename">{{ 'import.file' | transloco }}</th>
                  <th scope="col" [uiSort]="sort" key="createdAt" down>
                    {{ 'import.uploadedAt' | transloco }}
                  </th>
                  <th scope="col" [uiSort]="sort" key="from" down>{{ 'import.range' | transloco }}</th>
                  <th scope="col" class="right" [uiSort]="sort" key="new">{{ 'import.new' | transloco }}</th>
                  <th scope="col" class="right" [uiSort]="sort" key="dup">
                    {{ 'import.duplicates' | transloco }}
                  </th>
                  @if (canImport()) {
                    <th scope="col">
                      <span class="visually-hidden">{{ 'common.actions' | transloco }}</span>
                    </th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (u of uploads.value().items; track u.id) {
                  <tr>
                    <th scope="row" class="lead file">
                      <span [title]="u.filename">{{ u.filename }}</span>
                      @if (u.warnings.length) {
                        <ui-details
                          [plain]="true"
                          [label]="'import.fileNotes' | transloco: { count: u.warnings.length }"
                        >
                          @for (w of u.warnings; track $index) {
                            <p>{{ w }}</p>
                          }
                        </ui-details>
                      }
                    </th>
                    <td class="nowrap" [attr.data-label]="'import.uploadedAt' | transloco">
                      {{ u.createdAt | day }}
                    </td>
                    <td class="nowrap" [attr.data-label]="'import.range' | transloco">
                      {{ u.dateFrom | day }} – {{ u.dateTo | day }}
                    </td>
                    <td class="right" [attr.data-label]="'import.new' | transloco">{{ u.rowsNew }}</td>
                    <td class="right" [attr.data-label]="'import.duplicates' | transloco">{{ u.rowsDup }}</td>
                    @if (canImport()) {
                      <td class="right">
                        @if (!u.canChange) {
                          <span class="meta">{{ 'import.notYours' | transloco }}</span>
                        } @else if (confirming() === u.id) {
                          <button uiButton="danger" [small]="true" type="button" (click)="undo(u.id)">
                            {{ 'import.removeOperations' | transloco: { rowsNew: u.rowsNew } }}
                          </button>
                        } @else {
                          <button uiButton="link" [small]="true" type="button" (click)="confirming.set(u.id)">
                            {{ 'common.undo' | transloco }}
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
  styles: `
    .file ui-details {
      font-weight: 400;
    }
    /* The name takes the room the other columns leave; a longer one is cut, not broken into lines. */
    @media (min-width: 761px) {
      .file {
        width: 100%;
        max-width: 0;
      }
      .file span {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    }
  `,
})
export class ImportPage {
  protected readonly source = viewChild(SourceImport);
  protected readonly sort = new Sort('-createdAt');
  private readonly api = inject(Api);
  protected readonly canImport = inject(Auth).canImport;
  protected readonly error = signal('');
  protected readonly confirming = signal<number | null>(null);
  protected readonly page = linkedSignal<unknown, number>({
    source: () => this.sort.order(),
    computation: () => 1,
  });
  protected readonly uploads = getPage<Upload>(() => ({
    url: 'imports',
    query: { page: this.page(), pageSize: 20, sort: this.sort.order() },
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
