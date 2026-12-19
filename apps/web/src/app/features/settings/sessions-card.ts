import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Api, get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Form, moment, Pill, Skeleton, Table } from '../../ui';

interface Session {
  id: number;
  device: string;
  createdAt: string;
  current: boolean;
}

/** Signed-in devices; one or all of them can be signed out. */
@Component({
  selector: 'app-sessions-card',
  imports: [Actions, Button, Card, Form, Pill, Skeleton, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card heading="Urządzenia" lead="Urządzenia z otwartą sesją. Nieznane wyloguj i zmień hasło.">
      @if (sessions.isLoading() && !sessions.hasValue()) {
        <ui-skeleton />
      } @else {
        <ui-table>
          <table>
            <thead>
              <tr>
                <th scope="col">Urządzenie</th>
                <th scope="col">Zalogowano</th>
                <th scope="col"><span class="visually-hidden">Akcje</span></th>
              </tr>
            </thead>
            <tbody>
              @for (s of sessions.value(); track s.id) {
                <tr>
                  <th scope="row" class="lead">
                    {{ s.device }}
                    @if (s.current) {
                      <ui-pill kind="ok">To urządzenie</ui-pill>
                    }
                  </th>
                  <td data-label="Zalogowano">{{ when(s.createdAt) }}</td>
                  <td class="right">
                    <button
                      uiButton="secondary"
                      [small]="true"
                      type="button"
                      [attr.aria-label]="'Wyloguj ' + s.device + ', ' + when(s.createdAt)"
                      (click)="close(s)"
                    >
                      Wyloguj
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
          <button uiButton="danger" [busy]="form.busy()">Wyloguj wszędzie</button>
        </ui-actions>
      </form>
    </ui-card>
  `,
})
export class SessionsCard {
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
