import { tr } from '../../core/i18n';
import { plural } from '../../ui';

export type RemovableKind = 'loan' | 'bank' | 'broker';

/** Rows by table: those that go and those that only lose their link. */
export interface Counts {
  goes: Record<string, number>;
  loses: Record<string, number>;
}

/** What removing a thing means, line by line; without the counts yet, what is known already. */
export function removalTexts(kind: RemovableKind, c?: Counts): string[] {
  const goes = (table: string) => c?.goes[table] ?? 0;
  const loses = (table: string) => c?.loses[table] ?? 0;
  const line = (n: number, text: () => string) => (n ? [text()] : []);
  if (kind === 'loan')
    return [
      tr('removal.loanGoes'),
      ...line(goes('loan_payments'), () => tr('removal.loanPayments')),
      tr('removal.loanStays'),
    ];
  if (kind === 'broker')
    return [
      ...line(goes('broker_ops'), () =>
        tr('removal.goes', { count: plural(goes('broker_ops'), 'removal.operationCount') }),
      ),
      ...line(goes('imports'), () =>
        tr('removal.goes', { count: plural(goes('imports'), 'removal.fileCount') }),
      ),
      tr('removal.brokerChanges'),
    ];
  return [
    ...line(goes('bank_tx'), () =>
      tr('removal.goes', { count: plural(goes('bank_tx'), 'removal.transactionCount') }),
    ),
    ...line(goes('imports'), () =>
      tr('removal.goes', { count: plural(goes('imports'), 'removal.fileCount') }),
    ),
    ...line(goes('bills'), () => tr('removal.goes', { count: plural(goes('bills'), 'removal.billCount') })),
    tr('removal.bankChanges'),
    ...line(loses('bank_tx'), () => tr('removal.transfers', { count: loses('bank_tx') })),
    ...line(loses('loans') + goes('loan_payments'), () => tr('removal.loanLinks')),
    ...line(loses('businesses'), () => tr('removal.businessLink')),
  ];
}
