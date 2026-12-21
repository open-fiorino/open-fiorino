import { Injectable } from '@angular/core';
import { get } from './api';

export interface Signup {
  /** New accounts are taken. */
  open: boolean;
  /** Nobody has an account yet. */
  first: boolean;
  methods: { name: string; address?: string; label?: string }[];
}

/** What the server offers before signing in. Screens draw only the ways that are on. */
@Injectable({ providedIn: 'root' })
export class SignInWays {
  readonly server = get<Signup>(() => ({ url: 'auth/signup' }));

  /** Until the server answers a way counts as on, so forms do not grow while the page opens. */
  on(name: string): boolean {
    return !this.server.hasValue() || this.server.value()!.methods.some((m) => m.name === name);
  }
}
