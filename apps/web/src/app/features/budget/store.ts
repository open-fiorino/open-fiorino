import { computed, inject, Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { get, latest } from '../../core/api';
import { thisMonth } from '../../core/today';
import { isMonth } from '../../ui';
import type { Budget } from './model';

/** The month every screen of the section shows, kept in the address, and its numbers. */
@Injectable()
export class BudgetStore {
  private readonly router = inject(Router);
  private readonly params = toSignal(this.router.routerState.root.queryParamMap, { requireSync: true });
  readonly month = computed(() => {
    const m = this.params().get('month') ?? '';
    return isMonth(m) ? m : thisMonth();
  });
  /** For links to the other screens of the section. */
  readonly scope = computed(() => (this.month() === thisMonth() ? {} : { month: this.month() }));
  readonly data = get<Budget>(() => ({ url: 'budget', query: { month: this.month() } }));
  readonly b = latest(this.data);
  /** Months with transactions. */
  readonly months = get<string[]>(() => ({ url: 'bank/months' }));

  pick(month: string) {
    const url = this.router.parseUrl(this.router.url);
    const { month: _, ...rest } = url.queryParams;
    url.queryParams = month === thisMonth() ? rest : { ...rest, month: month };
    void this.router.navigateByUrl(url);
  }
}
