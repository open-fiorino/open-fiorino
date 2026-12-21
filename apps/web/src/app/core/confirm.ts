import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { Api } from './api';

export type ConfirmMethod = 'password' | 'passkey' | 'oidc';

/**
 * "Confirm it is you" before a sensitive action. Ask before the form opens, so nothing typed is lost when the proof
 * takes the person to another page. A proof lasts a few minutes, and the server decides whether it still does.
 */
@Injectable({ providedIn: 'root' })
export class Confirm {
  private readonly api = inject(Api);
  /** What the window offers while it is open. */
  readonly methods = signal<ConfirmMethod[] | null>(null);
  private asking?: { promise: Promise<boolean>; answer: (yes: boolean) => void };

  /** True at once after a fresh proof; else when the person gives one, and false when they close the window. */
  async ask(): Promise<boolean> {
    const { fresh, methods } = await this.api.get<{ fresh: boolean; methods: ConfirmMethod[] }>(
      'auth/confirm',
    );
    return fresh || this.open(methods);
  }

  /** The server has just refused without a proof. */
  async again(): Promise<boolean> {
    return this.open((await this.api.get<{ methods: ConfirmMethod[] }>('auth/confirm')).methods);
  }

  answer(yes: boolean) {
    const asking = this.asking;
    this.asking = undefined;
    this.methods.set(null);
    asking?.answer(yes);
  }

  /** Two actions at once wait for one window. */
  private open(methods: ConfirmMethod[]): Promise<boolean> {
    if (!this.asking) {
      let answer: (yes: boolean) => void = () => undefined;
      const promise = new Promise<boolean>((done) => (answer = done));
      this.asking = { promise, answer };
      this.methods.set(methods);
    }
    return this.asking.promise;
  }
}

/** A proof that ran out while a form was open: the window comes up, and then the same request goes on. */
export const confirmInterceptor: HttpInterceptorFn = (req, next) => {
  const confirm = inject(Confirm);
  return next(req).pipe(
    catchError((e: unknown) => {
      const refused = e instanceof HttpErrorResponse && e.status === 403 && e.error?.code === 'auth.confirm';
      if (!refused) return throwError(() => e);
      return from(confirm.again()).pipe(switchMap((yes) => (yes ? next(req) : throwError(() => e))));
    }),
  );
};
