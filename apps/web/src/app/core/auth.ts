import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { Api } from './api';
import { Features } from './features';
import { Passkeys } from './passkeys';
import { remembered } from './remembered';
import { Reminders } from './reminders';

/** `owner` is the administrator of the home. */
export type Role = 'owner' | 'importer' | 'viewer' | 'child';

/** Roles that upload files, download data and decide on the privacy of what is theirs, as on the server. */
export const IMPORTERS: readonly Role[] = ['owner', 'importer'];

export interface User {
  id: number;
  email: string;
  name: string;
  household: string;
  twoFactor: boolean;
  role: Role;
  /** "Whose money" picked on this device: a person's id, `shared`, or null for the whole household. */
  whose?: number | 'shared' | null;
}

@Injectable({ providedIn: 'root' })
export class Auth {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly passkeys = inject(Passkeys);
  private readonly features = inject(Features);
  private readonly reminders = inject(Reminders);
  readonly user = signal<User | null>(null);
  /** Whether the person may add and change household data; screens hide every write action otherwise. */
  readonly canWrite = computed(() => this.user()?.role === 'owner');
  /** Whether the person may upload files and download data. */
  readonly canImport = computed(() => IMPORTERS.includes(this.user()?.role ?? 'viewer'));
  /** Children see neither the visibility table nor other adults' settings. */
  readonly adult = computed(() => (this.user()?.role ?? 'child') !== 'child');
  private checked?: Promise<User | null>;
  private signup?: Promise<boolean>;

  /** The signed-in user; asks the server once per page load. */
  check(): Promise<User | null> {
    this.checked ??= this.api.get<User>('auth/me').then(
      (u) => (this.is(u), u),
      () => null,
    );
    return this.checked;
  }

  /** Whether this server takes new accounts; asked again after anyone signs up. */
  signupOpen(): Promise<boolean> {
    this.signup ??= this.api.get<{ open: boolean }>('auth/signup').then(
      (s) => s.open,
      () => false,
    );
    return this.signup;
  }

  /** False when the password was right and the server waits for the code from the app. */
  async enter(
    kind: 'login' | 'register',
    data: { email: string; password: string; name?: string; code?: string; invite?: string },
  ): Promise<boolean> {
    const user = await this.api.post<User | { twoFactor: true }>(`auth/${kind}`, data);
    if (!('id' in user)) return false;
    this.signup = undefined;
    this.checked = Promise.resolve(user);
    this.is(user);
    return true;
  }

  /** The person proved to have a passkey; no e-mail and no code are asked for. */
  async withPasskey() {
    const user = await this.passkeys.use<User>('auth/passkeys/sign-in');
    this.checked = Promise.resolve(user);
    this.is(user);
  }

  /** A new password with a one-time link; the person is signed in with it. */
  async setPassword(data: { token: string; password: string; code?: string }) {
    const user = await this.api.post<User>('auth/access', data);
    this.checked = Promise.resolve(user);
    this.is(user);
  }

  /** Signs up through an invitation link, straight into the inviting household. */
  async join(data: { token: string; name: string; password: string }) {
    const user = await this.api.post<User>('auth/join', data);
    this.checked = Promise.resolve(user);
    this.is(user);
  }

  async logout() {
    await this.api.post('auth/logout');
    this.forget();
  }

  private is(user: User) {
    this.user.set(user);
    this.features.user.set(user.id);
  }

  forget() {
    remembered.forget();
    this.checked = Promise.resolve(null);
    this.user.set(null);
    this.features.forget();
    this.reminders.forget();
    void this.router.navigate(['/sign-in']);
  }
}

export const signedIn: CanActivateFn = async (_, state) => {
  const router = inject(Router);
  const auth = inject(Auth);
  if (await auth.check()) return true;
  // The redirect from `/` to the dashboard runs before guards, so ask where the navigation started.
  const home = [state.url, router.currentNavigation()?.initialUrl.toString()].includes('/');
  if (home && (await auth.signupOpen())) return router.createUrlTree(['/welcome']);
  return router.createUrlTree(['/sign-in'], { queryParams: home ? {} : { next: state.url } });
};

/** The welcome page is for visitors who can still create an account. */
export const visitor: CanActivateFn = async () => {
  const router = inject(Router);
  const auth = inject(Auth);
  if (await auth.check()) return router.createUrlTree(['/']);
  return (await auth.signupOpen()) || router.createUrlTree(['/sign-in']);
};

/** A session that ended elsewhere sends the user back to the login view. */
export const sessionInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(Auth);
  return next(req).pipe(
    catchError((e: unknown) => {
      if (
        e instanceof HttpErrorResponse &&
        e.status === 401 &&
        !req.url.startsWith('/api/auth/') &&
        auth.user()
      ) {
        auth.forget();
      }
      return throwError(() => e);
    }),
  );
};
