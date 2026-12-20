import { tr } from '../../core/i18n';
import { plural } from '../../ui';

export type RemovableKind = 'loan' | 'bank' | 'broker';

/** What goes or changes, as far as the person sees it. */
export type Counts = {
  /** Others use the account too, so it may hold purchases hidden from the person. */
  others?: boolean;
} & Partial<
  Record<
    | 'transactions'
    | 'operations'
    | 'files'
    | 'payments'
    | 'installments'
    | 'transfers'
    | 'loans'
    | 'businesses',
    number
  >
>;

/** What removing a thing means, line by line; without the counts yet, what is known already. */
export function removalTexts(kind: RemovableKind, c?: Counts): string[] {
  const n = (kind: Exclude<keyof Counts, 'others'>) => c?.[kind] ?? 0;
  const line = (count: number, text: () => string) => (count ? [text()] : []);
  if (kind === 'loan')
    return [
      tr('removal.loanGoes'),
      ...line(n('installments'), () => tr('removal.loanPayments')),
      tr('removal.loanStays'),
    ];
  if (kind === 'broker')
    return [
      ...line(n('operations'), () =>
        tr('removal.goes', { count: plural(n('operations'), 'removal.operationCount') }),
      ),
      ...line(n('files'), () => tr('removal.goes', { count: plural(n('files'), 'removal.fileCount') })),
      tr('removal.brokerChanges'),
    ];
  return [
    ...line(n('transactions'), () =>
      tr('removal.goes', { count: plural(n('transactions'), 'removal.transactionCount') }),
    ),
    ...line(n('files'), () => tr('removal.goes', { count: plural(n('files'), 'removal.fileCount') })),
    ...line(n('payments'), () => tr('removal.goes', { count: plural(n('payments'), 'removal.billCount') })),
    ...(c?.others ? [tr('removal.mayHoldMore')] : []),
    tr('removal.bankChanges'),
    ...line(n('transfers'), () => tr('removal.transfers', { count: n('transfers') })),
    ...line(n('loans'), () => tr('removal.loanLinks')),
    ...line(n('businesses'), () => tr('removal.businessLink')),
  ];
}
