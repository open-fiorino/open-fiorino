import { computed, inject, Injectable } from '@angular/core';
import { Api } from './api';
import { tr } from './i18n';
import { SignInWays } from './sign-in-ways';

/** What the server adds to the address when a trip to the provider did not end well. */
const PROBLEMS = {
  unknown: 'auth.providerUnknown',
  taken: 'auth.providerTaken',
  refused: 'auth.providerRefused',
  cancelled: 'auth.providerCancelled',
} as const;

/** Signing in through an OpenID Connect provider: the browser goes to its page and comes back to the app. */
@Injectable({ providedIn: 'root' })
export class Provider {
  private readonly api = inject(Api);
  private readonly ways = inject(SignInWays);

  /** What people know it by; empty when this server has none. */
  readonly name = computed(() =>
    this.ways.server.hasValue()
      ? (this.ways.server.value()!.methods.find((m) => m.name === 'oidc')?.label ?? '')
      : '',
  );

  /** Leaves the page, so nothing after it runs. `next`: where to land afterwards. */
  async go(why: 'sign-in' | 'connect' | 'confirm', next: string): Promise<void> {
    const { url } = await this.api.post<{ url: string }>(`auth/oidc/${why}`, { next });
    location.assign(url);
    // The button stays busy until the other page opens.
    await new Promise(() => undefined);
  }

  problem(code: string | undefined): string {
    return code && Object.hasOwn(PROBLEMS, code)
      ? tr(PROBLEMS[code as keyof typeof PROBLEMS], { name: this.name() })
      : '';
  }
}
