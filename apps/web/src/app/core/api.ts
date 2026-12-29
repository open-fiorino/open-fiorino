import {
  HttpClient,
  HttpErrorResponse,
  HttpParams,
  httpResource,
  type HttpResourceRef,
} from '@angular/common/http';
import { computed, inject, Injectable, linkedSignal, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { shownAnswer, shownText } from './amounts';
import { tr } from './i18n';
import { requestKeys } from './request-keys';

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export type Query = Record<string, string | number | boolean | null | undefined>;

const clean = (q: Query) =>
  Object.fromEntries(
    Object.entries(q).filter(([, v]) => v !== null && v !== undefined && v !== ''),
  ) as Record<string, string | number | boolean>;

/** Reads that follow signals: `get(() => ({ url: 'investments/series', query: { account: id() } }))`. */
export function get<T>(
  request: () => { url: string; query?: Query } | undefined,
): HttpResourceRef<T | undefined> {
  const again = signal(0);
  const resource = httpResource<T>(() => {
    again();
    const r = request();
    return r && { url: `/api/${r.url}`, params: clean(r.query ?? {}) };
  });
  // Angular ignores reload() while an answer is on its way, and that answer may predate the last write.
  const reload = resource.reload.bind(resource);
  resource.reload = () => {
    if (!reload()) again.update((n) => n + 1);
    return true;
  };
  // Angular throws when the value of a failed read is asked for, and the whole screen stops drawing.
  const value = resource.value;
  const safe = computed(() => (resource.status() === 'error' ? undefined : shownAnswer(value())));
  (resource as { value: unknown }).value = Object.assign(safe, {
    set: value.set,
    update: value.update,
    asReadonly: () => safe,
  });
  return resource;
}

/** The last answer of `r`, kept while the next one loads, so the view does not blink. */
export function latest<T>(r: HttpResourceRef<T | undefined>) {
  return linkedSignal<T | undefined, T | undefined>({
    source: () => (r.hasValue() ? r.value() : undefined),
    computation: (now, before) => now ?? before?.value,
  });
}

/** Lists share one shape on the server: page, pageSize, sort, q and named filters. `S`: sums of the whole list, when it has them. */
export const getPage = <T, S = undefined>(request: () => { url: string; query?: Query } | undefined) =>
  get<Page<T> & ([S] extends [undefined] ? unknown : { totals: S })>(request);

/** An error whose message is a sentence for the person. */
export class Told extends Error {}

export function errorText(e: unknown): string {
  if (e instanceof Told) return e.message;
  if (e instanceof HttpErrorResponse) {
    if (e.status === 0) return tr('core.offline');
    const m = e.error?.message;
    if (typeof m === 'string' && e.status < 500) return shownText(m);
  }
  return tr('core.failed');
}

/** Writes. Every method rejects with an error that `errorText` turns into a sentence. */
@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);

  get<T>(url: string, query: Query = {}): Promise<T> {
    return firstValueFrom(
      this.http.get<T>(`/api/${url}`, { params: new HttpParams({ fromObject: clean(query) }) }),
    ).then((answer) => shownAnswer(answer));
  }
  post<T>(url: string, body: unknown = {}): Promise<T> {
    // A file goes without a key: imports recognise what they already have.
    if (body instanceof FormData) return firstValueFrom(this.http.post<T>(`/api/${url}`, body));
    const request = `${url} ${JSON.stringify(body)}`;
    const headers = { 'Idempotency-Key': requestKeys.of(request) };
    return firstValueFrom(this.http.post<T>(`/api/${url}`, body, { headers })).then((answer) => {
      requestKeys.answered(request);
      return answer;
    });
  }
  patch<T>(url: string, body: unknown): Promise<T> {
    return firstValueFrom(this.http.patch<T>(`/api/${url}`, body));
  }
  put<T = void>(url: string, body: unknown): Promise<T> {
    return firstValueFrom(this.http.put<T>(`/api/${url}`, body));
  }
  delete<T = void>(url: string): Promise<T> {
    return firstValueFrom(this.http.delete<T>(`/api/${url}`));
  }
  upload<T>(url: string, file: File, fields: Record<string, string> = {}): Promise<T> {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    form.set('file', file);
    return this.post<T>(url, form);
  }
}
