import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { z } from 'zod';
import { Steps } from '../auth/steps.js';
import { BankService } from '../bank/bank.service.js';
import { Access, Imports, mayImport, type Member, personal } from '../common/access.js';
import { today } from '../common/dates.js';
import { logLine } from '../common/log.js';
import { LayoutService } from '../layout/layout.service.js';
import { publicUrl } from '../common/public-url.js';
import { Db } from '../db/db.service.js';
import { chooseLanguage, inLanguage, language, problem, says, type TextKey, tr } from '../i18n/texts.js';
import type { User } from '../auth/auth.service.js';
import { Secrets } from '../mail/secrets.js';
import { isPrivateKey } from './enable-banking.js';
import { DAY_HOURS, fetchFrom, planNext, statementOf } from './engine.js';
import {
  type BankChoice,
  BankSource,
  BankSyncError,
  type Credentials,
  type Fault,
  type Present,
  type Session,
} from './source.js';

/** Where the bank sends the person back: a screen, because their session does not come with a jump from another site. */
export const RETURN_PATH = '/import/bank';
/** How long signing in at the bank may take. */
const TRIP_MINUTES = 30;
const COUNTRY = 'PL';
const BANKS_FOR_MS = 60 * 60_000;

const TEXTS: Record<Fault, TextKey> = {
  expired: 'bankSync.expired',
  limit: 'bankSync.limit',
  bank: 'bankSync.bank',
  offline: 'bankSync.offline',
  key: 'bankSync.key',
  inactive: 'bankSync.inactive',
  returnAddress: 'bankSync.returnAddress',
  noAccounts: 'bankSync.noAccounts',
  refused: 'bankSync.refused',
  noAccess: 'bankSync.noAccess',
  provider: 'bankSync.provider',
};

const id = z.number().int().positive();
export const Key = z.object({
  appId: z.uuid(says('bankSync.giveAppId')).transform((s) => s.toLowerCase()),
  privateKey: z.string().trim().max(20_000).refine(isPrivateKey, says('bankSync.wrongKey')),
  /** The person read what goes to Enable Banking and agreed. */
  agreed: z.literal(true, says('bankSync.agreeFirst')),
});
export const Start = z.object({ bank: z.string().trim().min(1, says('bankSync.pickBank')).max(200) });
export const Finish = z.object({
  state: z.string().min(1).max(200),
  /** Missing when the person said no at the bank. */
  code: z.string().min(1).max(4000).optional(),
});
export const Assign = z.object({
  accounts: z
    .array(
      z.object({
        id,
        /** An account of the app, `new` for a new one with `name`, `skip` to leave it out. */
        to: z.union([id, z.enum(['new', 'skip'])]),
        name: z.string().trim().max(60).default(''),
      }),
    )
    .min(1)
    .max(100),
});

export const Automatic = z.object({ automatic: z.boolean() });

export interface LinkedAccount {
  id: number;
  /** The last four digits. */
  ending: string;
  name: string;
  currency: string;
  kind: string;
  /** The account of the app its transactions go to; null while nothing was chosen. */
  accountId: number | null;
  accountName: string | null;
  skipped: boolean;
  /** An account of the app with the same number. */
  proposed: number | null;
}
export interface Connection {
  id: number;
  bank: string;
  validUntil: Date;
  expired: boolean;
  /** Fetches by itself every day. */
  automatic: boolean;
  fetchedAt: Date | null;
  error: string | null;
  rowsNew: number;
  rowsDup: number;
  accounts: LinkedAccount[];
}
export interface FetchResult {
  rowsNew: number;
  rowsDup: number;
  /** What stopped a part of it; what came before is saved. */
  error: string | null;
}

interface Row {
  id: number;
  userId: number;
  bank: string;
  session: string;
  validUntil: Date;
  failures: number;
  failingSince: Date | null;
}
interface Link {
  id: number;
  uid: string | null;
  number: string;
  currency: string;
  accountId: number;
  fetchedOn: string | null;
}

const ROW = `c.id, c.user_id AS "userId", c.bank, c.session_secret AS session, c.valid_until AS "validUntil",
             c.failures, c.failing_since AS "failingSince"`;

/** Time left for the person to fetch themselves right after a consent or a choice of accounts, before the app does. */
const GRACE = `interval '10 minutes'`;

/** How often the app looks for connections whose time has come; 0 never. */
export class BankSyncSettings {
  constructor(readonly everyMs: number) {}
}

/**
 * Transactions straight from banks through Enable Banking, read only. The key, the connections and what they show are
 * the person's own; what is fetched goes the way of an uploaded file, into accounts they may add to.
 */
@Injectable()
export class BankSyncService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('BankSync');
  private readonly running = new Map<number, Promise<FetchResult>>();
  private readonly known = new Map<string, { at: number; banks: BankChoice[] }>();
  private timer?: NodeJS.Timeout;
  private looking = false;

  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly secrets: Secrets,
    private readonly steps: Steps,
    private readonly source: BankSource,
    private readonly bank: BankService,
    private readonly settings: BankSyncSettings,
    private readonly layout: LayoutService,
  ) {}

  onApplicationBootstrap() {
    if (this.settings.everyMs > 0 && this.secrets.enabled)
      this.timer = setInterval(() => void this.fetchDue(), this.settings.everyMs);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  /** Connections whose time has come, one after another; for the timer. */
  async fetchDue(): Promise<void> {
    if (this.looking) return;
    this.looking = true;
    try {
      const due = await this.db.query<
        Row & { householdId: number; role: Member['role'] } & Pick<User, 'language' | 'lastLanguage'>
      >(
        `SELECT ${ROW}, u.household_id AS "householdId", u.role, u.language, u.last_language AS "lastLanguage"
         FROM bank_connections c JOIN users u ON u.id = c.user_id
         WHERE c.automatic AND c.next_at <= now() AND u.disabled_at IS NULL ORDER BY c.next_at`,
      );
      for (const c of due)
        await inLanguage(chooseLanguage(c.language, c.lastLanguage), () =>
          this.run(c, { id: c.userId, householdId: c.householdId, role: c.role }),
        );
    } catch (e) {
      this.log.error(logLine`${e instanceof Error ? e.name : 'fetch failed'}`);
    } finally {
      this.looking = false;
    }
  }

  async status(m: Member) {
    const key = await this.db.one<{ appId: string }>(
      `SELECT app_id AS "appId" FROM bank_sync_keys WHERE ${personal('user_id', '$1')}`,
      [m.id],
    );
    const returnTo = returnAddress();
    const https = returnTo.startsWith('https://');
    return {
      /** False without the secret key of the server: there is nothing to seal the person's key with. */
      enabled: this.secrets.enabled,
      https,
      // Somebody who only invests has files of a broker, not a bank.
      recommended: this.secrets.enabled && https && (await this.layout.get(m)).features.saving.on,
      returnTo,
      appId: key?.appId ?? null,
      connections: key ? await this.connections(m) : [],
    };
  }

  @Imports()
  async saveKey(m: Member, input: z.infer<typeof Key>): Promise<void> {
    this.needReady();
    const who = { appId: input.appId, privateKey: input.privateKey };
    await this.asked(() => this.source.check(who, returnAddress()));
    const before = await this.db.one<{ appId: string }>(
      `SELECT app_id AS "appId" FROM bank_sync_keys WHERE ${personal('user_id', '$1')}`,
      [m.id],
    );
    // Sessions belong to an application, so with another one they are of no use.
    if (before && before.appId !== who.appId) await this.removeKey(m);
    await this.db.query(
      `INSERT INTO bank_sync_keys (user_id, app_id, key_secret) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET app_id = excluded.app_id, key_secret = excluded.key_secret, agreed_at = now()`,
      [m.id, who.appId, this.secrets.seal(who.privateKey)],
    );
  }

  /** Ends every consent and forgets the key; what was fetched stays. */
  @Imports()
  async removeKey(m: Member): Promise<void> {
    const rows = await this.rows(m);
    for (const c of rows) await this.end(m, c);
    await this.db.query(`DELETE FROM bank_sync_keys WHERE ${personal('user_id', '$1')}`, [m.id]);
  }

  @Imports()
  async banks(m: Member): Promise<{ name: string }[]> {
    return (await this.choices(m)).map(({ name }) => ({ name }));
  }

  /** The address of the bank to go to. A bank already connected gets a new consent. */
  @Imports()
  async start(m: Member, name: string): Promise<{ url: string }> {
    this.needReady();
    const bank = (await this.choices(m)).find((b) => b.name === name);
    if (!bank) throw new BadRequestException(problem('bankSync.pickBank'));
    const state = await this.steps.start('bank', TRIP_MINUTES, { bank: bank.name }, m.id);
    const trip = { returnTo: returnAddress(), state, language: language() };
    const who = await this.credentials(m);
    return { url: await this.asked(() => this.source.start(who, bank, trip)) };
  }

  /** The person is back from the bank. It works once, for the one who left, and not for long. */
  @Imports()
  async finish(m: Member, input: z.infer<typeof Finish>): Promise<{ id: number; waiting: boolean }> {
    this.needReady();
    const trip = await this.steps.take<{ bank: string }>(input.state, 'bank', m.id);
    if (!trip) throw new BadRequestException(problem('bankSync.tooLate'));
    const { code } = input;
    if (!code) throw new BadRequestException(problem('bankSync.refused'));
    const who = await this.credentials(m);
    const session = await this.asked(() => this.source.open(who, code));
    if (!session.accounts.length) {
      await this.close(who, this.secrets.seal(session.id));
      throw new BadRequestException(problem('bankSync.noAccounts'));
    }
    const [old] = await this.db.query<Row>(
      `SELECT ${ROW} FROM bank_connections c WHERE ${personal('c.user_id', '$1')} AND c.country = $2 AND c.bank = $3`,
      [m.id, COUNTRY, trip.bank],
    );
    const saved = await this.saveSession(m, trip.bank, session);
    if (old && old.validUntil > new Date()) await this.close(who, old.session);
    return saved;
  }

  private saveSession(m: Member, bank: string, session: Session) {
    return this.db.tx(async (q) => {
      const [c] = await q.query<{ id: number }>(
        `INSERT INTO bank_connections (user_id, bank, country, session_secret, valid_until)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, country, bank) DO UPDATE SET
           session_secret = excluded.session_secret, valid_until = excluded.valid_until, last_error = NULL,
           failures = 0, failing_since = NULL,
           next_at = CASE WHEN EXISTS (SELECT 1 FROM bank_connection_accounts l WHERE l.connection_id = bank_connections.id
                                         AND l.bank_account_id IS NOT NULL) THEN now() + ${GRACE} END
         RETURNING id`,
        [m.id, bank, COUNTRY, this.secrets.seal(session.id), session.validUntil],
      );
      const links = await q.query<{ id: number; hash: string }>(
        'SELECT id, provider_hash AS hash FROM bank_connection_accounts WHERE connection_id = $1',
        [c!.id],
      );
      await q.query('UPDATE bank_connection_accounts SET uid_secret = NULL WHERE connection_id = $1', [
        c!.id,
      ]);
      for (const a of session.accounts) {
        const same = links.find((l) => l.hash === a.hash) ?? links.find((l) => a.hashes.includes(l.hash));
        const values = [a.hash, a.uid && this.secrets.seal(a.uid), a.number, a.name, a.currency, a.kind];
        if (same)
          await q.query(
            `UPDATE bank_connection_accounts SET provider_hash = $2, uid_secret = $3, number = $4, name = $5,
               currency = $6, kind = $7 WHERE id = $1`,
            [same.id, ...values],
          );
        else
          await q.query(
            `INSERT INTO bank_connection_accounts (connection_id, provider_hash, uid_secret, number, name, currency, kind)
             VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
            [c!.id, ...values],
          );
      }
      const waiting = await q.query(
        `SELECT 1 FROM bank_connection_accounts
         WHERE connection_id = $1 AND bank_account_id IS NULL AND NOT skipped AND uid_secret IS NOT NULL`,
        [c!.id],
      );
      return { id: c!.id, waiting: waiting.length > 0 };
    });
  }

  /** Where the transactions of each account of the bank go. */
  @Imports()
  async assign(m: Member, connection: number, input: z.infer<typeof Assign>): Promise<void> {
    const c = await this.need(m, connection);
    const links = await this.db.query<{ id: number; number: string; currency: string }>(
      'SELECT id, number, currency FROM bank_connection_accounts WHERE connection_id = $1',
      [c.id],
    );
    // Before anything is saved, so a wrong one leaves the others as they were.
    if (input.accounts.some((a) => !links.some((l) => l.id === a.id)))
      throw new NotFoundException(problem('bankSync.noConnection'));
    const picked = input.accounts.flatMap((a) => (typeof a.to === 'number' ? [a.to] : []));
    const others = await this.db.query<{ accountId: number }>(
      `SELECT l.bank_account_id AS "accountId" FROM bank_connection_accounts l
       JOIN bank_connections c ON c.id = l.connection_id
       WHERE ${personal('c.user_id', '$1')} AND l.bank_account_id = ANY($2::bigint[]) AND l.id <> ALL ($3::bigint[])`,
      [m.id, picked, input.accounts.map((a) => a.id)],
    );
    if (new Set(picked).size !== picked.length || others.length)
      throw new ConflictException(problem('bankSync.accountTwice'));
    for (const a of input.accounts) {
      const link = links.find((l) => l.id === a.id)!;
      const accountId =
        a.to === 'skip'
          ? null
          : await this.bank.accountFor(
              m,
              { number: link.number, currency: link.currency, bankName: c.bank },
              a.to === 'new' ? { accountName: a.name || newName(c.bank, link.number) } : { accountId: a.to },
            );
      await this.db.query(
        `UPDATE bank_connection_accounts SET skipped = $3,
           fetched_on = CASE WHEN bank_account_id IS NOT DISTINCT FROM $2::bigint THEN fetched_on END,
           bank_account_id = $2 WHERE id = $1`,
        [a.id, accountId, accountId === null],
      );
    }
    await this.db.query(
      `UPDATE bank_connections SET next_at = now() + ${GRACE}
       WHERE id = $1 AND next_at IS NULL AND last_error IS DISTINCT FROM 'expired'`,
      [c.id],
    );
  }

  /** Fetches now, as the person asked; a fetch already running is awaited instead. */
  @Imports()
  async fetchNow(m: Member, connection: number, present: Present): Promise<FetchResult> {
    const c = await this.need(m, connection);
    this.needReady();
    return this.run(c, m, present);
  }

  /** Fetching every day on or off. Turned on again, it does not fetch sooner than a day after the last time. */
  @Imports()
  async setAutomatic(m: Member, connection: number, automatic: boolean): Promise<void> {
    const c = await this.need(m, connection);
    await this.db.query(
      `UPDATE bank_connections SET automatic = $2,
         next_at = CASE WHEN next_at IS NOT NULL AND failures = 0
                        THEN greatest(now(), fetched_at + make_interval(hours => $3)) ELSE next_at END
       WHERE id = $1`,
      [c.id, automatic, DAY_HOURS],
    );
  }

  /** Ends the consent of one bank; its transactions stay. */
  @Imports()
  async disconnect(m: Member, connection: number): Promise<void> {
    await this.end(m, await this.need(m, connection));
  }

  private run(c: Row, m: Member, present?: Present): Promise<FetchResult> {
    const busy = this.running.get(c.id);
    if (busy) return busy;
    const p = this.pass(c, m, present).finally(() => this.running.delete(c.id));
    this.running.set(c.id, p);
    return p;
  }

  private async pass(c: Row, m: Member, present?: Present): Promise<FetchResult> {
    const sum = { rowsNew: 0, rowsDup: 0 };
    let fault: Fault | null = null;
    try {
      if (c.validUntil <= new Date()) throw new BankSyncError('expired');
      const who = await this.credentials(m);
      const links = await this.db.query<Link>(
        `SELECT id, uid_secret AS uid, number, currency, bank_account_id AS "accountId",
                -- After the first fetch was undone the whole history comes again.
                CASE WHEN EXISTS (SELECT 1 FROM bank_tx t WHERE t.account_id = bank_account_id AND t.synced)
                     THEN fetched_on END AS "fetchedOn"
         FROM bank_connection_accounts WHERE connection_id = $1 AND bank_account_id IS NOT NULL ORDER BY id`,
        [c.id],
      );
      for (const link of links) {
        try {
          const saved = await this.fetchOne(c, m, who, link, present);
          sum.rowsNew += saved.rowsNew;
          sum.rowsDup += saved.rowsDup;
        } catch (e) {
          fault = this.faultOf(c, e);
          // One account closed at the bank does not stop the others; anything wider does.
          if (fault !== 'bank' && fault !== 'noAccess') break;
        }
      }
    } catch (e) {
      fault = this.faultOf(c, e);
    }
    const plan = planNext(new Date(), fault, c);
    await this.db.query(
      `UPDATE bank_connections SET fetched_at = now(), last_error = $2, rows_new = $3, rows_dup = $4,
         next_at = $6, failures = $7, failing_since = $8
       WHERE id = $1 AND session_secret = $5`,
      [c.id, fault, sum.rowsNew, sum.rowsDup, c.session, plan.nextAt, plan.failures, plan.failingSince],
    );
    return { ...sum, error: fault && tr(TEXTS[fault]) };
  }

  /** Everything is read before anything is saved, so an error leaves the account as it was. */
  private async fetchOne(c: Row, m: Member, who: Credentials, link: Link, present?: Present) {
    await this.needAccess(m, link.accountId);
    if (!link.uid) throw new BankSyncError('bank', 'account not in the consent');
    const uid = this.readUid(link.uid);
    const transactions = await this.source.transactions(who, uid, fetchFrom(link.fetchedOn), present);
    const balances = await this.source.balances(who, uid, present);
    // Access may have been withdrawn, or the bank disconnected, while the bank was answering.
    await this.needAccess(m, link.accountId);
    const day = today();
    const from = { bank: c.bank, number: link.number, currency: link.currency };
    const saved = await this.bank.saveFetched(
      m,
      statementOf(from, transactions, balances, day),
      link.accountId,
    );
    await this.db.query('UPDATE bank_connection_accounts SET fetched_on = $2 WHERE id = $1', [link.id, day]);
    return saved;
  }

  /** Sealed before the secret key of the server changed, it cannot be read: only a new consent helps. */
  private readUid(sealed: string): string {
    try {
      return this.secrets.open(sealed);
    } catch {
      throw new BankSyncError('expired', 'sealed with another key');
    }
  }

  private async needAccess(m: Member, accountId: number): Promise<void> {
    const now = await this.db.one<{ role: Member['role']; householdId: number }>(
      `SELECT role, household_id AS "householdId" FROM users WHERE id = $1 AND disabled_at IS NULL`,
      [m.id],
    );
    const same = now && now.householdId === m.householdId && mayImport({ ...m, role: now.role });
    if (!same || !(await this.access.scope({ ...m, role: now.role })).allows('bank', accountId, 'upload'))
      throw new BankSyncError('noAccess');
  }

  private faultOf(c: Row, e: unknown): Fault {
    const known = e instanceof BankSyncError;
    const what = known ? e.code : e instanceof HttpException ? `HTTP ${e.getStatus()}` : 'error';
    this.log.warn(logLine`connection ${c.id}: ${what}`);
    if (!known && !(e instanceof HttpException))
      this.log.error(logLine`connection ${c.id}: ${e instanceof Error ? e.name : 'error'}`);
    return known ? e.fault : 'provider';
  }

  private async end(m: Member, c: Row): Promise<void> {
    if (c.validUntil > new Date() && this.secrets.enabled) {
      // A key that no longer opens must not keep the person from disconnecting.
      const who = await this.credentials(m).catch(() => null);
      if (who) await this.close(who, c.session);
    }
    await this.db.query('DELETE FROM bank_connections WHERE id = $1', [c.id]);
  }

  /** The consent ends by itself in time, so a provider that does not answer stops nothing. */
  private async close(who: Credentials, sealed: string): Promise<void> {
    try {
      await this.source.close(who, this.secrets.open(sealed));
    } catch (e) {
      this.log.warn(logLine`a session was not closed: ${e instanceof BankSyncError ? e.code : 'unreadable'}`);
    }
  }

  private async connections(m: Member): Promise<Connection[]> {
    const rows = await this.db.query<
      Omit<Connection, 'accounts' | 'expired' | 'error'> & { fault: Fault | null }
    >(
      `SELECT id, bank, automatic, valid_until AS "validUntil", fetched_at AS "fetchedAt", last_error AS fault,
              rows_new AS "rowsNew", rows_dup AS "rowsDup"
       FROM bank_connections WHERE ${personal('user_id', '$1')} ORDER BY bank, id`,
      [m.id],
    );
    const accounts = await this.db.query<
      Omit<LinkedAccount, 'proposed' | 'ending'> & { connection: number; number: string }
    >(
      `SELECT l.id, l.connection_id AS connection, l.number, l.name, l.currency, l.kind,
              l.bank_account_id AS "accountId", a.name AS "accountName", l.skipped
       FROM bank_connection_accounts l JOIN bank_connections c ON c.id = l.connection_id
       LEFT JOIN bank_accounts a ON a.id = l.bank_account_id
       WHERE ${personal('c.user_id', '$1')} AND (l.uid_secret IS NOT NULL OR l.bank_account_id IS NOT NULL) ORDER BY l.id`,
      [m.id],
    );
    const scope = await this.access.scope(m);
    const shown: (LinkedAccount & { connection: number })[] = [];
    for (const { number, ...a } of accounts) {
      const seen = a.accountId !== null && scope.level('bank', a.accountId) !== 'hidden';
      const waits = a.accountId === null && !a.skipped && mayImport(m);
      shown.push({
        ...a,
        accountName: seen ? a.accountName : null,
        ending: number.slice(-4),
        proposed: waits ? await this.bank.accountOf(m, number) : null,
      });
    }
    return rows.map(({ fault, ...c }) => ({
      ...c,
      expired: fault === 'expired' || c.validUntil <= new Date(),
      error: fault && tr(TEXTS[fault]),
      accounts: shown.flatMap(({ connection, ...a }) => (connection === c.id ? [a] : [])),
    }));
  }

  private rows(m: Member): Promise<Row[]> {
    return this.db.query<Row>(
      `SELECT ${ROW} FROM bank_connections c WHERE ${personal('c.user_id', '$1')} ORDER BY c.id`,
      [m.id],
    );
  }

  private async need(m: Member, connection: number): Promise<Row> {
    const row = (await this.rows(m)).find((c) => c.id === connection);
    if (!row) throw new NotFoundException(problem('bankSync.noConnection'));
    return row;
  }

  private async choices(m: Member): Promise<BankChoice[]> {
    const who = await this.credentials(m);
    const known = this.known.get(who.appId);
    if (known && Date.now() - known.at < BANKS_FOR_MS) return known.banks;
    const banks = await this.asked(() => this.source.banks(who, COUNTRY));
    banks.sort((a, b) => a.name.localeCompare(b.name, 'pl'));
    this.known.set(who.appId, { at: Date.now(), banks });
    return banks;
  }

  private async credentials(m: Member): Promise<Credentials> {
    const row = await this.db.one<{ appId: string; secret: string }>(
      `SELECT app_id AS "appId", key_secret AS secret FROM bank_sync_keys WHERE ${personal('user_id', '$1')}`,
      [m.id],
    );
    if (!row) throw new NotFoundException(problem('bankSync.keyFirst'));
    return { appId: row.appId, privateKey: this.unsealed(row.secret) };
  }

  private unsealed(sealed: string): string {
    this.secrets.need();
    try {
      return this.secrets.open(sealed);
    } catch {
      // The secret key of the server has changed since.
      throw new BadRequestException(problem('bankSync.secretUnreadable'));
    }
  }

  private needReady(): void {
    if (!this.secrets.enabled) throw new BadRequestException(problem('bankSync.noServerKey'));
    if (!returnAddress().startsWith('https://'))
      throw new BadRequestException(problem('bankSync.httpsFirst'));
  }

  /** A question the person waits for: what went wrong becomes a sentence. */
  private async asked<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (e) {
      if (!(e instanceof BankSyncError)) throw e;
      this.log.warn(logLine`${e.code}`);
      throw new BadRequestException(problem(TEXTS[e.fault]));
    }
  }
}

export const returnAddress = () => `${publicUrl()}${RETURN_PATH}`;

const newName = (bank: string, number: string) =>
  [bank, number && `…${number.slice(-4)}`].filter(Boolean).join(' ').slice(0, 60);
