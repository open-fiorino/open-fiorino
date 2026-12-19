import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Api, get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Submit } from '../../core/submit';
import { SortHead, Sort, Actions, Button, Card, Form, moment, Pill, Skeleton, Table } from '../../ui';
import { TranslocoPipe } from '@jsverse/transloco';

interface Session {
  id: number;
  device: string;
  createdAt: string;
  current: boolean;
}

/** Signed-in devices; one or all of them can be signed out. */
@Component({
  selector: 'app-sessions-card',
  imports: [TranslocoPipe, Actions, Button, Card, Form, Pill, Skeleton, SortHead, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'settings.devices' | transloco" [lead]="'settings.devicesLead' | transloco">
      @if (sessions.isLoading() && !sessions.hasValue()) {
        <ui-skeleton />
      } @else {
        <ui-table>
          <table>
            <thead>
              <tr>
                <th scope="col" [uiSort]="sort" key="device">{{ 'settings.device' | transloco }}</th>
                <th scope="col" [uiSort]="sort" key="createdAt" down>
                  {{ 'settings.signedInAt' | transloco }}
                </th>
                <th scope="col">
                  <span class="visually-hidden">{{ 'common.actions' | transloco }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              @for (s of sort.rows(sessions.value() ?? []); track s.id) {
                <tr>
                  <th scope="row" class="lead">
                    {{ s.device }}
                    @if (s.current) {
                      <ui-pill kind="ok">{{ 'settings.thisDevice' | transloco }}</ui-pill>
                    }
                  </th>
                  <td [attr.data-label]="'settings.signedInAt' | transloco">{{ when(s.createdAt) }}</td>
                  <td class="right">
                    <button
                      uiButton="secondary"
                      [small]="true"
                      type="button"
                      [attr.aria-label]="
                        'settings.signOutDevice'
                          | transloco: { device: s.device, createdAt: when(s.createdAt) }
                      "
                      (click)="close(s)"
                    >
                      {{ 'settings.signOut' | transloco }}
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </ui-table>
      }
      <form [uiForm]="form" (submitted)="closeAll()">
        <ui-actions>
          <button uiButton="danger" [busy]="form.busy()">
            {{ 'settings.signOutEverywhere' | transloco }}
          </button>
        </ui-actions>
      </form>
    </ui-card>
  `,
})
export class SessionsCard {
  protected readonly sort = new Sort();
  private readonly api = inject(Api);
  private readonly auth = inject(Auth);
  protected readonly form = new Submit();
  protected readonly sessions = get<Session[]>(() => ({ url: 'auth/sessions' }));
  protected readonly when = moment;

  protected async close(s: Session) {
    if (!(await this.form.run(() => this.api.delete(`auth/sessions/${s.id}`)))) return;
    if (s.current) this.auth.forget();
    else this.sessions.reload();
  }

  protected async closeAll() {
    if (!(await this.form.run(() => this.api.post('auth/sessions/logout-all')))) return;
    this.auth.forget();
  }
}
