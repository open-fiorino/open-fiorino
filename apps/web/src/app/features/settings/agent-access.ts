import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText, get } from '../../core/api';
import { Button, Card, DayPipe, Details, Field, Icon, Notice, Table, UiInput } from '../../ui';

interface Token {
  id: number;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

@Component({
  selector: 'app-agent-access',
  imports: [Button, Card, DayPipe, Details, Field, FormsModule, Icon, Notice, Table, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card
      heading="Agent AI (MCP)"
      lead="Połącz Claude albo innego agenta, a dopisze transakcje historyczne, na przykład ze zrzutów ekranu z aplikacji XTB."
    >
      <form class="row" (ngSubmit)="create()">
        <ui-field label="Nazwa tokenu" hint="Na przykład „Claude na laptopie”"
          ><input uiInput name="name" required [(ngModel)]="name"
        /></ui-field>
        <button uiButton [disabled]="!name().trim()">Utwórz token</button>
      </form>
      @if (error()) {
        <ui-notice kind="error">{{ error() }}</ui-notice>
      }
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
                <th scope="col">Utworzony</th>
                <th scope="col">Ostatnio użyty</th>
                <th scope="col"><span class="visually-hidden">Akcje</span></th>
              </tr>
            </thead>
            <tbody>
              @for (t of tokens.value(); track t.id) {
                <tr>
                  <th scope="row" class="lead">{{ t.name }}</th>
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
        <p>2. Pokaż agentowi zrzuty ekranu i poproś, żeby dopisał transakcje do Bilansu.</p>
        <p>
          3. Agent najpierw pokaże, co odczytał, a zapisze dopiero po Twojej zgodzie. Transakcje, które już
          są, pominie. Każdą dodaną w ten sposób możesz usunąć w Operacjach.
        </p>
        <p>
          Token daje dostęp do odczytu portfela i dodawania transakcji. Nie pozwala usuwać operacji z plików
          ani zmieniać hasła.
        </p>
      </ui-details>
    </ui-card>
  `,
  styles: `
    form ui-field {
      flex: 1 1 240px;
      max-width: 360px;
    }
    form {
      align-items: flex-start;
    }
    pre {
      margin: 10px 0;
      padding: 12px;
      overflow-x: auto;
      border-radius: 8px;
      background: var(--card);
      font-size: 0.8125rem;
    }
  `,
})
export class AgentAccess {
  private readonly api = inject(Api);
  protected readonly url = `${location.origin}/api/mcp`;
  protected readonly name = signal('');
  protected readonly error = signal('');
  protected readonly fresh = signal<string | null>(null);
  protected readonly copied = signal(false);
  protected readonly command = computed(
    () =>
      `claude mcp add --transport http bilans ${this.url} --header "Authorization: Bearer ${this.fresh()}"`,
  );
  protected readonly tokens = get<Token[]>(() => ({ url: 'auth/tokens' }));

  protected async create() {
    this.error.set('');
    this.copied.set(false);
    try {
      const t = await this.api.post<{ token: string }>('auth/tokens', { name: this.name() });
      this.fresh.set(t.token);
      this.name.set('');
      this.tokens.reload();
    } catch (e) {
      this.error.set(errorText(e));
    }
  }

  protected async revoke(id: number) {
    try {
      await this.api.delete(`auth/tokens/${id}`);
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.fresh.set(null);
    this.tokens.reload();
  }

  protected async copy() {
    await navigator.clipboard.writeText(this.command());
    this.copied.set(true);
  }
}
