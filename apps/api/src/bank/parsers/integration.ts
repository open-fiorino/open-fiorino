import { type FileKind, INTEGRATIONS, type Integration, type ReadFile } from '@bilans/integrations';
import { sumMoney } from '../../common/money.js';
import { RawFile } from '../../imports/adapters/adapter.js';
import { checkParsed, readFile } from '../../imports/adapters/integration.js';
import { type BankId, type Draft, finish, normalizeAccount, type Statement } from './common.js';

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

/** A statement read by an integration, as the import of bank files takes it. */
export function parseIntegrated(buf: Uint8Array): Statement | null {
  const found = known(buf);
  if (!found) return null;
  const parsed = found.kind.parse(found.file);
  const wrong = checkParsed(parsed);
  if (wrong.length) throw new Error(`integration: ${wrong.slice(0, 3).join('; ')}`);
  const unread: Draft = {
    date: null,
    amount: null,
    description: '',
    counterparty: '',
    counterAccount: '',
    balance: null,
  };
  return finish(
    {
      bank: found.integration.id as BankId,
      bankName: found.integration.texts.name,
      format: 'csv',
      account: normalizeAccount(parsed.account.number ?? '') || null,
      currency: parsed.account.currency ?? 'PLN',
    },
    [
      ...parsed.operations.map((o): Draft => ({
        date: o.date.slice(0, 10),
        amount: sumMoney(o.changes.flatMap((c) => ('currency' in c ? [c.amount] : []))),
        description: o.description ?? o.label,
        counterparty: o.party?.name ?? '',
        counterAccount: normalizeAccount(o.party?.account ?? ''),
        balance: null,
      })),
      ...parsed.unrecognized.map(() => unread),
    ],
  );
}

/** Banks with integrations and their files, for the import screen. */
export const bankSources = () =>
  INTEGRATIONS.filter((i) => i.kinds.some((k) => k.target !== 'broker')).map((i) => ({
    id: i.id,
    broker: '',
    name: i.texts.name,
    kinds: i.kinds.map((k) => ({
      id: k.id,
      ...i.texts.kinds[k.id]!,
      accept: k.accept.join(','),
      verified: k.verified,
    })),
  }));
