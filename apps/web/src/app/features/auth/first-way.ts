import { computed, inject, signal } from '@angular/core';
import { Auth, type Door } from '../../core/auth';
import { Passkeys } from '../../core/passkeys';
import { SignInWays } from '../../core/sign-in-ways';
import type { Submit } from '../../core/submit';
import { SecondWay } from './second-way';

/** What a person starts with: a passkey where one works here, or a password. Shared by every form of a new person. */
export class FirstWay {
  private readonly auth = inject(Auth);
  private readonly ways = inject(SignInWays);
  private readonly second = inject(SecondWay);
  private readonly passkeys = inject(Passkeys);
  readonly password = signal('');
  private readonly wantsPassword = signal(false);
  readonly withKey = computed(() => this.passkeys.usable() && !this.wantsPassword());
  /** The other way can be chosen instead. */
  readonly both = computed(() => this.passkeys.usable() && this.ways.on('password'));
  readonly withPassword = computed(() => !this.withKey() && this.ways.on('password'));
  /** Only passkeys are on, and they do not work here. */
  readonly none = computed(() => !this.withKey() && !this.withPassword());

  swap() {
    this.wantsPassword.update((yes) => !yes);
  }

  /** Lets the person in; `alone`: they have no other way yet, so a second one is worth a word. */
  async comeIn(form: Submit, door: Door, alone = true): Promise<boolean> {
    const key = this.withKey();
    const done = await form.run(() => this.auth.comeIn(door, key ? undefined : this.password()));
    if (done && key && alone) this.second.offer.set(true);
    return done;
  }
}
