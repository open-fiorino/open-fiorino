import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { Api } from './api';

export interface User {
  id: number;
  email: string;
  name: string;
  household: string;
}

@Injectable({ providedIn: 'root' })
export class Auth {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  readonly user = signal<User | null>(null);
  private checked?: Promise<User | null>;

  /** The signed-in user; asks the server once per page load. */
  check(): Promise<User | null> {
    this.checked ??= this.api.get<User>('auth/me').then(
      (u) => (this.user.set(u), u),
      () => null,
    );
    return this.checked;
  }

  async enter(kind: 'login' | 'register', data: { email: string; password: string; name?: string }) {
    const user = await this.api.post<User>(`auth/${kind}`, data);
    this.checked = Promise.resolve(user);
    this.user.set(user);
  }

  async logout() {
    await this.api.post('auth/logout');
    this.forget();
  }

  forget() {
    this.checked = Promise.resolve(null);
    this.user.set(null);
    void this.router.navigate(['/logowanie']);
  }
}

export const signedIn: CanActivateFn = async (_, state) => {
  const router = inject(Router);
  if (await inject(Auth).check()) return true;
  return router.createUrlTree(['/logowanie'], { queryParams: state.url === '/' ? {} : { dalej: state.url } });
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
