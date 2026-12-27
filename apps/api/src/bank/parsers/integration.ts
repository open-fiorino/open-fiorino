import {
  type FileKind,
  INTEGRATIONS,
  type Integration,
  type Operation,
  type Parsed,
  type ReadFile,
} from '@openfiorino/integrations';
import { sumMoney } from '../../common/money.js';
import { tr } from '../../i18n/texts.js';
import { RawFile } from '../../imports/adapters/adapter.js';
import { checkParsed, readFile } from '../../imports/adapters/integration.js';
import {
  accountKey,
  type Draft,
  finish,
  normalizeAccount,
  type Statement,
  StatementFormatError,
} from './common.js';

/** The name of an account does not need the former name of the bank. */
export const bankName = (name: string) => name.replace(/ \(.*\)$/, '');

const KINDS = INTEGRATIONS.flatMap((integration) =>
  integration.kinds.filter((k) => k.target === 'bank').map((kind) => ({ integration, kind })),
);

/** The integration that knows this statement, and its cells; null when none does. */
function known(buf: Uint8Array): { integration: Integration; kind: FileKind; file: ReadFile } | null {
  let file: ReadFile;
  try {
    file = readFile(new RawFile('', buf));
  } catch {
    return null;
  }
  const best = KINDS.map((k) => ({ ...k, score: k.kind.detect(file) })).sort((a, b) => b.score - a.score)[0];
  return best?.score ? { ...best, file } : null;
}

const draftOf = (o: Operation): Draft => ({
  date: o.date.slice(0, 10),
  amount: sumMoney(o.changes.flatMap((c) => ('currency' in c ? [c.amount] : []))),
  description: o.description ?? o.label,
  counterparty: o.party?.name ?? '',
  counterAccount: normalizeAccount(o.party?.account ?? ''),
  balance: o.balance ?? null,
  ...(o.category ? { bankCategory: o.category.slice(0, 100) } : {}),
  ...(o.formerly === undefined ? {} : { formerly: o.formerly }),
});
const UNREAD: Draft = {
  date: null,
  amount: null,
  description: '',
  counterparty: '',
  counterAccount: '',
  balance: null,
};

function skippedTexts({ skipped = {} }: Parsed): string[] {
  const texts = {
    pending: 'bank.skippedPending',
    rejected: 'bank.skippedRejected',
    repeated: 'bank.skippedRepeated',
  } as const;
  return (['pending', 'rejected', 'repeated'] as const).flatMap((why) =>
    skipped[why] ? [tr(texts[why], { count: skipped[why] })] : [],
  );
}

/** Statements of a file read by an integration, one for each account in it; null when none knows the file. */
export function parseIntegrated(buf: Uint8Array): Statement[] | null {
  const found = known(buf);
  if (!found) return null;
  const parsed = found.kind.parse(found.file);
  const wrong = checkParsed(parsed);
  if (wrong.length) throw new Error(`integration: ${wrong.slice(0, 3).join('; ')}`);
  const { id, texts } = found.integration;
  const head = { bank: id, bankName: bankName(texts.pl.name), format: 'csv' as const };
  const several = Object.entries(parsed.accounts ?? {});
  const parts = several.length
    ? several.map(([key, a]) => ({ ...a, operations: parsed.operations.filter((o) => o.on === key) }))
    : [{ ...parsed.account, name: '', operations: parsed.operations }];
  const filled = parts.filter((p) => p.operations.length);
  if (!filled.length)
    throw new StatementFormatError([tr('bank.noOperations'), ...skippedTexts(parsed)].join(' '));
  return filled.map((p, i) => {
    // What could not be read or was left out belongs to the file, so the first account says it.
    const rest = i ? [] : parsed.unrecognized.map(() => UNREAD);
    const s = finish(
      { ...head, account: accountKey(p.number ?? ''), currency: p.currency ?? 'PLN', label: p.name },
      [...p.operations.map(draftOf), ...rest],
    );
    return i ? s : { ...s, warnings: [...s.warnings, ...skippedTexts(parsed)] };
  });
}
