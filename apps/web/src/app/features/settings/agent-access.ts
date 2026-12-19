import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, get } from '../../core/api';
import { Submit } from '../../core/submit';
import {
  Actions,
  Button,
  Card,
  DayPipe,
  Details,
  Field,
  Form,
  Icon,
  Notice,
  type Option,
  Segmented,
  Table,
  UiInput,
} from '../../ui';

type Scope = 'read' | 'write';

const SCOPES: Option<Scope>[] = [
  { value: 'read', label: 'Tylko odczyt' },
  { value: 'write', label: 'Odczyt i zapis' },
];

interface Token {
  id: number;
  name: string;
  scope: Scope;
  createdAt: string;
  lastUsedAt: string | null;
}

@Component({
  selector: 'app-agent-access',
  imports: [
    Actions,
    Button,
    Card,
    DayPipe,
    Details,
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
    <ui-card
      id="agent"
      heading="Agent AI (MCP)"
      lead="Połącz Claude albo innego agenta. Odpowie na pytania o Twoje finanse, a z zapisem dopisze transakcje, kategorie, nadpłaty i przesunięcia między kopertami."
    >
      <form class="inline" [uiForm]="form" (submitted)="create()">
        <ui-field label="Nazwa tokenu" hint="Na przykład „Claude na laptopie”"
          ><input uiInput name="name" required [(ngModel)]="name"
        /></ui-field>
        <ui-segmented label="Zakres tokenu" [options]="scopes" [(value)]="scope" />
        <ui-actions><button uiButton [busy]="form.busy()">Utwórz token</button></ui-actions>
      </form>
      @if (fresh(); as t) {
        <ui-notice kind="success">
          <p><strong>Token jest gotowy. Skopiuj polecenie teraz, bo drugi raz go nie pokażemy.</strong></p>
          <pre tabindex="0">{{ command() }}</pre>
          <button uiButton="secondary" [small]="true" type="button" (click)="copy()">
            <ui-icon name="copy" />{{ copied() ? 'Skopiowane' : 'Kopiuj polecenie' }}
          </button>
        </ui-notice>
      }
      @if (tokens.value()?.length) {
        <ui-table>
          <table>
            <thead>
              <tr>
                <th scope="col">Token</th>
                <th scope="col">Zakres</th>
                <th scope="col">Utworzony</th>
                <th scope="col">Ostatnio użyty</th>
                <th scope="col"><span class="visually-hidden">Akcje</span></th>
              </tr>
            </thead>
            <tbody>
              @for (t of tokens.value(); track t.id) {
                <tr>
                  <th scope="row" class="lead">{{ t.name }}</th>
                  <td data-label="Zakres">{{ t.scope === 'read' ? 'tylko odczyt' : 'odczyt i zapis' }}</td>
                  <td data-label="Utworzony">{{ t.createdAt | day }}</td>
                  <td data-label="Ostatnio użyty">
                    {{ t.lastUsedAt ? (t.lastUsedAt | day) : 'jeszcze nie' }}
                  </td>
                  <td class="right">
                    <button uiButton="danger" [small]="true" type="button" (click)="revoke(t.id)">
                      Unieważnij
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </ui-table>
      }
      <ui-details label="Jak z tego korzystać">
        <p>
          1. Utwórz token i wklej polecenie w terminalu z Claude Code. W innym programie podaj adres
          <code>{{ url }}</code> i nagłówek <code>Authorization: Bearer</code> z tokenem.
        </p>
        <p>2. Zapytaj o wydatki albo kredyt, pokaż zrzuty ekranu i poproś, żeby dopisał transakcje.</p>
        <p>
          3. Agent najpierw sprawdzi zmianę i pokaże jej skutek, a zapisze dopiero po Twojej zgodzie.
          Transakcje, które już są, pominie.
        </p>
        <p>
          Każdy token czyta dane, które widzisz (transakcje, koperty, kredyty, raporty, portfel). Token
          „Odczyt i zapis” może też dopisywać transakcje maklerskie i gotówkowe, zmieniać kategorie, przesuwać
          plan między kopertami oraz zapisywać nadpłaty i zmiany oprocentowania. Żaden nie usuwa operacji z
          plików ani nie zmienia hasła.
        </p>
      </ui-details>
    </ui-card>
  `,
  styles: `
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
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  protected readonly url = `${location.origin}/api/mcp`;
  protected readonly name = signal('');
  protected readonly scopes = SCOPES;
  protected readonly scope = signal<Scope>('read');
  protected readonly fresh = signal<string | null>(null);
  protected readonly copied = signal(false);
  protected readonly command = computed(
    () =>
      `claude mcp add --transport http bilans ${this.url} --header "Authorization: Bearer ${this.fresh()}"`,
  );
  protected readonly tokens = get<Token[]>(() => ({ url: 'auth/tokens' }));

  protected async create() {
    this.copied.set(false);
    const ok = await this.form.run(async () => {
      this.fresh.set(
        (await this.api.post<{ token: string }>('auth/tokens', { name: this.name(), scope: this.scope() }))
          .token,
      );
    });
    if (!ok) return;
    this.name.set('');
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
