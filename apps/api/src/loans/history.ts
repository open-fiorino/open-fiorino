import { RawFile } from '../imports/adapters/adapter.js';
import { readFile } from '../imports/adapters/integration.js';
import { round2 } from '../common/money.js';
import type { Cost } from './costs.js';
import type { Payout } from './engine.js';
import { INTEGRATIONS, type ReadFile } from '@openfiorino/integrations';

export interface BankInstallment {
  date: string;
  payment: number;
  /** Null when the list starts with it, so what was owed before is not known. */
  principal: number | null;
  balance: number;
}

/** What a bank's list of operations says about a loan, the oldest first. */
export interface LoanHistory {
  payouts: Payout[];
  /** Added to the principal; the list does not say what for. */
  costs: Cost[];
  /** Installments that went through, with what was left after each. */
  installments: BankInstallment[];
  unrecognized: { source: string; text: string }[];
}

/** The history of a loan in an uploaded file; null when it is another file or none we can open. */
export function loanIn(file: { name: string; data: Uint8Array }): LoanHistory | null {
  try {
    return readHistory(readFile(new RawFile(file.name, file.data)));
  } catch {
    return null;
  }
}

/** Null when no integration knows the file or it holds nothing about a loan. */
export function readHistory(file: ReadFile): LoanHistory | null {
  const kind = INTEGRATIONS.flatMap((i) => i.kinds)
    .filter((k) => k.target === 'loan')
    .map((k) => ({ k, score: k.detect(file) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)[0]?.k;
  if (!kind) return null;
  const { operations, balances, unrecognized } = kind.parse(file);
  const rows = operations.map((o, i) => ({
    type: o.type,
    date: o.date.slice(0, 10),
    money: Math.abs(o.changes[0]?.amount ?? 0),
    fee: o.fee ?? 0,
    balance: balances[i]?.amount ?? 0,
  }));
  // The file starts from the newest; on one day the order of the bank stays, turned round.
  rows.reverse().sort((a, b) => a.date.localeCompare(b.date));
  if (!rows.length) return null;
  return {
    payouts: rows.filter((r) => r.type === 'payout').map((r) => ({ date: r.date, amount: r.money })),
    costs: rows
      .filter((r) => r.type === 'fee')
      .map((r) => ({ kind: 'other', amount: r.fee, way: 'added', date: r.date, until: null })),
    installments: rows.flatMap((r, i) => {
      if (r.type !== 'installment') return [];
      const before = rows[i - 1]?.balance;
      return [
        {
          date: r.date,
          payment: r.money,
          principal: before === undefined ? null : round2(before - r.balance),
          balance: r.balance,
        },
      ];
    }),
    unrecognized,
  };
}
