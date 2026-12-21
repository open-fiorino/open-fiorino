import { computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { get } from '../../core/api';
import { Auth, type Door, type Entrance } from '../../core/auth';
import { Passkeys } from '../../core/passkeys';
import { Provider } from '../../core/provider';
import { SignInWays } from '../../core/sign-in-ways';
import type { Submit } from '../../core/submit';
import { SecondWay } from './second-way';

/**
 * What a person starts with: a passkey where one works here, a password, or an account at the provider. Shared by every
 * form of a new person and by the page of a one-time link.
 */
export class FirstWay {
  private readonly auth = inject(Auth);
  private readonly ways = inject(SignInWays);
  private readonly second = inject(SecondWay);
  private readonly passkeys = inject(Passkeys);
  private readonly query = inject(ActivatedRoute).snapshot.queryParamMap;
  readonly provider = inject(Provider);
  readonly password = signal('');
  private readonly wantsPassword = signal(false);

  /** Back from the provider with a name and an e-mail to accept. */
  private readonly back = signal(this.query.get('step') === 'new');
  private readonly said = get<{ name: string; email: string; shown: string }>(() =>
    this.back() ? { url: 'auth/oidc/new' } : undefined,
  );
  readonly newcomer = computed(() => (this.back() && this.said.hasValue() ? this.said.value() : undefined));
  /** The trip took too long, or it was made in another browser. */
  readonly late = computed(() => this.back() && !!this.said.error());
  readonly waiting = computed(() => this.back() && this.said.isLoading());
  readonly problem = computed(() => this.provider.problem(this.query.get('problem') ?? ''));
  readonly cancelled = this.query.get('problem') === 'cancelled';

  readonly withKey = computed(
    () => !this.newcomer() && this.passkeys.usable() && !(this.wantsPassword() && this.ways.on('password')),
  );
  readonly withPassword = computed(() => !this.newcomer() && !this.withKey() && this.ways.on('password'));
  /** A passkey and a password can be swapped. */
  readonly both = computed(() => !this.newcomer() && this.passkeys.usable() && this.ways.on('password'));
  /** The provider may be used instead of what the form asks for. */
  readonly viaProvider = computed(() => !this.newcomer() && !!this.provider.name());
  /** There is something to type here; otherwise only the button of the provider. */
  readonly typed = computed(() => !!this.newcomer() || this.withKey() || this.withPassword());
  /** Only passkeys are on, and they do not work here. */
  readonly none = computed(() => !this.typed() && !this.viaProvider());

  swap() {
    this.wantsPassword.update((yes) => !yes);
  }

  /** Lets the person in; `alone`: they have no other way yet, so a second one is worth a word. */
  async comeIn(form: Submit, door: Door, alone = true): Promise<boolean> {
    if (this.newcomer() && door.kind !== 'access') {
      const who = { name: door.name, email: door.kind === 'register' ? door.email : undefined };
      return form.run(() => this.auth.acceptNewcomer(who));
    }
    const key = this.withKey();
    const done = await form.run(() => this.auth.comeIn(door, key ? undefined : this.password()));
    if (done && key && alone) this.second.offer.set(true);
    return done;
  }

  /** Goes to the provider; the door waits on the server. */
  leave(form: Submit, door: Entrance): Promise<boolean> {
    return form.run(() => this.provider.comeIn(door));
  }
}
