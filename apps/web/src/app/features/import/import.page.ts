import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { Api, errorText, get, getPage } from '../../core/api';
import { Auth } from '../../core/auth';
import { Features } from '../../core/features';
import { tr } from '../../core/i18n';
import { urlState } from '../../core/url-state';
import type { Portfolio } from '../investments/model';
import {
  SortHead,
  Sort,
  Button,
  Card,
  DayPipe,
  Notice,
  PageHeader,
  Pagination,
  Segmented,
  Table,
} from '../../ui';
import { BankImport } from './bank-import';
import { MailImport } from './mail-import';
import { ConfirmKinds } from './confirm-kinds';
import { BrokerImport } from './broker-import';
import { TranslocoPipe } from '@jsverse/transloco';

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
    TranslocoPipe,
    BankImport,
    BrokerImport,
    ConfirmKinds,
    Button,
    Card,
    DayPipe,
    MailImport,
    Notice,
    PageHeader,
    Pagination,
    Segmented,
    SortHead,
    Table,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header
        [heading]="'import.heading' | transloco"
        [lead]="canWrite() ? ('import.lead' | transloco) : ('import.uploadsLead' | transloco)"
      />
      @if (canWrite()) {
        <ui-segmented
          [label]="'import.whereFrom' | transloco"
          [options]="ways"
          [value]="way()"
          (valueChange)="state.set({ from: $event })"
        />
        @switch (way()) {
          @case ('broker') {
            @if (unsure().length) {
              <app-confirm-kinds [accounts]="unsure()" (saved)="portfolio.reload()" />
            }
            <app-broker-import (imported)="uploads.reload(); portfolio.reload()" />
          }
          @case ('bank') {
            <app-bank-import (imported)="uploads.reload()" />
          }
          @case ('mail') {
            <app-mail-import (imported)="uploads.reload()" />
          }
        }
      } @else if (uploads.hasValue() && !uploads.value().total) {
        <ui-card
          ><p class="meta">{{ 'import.noUploads' | transloco }}</p></ui-card
        >
      }

      @if (uploads.hasValue() && uploads.value().total) {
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
                  @if (canWrite()) {
                    <th scope="col">
                      <span class="visually-hidden">{{ 'common.actions' | transloco }}</span>
                    </th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (u of uploads.value().items; track u.id) {
                  <tr>
                    <th scope="row" class="lead">{{ u.filename }}</th>
                    <td [attr.data-label]="'import.uploadedAt' | transloco">{{ u.createdAt | day }}</td>
                    <td [attr.data-label]="'import.range' | transloco">
                      {{ u.dateFrom | day }} – {{ u.dateTo | day }}
                    </td>
                    <td class="right" [attr.data-label]="'import.new' | transloco">{{ u.rowsNew }}</td>
                    <td class="right" [attr.data-label]="'import.duplicates' | transloco">{{ u.rowsDup }}</td>
                    @if (canWrite()) {
                      <td class="right">
                        @if (!u.canChange) {
                          <span class="meta">{{ 'import.ownerOnly' | transloco }}</span>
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
})
export class ImportPage {
  protected readonly sort = new Sort('-createdAt');
  private readonly api = inject(Api);
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly ways = [
    { value: 'broker', label: tr('import.fromBroker') },
    { value: 'bank', label: tr('import.fromBank') },
    { value: 'mail', label: tr('import.fromMail') },
  ];
  private readonly features = inject(Features);
  protected readonly state = urlState({ from: '' });
  /** What the household uses comes first: files of a broker, or of a bank when it does not invest. */
  protected readonly way = computed(() => {
    const from = this.state().from;
    if (this.ways.some((w) => w.value === from)) return from;
    // Not known yet: nothing is offered, so a file never lands on a screen about to change.
    if (!this.features.layout()) return '';
    return this.features.on('investing') ? 'broker' : 'bank';
  });
  protected readonly portfolio = get<Portfolio>(() =>
    this.canWrite() && this.features.on('investing') ? { url: 'investments/portfolio' } : undefined,
  );
  protected readonly unsure = computed(() =>
    (this.portfolio.value()?.accounts ?? []).filter((a) => !a.kindConfirmed && a.canChange),
  );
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
