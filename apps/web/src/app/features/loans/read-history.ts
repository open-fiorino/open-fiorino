import { Injectable, signal } from '@angular/core';
import type { BankRow, Cost, Payout } from './model';

/** What a bank's list of operations says about a loan. */
export interface History {
  payouts: Payout[];
  costs: Cost[];
  installments: BankRow[];
}

/** A list read in Import, on its way to the form of a new loan. */
@Injectable({ providedIn: 'root' })
export class ReadHistory {
  readonly history = signal<History | null>(null);
}
