import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Confirm } from '../../core/confirm';
import { Failure } from '../../core/failure';
import { Submit } from '../../core/submit';
import {
  Sort,
  Actions,
  Button,
  DayPipe,
  Field,
  Form,
  Icon,
  Notice,
  type Option,
  Segmented,
  SortHead,
  Table,
  UiInput,
} from '../../ui';
import { AgentTokens, type TokenScope } from './agent-tokens';
import { Features } from '../../core/features';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

const SCOPES: Option<TokenScope>[] = [
  { value: 'read', label: tr('settings.readOnly') },
  { value: 'write', label: tr('settings.readWrite') },
];

/** How to connect an own agent over MCP, and the person's own keys for it. */
@Component({
  selector: 'app-agent-access',
  imports: [
    SortHead,
    TranslocoPipe,
    Actions,
    Button,
    DayPipe,
    Failure,
    Field,
    Form,
    FormsModule,
    Icon,
    Notice,
    Segmented,
    Table,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <p>{{ 'settings.agentLead' | transloco }}</p>
      <p>
        {{ 'settings.otherProgram' | transloco }} <code>{{ url }}</code>
        {{ 'settings.andHeader' | transloco }} <code>Authorization: Bearer</code>
        {{ 'settings.withToken' | transloco }}
      </p>
      <p class="meta">
        {{ (budgeting() ? 'settings.agentScopes' : 'settings.agentScopesPlain') | transloco }}
      </p>
      @if (!adding()) {
        <ui-actions
          ><button uiButton="secondary" type="button" (click)="start()">
            <ui-icon name="plus" />{{ 'settings.newToken' | transloco }}
          </button></ui-actions
        >
      } @else {
        <form [uiForm]="form" (submitted)="create()">
          <div class="form-grid">
            <ui-field
              [label]="'settings.tokenName' | transloco"
              [example]="'settings.tokenNameExample' | transloco"
              ><input uiInput name="name" required [(ngModel)]="name"
            /></ui-field>
            <ui-segmented [label]="'settings.tokenScope' | transloco" [options]="scopes" [(value)]="scope" />
          </div>
          <ui-actions
            ><button uiButton="secondary" [busy]="form.busy()">
              {{ 'settings.createToken' | transloco }}
            </button></ui-actions
          >
        </form>
      }
      @if (fresh(); as t) {
        <ui-notice kind="success">
          <p>
            <strong>{{ 'settings.tokenReady' | transloco }}</strong>
            {{ 'settings.agentStep2' | transloco }}
          </p>
          <pre tabindex="0">{{ command() }}</pre>
          <button uiButton="secondary" [small]="true" type="button" (click)="copy()">
            <ui-icon name="copy" />{{
              copied() ? ('settings.copied' | transloco) : ('settings.copyCommand' | transloco)
            }}
          </button>
        </ui-notice>
      }
      @if (tokens.error()) {
        <app-failure small [of]="tokens" />
      } @else if (tokens.value()?.length) {
        <h3>{{ 'settings.agentTokens' | transloco }}</h3>
        <ui-table>
          <table>
            <thead>
              <tr>
                <th scope="col" [uiSort]="sort" key="name">{{ 'settings.token' | transloco }}</th>
                <th scope="col" [uiSort]="sort" key="scope">{{ 'settings.scope' | transloco }}</th>
                <th scope="col" [uiSort]="sort" key="createdAt" down>
                  {{ 'settings.createdAt' | transloco }}
                </th>
                <th scope="col" [uiSort]="sort" key="lastUsedAt" down>
                  {{ 'settings.lastUsed' | transloco }}
                </th>
                <th scope="col">
                  <span class="visually-hidden">{{ 'common.actions' | transloco }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              @for (t of sort.rows(tokens.value() ?? []); track t.id) {
                <tr>
                  <th scope="row" class="lead">{{ t.name }}</th>
                  <td [attr.data-label]="'settings.scope' | transloco">
                    {{
                      t.scope === 'read'
                        ? ('settings.readOnlyInline' | transloco)
                        : ('settings.readWriteInline' | transloco)
                    }}
                  </td>
                  <td [attr.data-label]="'settings.createdAt' | transloco">{{ t.createdAt | day }}</td>
                  <td [attr.data-label]="'settings.lastUsed' | transloco">
                    {{ t.lastUsedAt ? (t.lastUsedAt | day) : ('settings.notYet' | transloco) }}
                  </td>
                  <td class="right">
                    <button uiButton="danger" [small]="true" type="button" (click)="revoke(t.id)">
                      {{ 'settings.revoke' | transloco }}
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </ui-table>
      }
    </div>
  `,
  styles: `
    p,
    h3 {
      margin: 0;
      overflow-wrap: anywhere;
    }
    pre {
      margin: 10px 0;
      padding: 12px;
      overflow-x: auto;
      border-radius: var(--radius-s);
      background: var(--card);
      font-size: var(--type-s);
    }
  `,
})
export class AgentAccess {
  protected readonly sort = new Sort('-createdAt');
  private readonly api = inject(Api);
  protected readonly budgeting = inject(Features).budgeting;
  protected readonly form = new Submit();
  protected readonly url = `${location.origin}/api/mcp`;
  protected readonly name = signal('');
  protected readonly scopes = SCOPES;
  protected readonly scope = signal<TokenScope>('read');
  protected readonly fresh = signal<string | null>(null);
  protected readonly copied = signal(false);
  protected readonly command = computed(
    () =>
      `claude mcp add --transport http openfiorino ${this.url} --header "Authorization: Bearer ${this.fresh()}"`,
  );
  protected readonly tokens = inject(AgentTokens).list;

  protected readonly adding = signal(false);
  private readonly confirm = inject(Confirm);

  /** The proof comes before the form, so nothing typed is lost. */
  protected async start() {
    if (!(await this.confirm.ask())) return;
    this.fresh.set(null);
    this.adding.set(true);
  }

  protected async create() {
    this.copied.set(false);
    const ok = await this.form.run(async () => {
      this.fresh.set(
        (
          await this.api.post<{ token: string }>('auth/tokens', {
            name: this.name(),
            scope: this.scope(),
          })
        ).token,
      );
    });
    if (!ok) return;
    this.name.set('');
    this.adding.set(false);
    this.tokens.reload();
  }

  protected async revoke(id: number) {
    await this.form.run(() => this.api.delete(`auth/tokens/${id}`));
    this.fresh.set(null);
    this.tokens.reload();
  }

  protected async copy() {
    await navigator.clipboard.writeText(this.command());
    this.copied.set(true);
  }
}
