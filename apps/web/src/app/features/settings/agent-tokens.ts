import { computed, inject, Injectable } from '@angular/core';
import { get } from '../../core/api';
import { Auth } from '../../core/auth';
import { plural } from '../../ui';

export type TokenScope = 'read' | 'write';

export interface Token {
  id: number;
  name: string;
  scope: TokenScope;
  createdAt: string;
  lastUsedAt: string | null;
}

/** The person's MCP tokens: their list, and the cards that offer to end them together with sessions. */
@Injectable({ providedIn: 'root' })
export class AgentTokens {
  private readonly auth = inject(Auth);
  readonly list = get<Token[]>(() => (this.auth.user() ? { url: 'auth/tokens' } : undefined));
  readonly count = computed(() => this.list.value()?.length ?? 0);

  reload() {
    this.list.reload();
  }
}

export const agentCount = (n: number) => plural(n, 'settings.agentCount');
