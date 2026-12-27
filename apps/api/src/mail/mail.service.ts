import {
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { z } from 'zod';
import { BankService } from '../bank/bank.service.js';
import { Imports, mayImport, type Member, personal } from '../common/access.js';
import { Lists, type ListQuery, type ListSpec, filter } from '../common/list.js';
import { Db } from '../db/db.service.js';
import { ImportsService } from '../imports/imports.service.js';
import { BlockedAddressError, type Resolver, resolveTarget } from './address.js';
import {
  BATCH,
  FIRST_CHECK_DAYS,
  type FileKind,
  type FileOutcome,
  fileKind,
  importedDetail,
  LIMITS,
  type MessageStatus,
  normalizeSenders,
  screenFiles,
  screenHead,
  senderMatches,
  summarize,
} from './engine.js';
import { MailError, type MailFolder, MailSource } from './imap.js';
import { type Attachment, parseHead, parseMail } from './mime.js';
import { CONFIRMATIONS } from '../imports/adapters/index.js';
import { PDF_LIMITS, readPdf } from '../reading/pdf.js';
import { Secrets } from './secrets.js';
import { addDays, today } from '../common/dates.js';
import { logLine } from '../common/log.js';
import { chooseLanguage, inLanguage, problem, tr, says } from '../i18n/texts.js';
import type { User } from '../auth/auth.service.js';

const STATUSES = [
  'imported',
  'duplicate',
  'password',
  'unrecognized',
  'skipped',
  'rejected',
  'failed',
] as const;

export const MESSAGES: ListSpec = {
  select: `m.id, m.sender, m.subject, m.sent_at AS "sentAt", m.status, m.reason, m.attachments,
           m.created_at AS "createdAt"`,
  from: 'mail_messages m JOIN mailboxes b ON b.id = m.mailbox_id',
  scope: (s) => s.member('b.user_id'),
  key: 'm.id',
  sort: { received: 'coalesce(m.sent_at, m.created_at)', sender: 'lower(m.sender)', status: 'm.status' },
  defaultSort: '-received',
  search: ['m.subject', 'm.sender'],
  filters: { status: filter.oneOf('m.status', STATUSES) },
};

const host = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(253)
  .regex(/^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)$/, says('mail.giveServer'));
const senders = z
  .array(
    z
      .string()
      .trim()
      .toLowerCase()
      .max(200)
      .regex(/^@?[^\s@]*@?[a-z0-9.-]+\.[a-z]{2,}$/, says('mail.giveSender')),
  )
  .max(50)
  .transform(normalizeSenders)
  .refine((l) => l.length > 0, says('mail.giveSenders'));

export const Login = z.object({
  host,
  port: z.coerce.number().int().min(1).max(65535),
  tls: z.boolean().default(true),
  username: z.string().trim().min(1).max(200),
  password: z.string().max(500).optional(),
  folder: z.string().trim().min(1).max(200).default('INBOX'),
});
export const Mailbox = Login.extend({ senders });
export const NewPassword = z.object({
  name: z.string().trim().min(1, says('mail.givePasswordName')).max(60),
  sender: z.string().trim().toLowerCase().max(200).default(''),
  password: z.string().min(1, says('mail.givePassword')).max(500),
});
export const PasswordPatch = NewPassword.partial();

interface Box {
  id: number;
  userId: number;
  host: string;
  port: number;
  tls: boolean;
  username: string;
  secret: string;
  folder: string;
  senders: string[];
  uidValidity: number | null;
  lastUid: number;
  checkedAt: Date | null;
}

const BOX = `b.id, b.user_id AS "userId", b.host, b.port, b.tls, b.username, b.password_secret AS secret,
             b.folder, b.senders, b.uid_validity AS "uidValidity", b.last_uid AS "lastUid", b.checked_at AS "checkedAt"`;

/** Settings from the server's environment. */
export class MailSettings {
  constructor(
    readonly allow: { host: string; port: number | null }[],
    readonly everyMinutes: number,
    readonly resolve?: Resolver,
  ) {}
}

@Injectable()
export class MailService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Mail');
  private readonly running = new Map<number, Promise<{ fetched: number; imported: number }>>();
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly db: Db,
    private readonly lists: Lists,
    private readonly secrets: Secrets,
    private readonly source: MailSource,
    private readonly settings: MailSettings,
    private readonly imports: ImportsService,
    private readonly bank: BankService,
  ) {}

  onApplicationBootstrap() {
    if (this.settings.everyMinutes > 0 && this.secrets.enabled) {
      this.timer = setInterval(() => void this.checkAll(), this.settings.everyMinutes * 60_000);
    }
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async status(m: Member) {
    const [box] = await this.db.query<{
      host: string;
      port: number;
      tls: boolean;
      username: string;
      folder: string;
      senders: string[];
      checkedAt: Date | null;
      lastError: string | null;
    }>(
      `SELECT host, port, tls, username, folder, senders, checked_at AS "checkedAt", last_error AS "lastError"
       FROM mailboxes WHERE ${personal('user_id', '$1')}`,
      [m.id],
    );
    return {
      enabled: this.secrets.enabled,
      limits: {
        maxMessageMb: LIMITS.maxMessageBytes / 1024 / 1024,
        maxAttachmentMb: LIMITS.maxAttachmentBytes / 1024 / 1024,
        maxAttachments: LIMITS.maxAttachments,
      },
      mailbox: box ?? null,
    };
  }

  /** Logs in and opens the folder read-only; nothing is saved. */
  @Imports()
  async test(m: Member, input: z.infer<typeof Login>) {
    const folder = await this.open(await this.loginFor(m, input), input.folder);
    const messages = folder.exists;
    await folder.close();
    return { messages };
  }

  @Imports()
  async save(m: Member, input: z.infer<typeof Mailbox>) {
    this.secrets.need();
    const login = await this.loginFor(m, input);
    const folder = await this.open(login, input.folder);
    await folder.close();
    await this.db.query(
      `INSERT INTO mailboxes (user_id, host, port, tls, username, password_secret, folder, senders)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (user_id) DO UPDATE SET
         host = excluded.host, port = excluded.port, tls = excluded.tls, username = excluded.username,
         password_secret = excluded.password_secret, folder = excluded.folder, senders = excluded.senders,
         uid_validity = CASE WHEN (mailboxes.host, mailboxes.username, mailboxes.folder)
                                  = (excluded.host, excluded.username, excluded.folder)
                             THEN mailboxes.uid_validity END,
         last_error = NULL`,
      [
        m.id,
        input.host,
        input.port,
        input.tls,
        input.username,
        this.secrets.seal(login.password),
        input.folder,
        input.senders,
      ],
    );
    return (await this.status(m)).mailbox;
  }

  @Imports()
  async remove(m: Member): Promise<void> {
    await this.db.query(`DELETE FROM mailboxes WHERE ${personal('user_id', '$1')}`, [m.id]);
  }

  messages(m: Member, query: ListQuery) {
    return this.lists.page<{
      id: number;
      sender: string;
      subject: string;
      sentAt: Date | null;
      status: MessageStatus;
      reason: string;
      attachments: { name: string; kind: FileKind; status: string }[];
      createdAt: Date;
    }>(MESSAGES, m, query);
  }

  /** Checks the person's mailbox now; a check already running is awaited instead. */
  @Imports()
  async check(m: Member) {
    this.secrets.need();
    const [box] = await this.db.query<Box>(
      `SELECT ${BOX} FROM mailboxes b WHERE ${personal('b.user_id', '$1')}`,
      [m.id],
    );
    if (!box) throw new NotFoundException(problem('mail.connectFirst'));
    const result = await this.run(box, m);
    const [after] = await this.db.query<{ lastError: string | null }>(
      'SELECT last_error AS "lastError" FROM mailboxes WHERE id = $1',
      [box.id],
    );
    if (after?.lastError) throw new BadRequestException(after.lastError);
    return result;
  }

  async passwords(m: Member) {
    return this.db.query<{ id: number; name: string; sender: string; updatedAt: Date }>(
      `SELECT id, name, sender, updated_at AS "updatedAt" FROM pdf_passwords
       WHERE ${personal('user_id', '$1')} ORDER BY name`,
      [m.id],
    );
  }

  @Imports()
  async addPassword(m: Member, input: z.infer<typeof NewPassword>) {
    const sealed = this.secrets.seal(input.password);
    const [row] = await this.db.query<{ id: number }>(
      `INSERT INTO pdf_passwords (user_id, name, sender, password_secret) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, name) DO NOTHING RETURNING id`,
      [m.id, input.name, input.sender.replace(/^@/, ''), sealed],
    );
    if (!row)
      throw new BadRequestException({
        message: tr('mail.passwordNameTaken'),
        fields: { name: tr('mail.passwordNameTaken') },
      });
    void this.retryLater(m);
    return row;
  }

  @Imports()
  async updatePassword(m: Member, id: number, input: z.infer<typeof PasswordPatch>) {
    const sealed = input.password ? this.secrets.seal(input.password) : null;
    const rows = await this.db
      .query(
        `UPDATE pdf_passwords SET name = coalesce($3, name), sender = coalesce($4, sender),
              password_secret = coalesce($5, password_secret), updated_at = now()
       WHERE id = $1 AND ${personal('user_id', '$2')} RETURNING id`,
        [id, m.id, input.name ?? null, input.sender?.replace(/^@/, '') ?? null, sealed],
      )
      .catch((e: { code?: string }) => {
        if (e.code === '23505')
          throw new BadRequestException({
            message: tr('mail.passwordNameTaken'),
            fields: { name: tr('mail.passwordNameTaken') },
          });
        throw e;
      });
    if (!rows.length) throw new NotFoundException(problem('mail.noPassword'));
    if (sealed) void this.retryLater(m);
  }

  @Imports()
  async removePassword(m: Member, id: number): Promise<void> {
    const rows = await this.db.query(
      `DELETE FROM pdf_passwords WHERE id = $1 AND ${personal('user_id', '$2')} RETURNING id`,
      [id, m.id],
    );
    if (!rows.length) throw new NotFoundException(problem('mail.noPassword'));
  }

  /** Every mailbox, one after another; for the timer. */
  async checkAll() {
    const boxes = await this.db.query<
      Box & { householdId: number; role: Member['role'] } & Pick<User, 'language' | 'lastLanguage'>
    >(
      `SELECT ${BOX}, u.household_id AS "householdId", u.role, u.language, u.last_language AS "lastLanguage"
       FROM mailboxes b JOIN users u ON u.id = b.user_id WHERE u.disabled_at IS NULL ORDER BY b.id`,
    );
    for (const b of boxes) {
      await inLanguage(chooseLanguage(b.language, b.lastLanguage), () =>
        this.run(b, { id: b.userId, householdId: b.householdId, role: b.role }),
      ).catch((e) => this.log.error(logLine`${e instanceof Error ? e : 'check failed'}`));
    }
  }

  /** After a new password: messages waiting for one get another try. */
  private async retryLater(m: Member) {
    const [box] = await this.db.query<Box>(
      `SELECT ${BOX} FROM mailboxes b WHERE ${personal('b.user_id', '$1')}
       AND EXISTS (SELECT 1 FROM mail_messages x WHERE x.mailbox_id = b.id AND x.status = 'password')`,
      [m.id],
    );
    if (box) await this.run(box, m).catch(() => undefined);
  }

  private run(box: Box, m: Member) {
    const busy = this.running.get(box.id);
    if (busy) return busy;
    const p = this.pass(box, m).finally(() => this.running.delete(box.id));
    this.running.set(box.id, p);
    return p;
  }

  /** Asked again before every mail: access may be withdrawn while a check waits or runs. */
  private async hasAccess(m: Member): Promise<boolean> {
    return !!(await this.db.one('SELECT 1 FROM users WHERE id = $1 AND disabled_at IS NULL', [m.id]));
  }

  private async pass(box: Box, m: Member) {
    let folder: MailFolder | null = null;
    let fetched = 0;
    let imported = 0;
    try {
      if (!(await this.hasAccess(m))) return { fetched, imported };
      if (!mayImport(m)) {
        throw new MailError(tr('mail.viewerNotChecked'));
      }
      const password = this.openSecret(box.secret);
      folder = await this.open(await this.target(box, password), box.folder);
      const sameFolder = box.uidValidity === folder.uidValidity;
      const after = sameFolder ? box.lastUid : 0;
      const since =
        box.checkedAt && !sameFolder
          ? box.checkedAt.toISOString().slice(0, 10)
          : addDays(today(), -FIRST_CHECK_DAYS);
      const uids = (await folder.search(after, since)).slice(0, BATCH);
      const known = new Set(
        (
          await this.db.query<{ uid: number }>(
            'SELECT uid FROM mail_messages WHERE mailbox_id = $1 AND uid_validity = $2 AND uid = ANY($3::bigint[])',
            [box.id, folder.uidValidity, uids],
          )
        ).map((r) => r.uid),
      );
      const heads = (await folder.heads(uids.filter((u) => !known.has(u)))).sort((a, b) => a.uid - b.uid);
      for (const head of heads) {
        if (!(await this.hasAccess(m))) return { fetched, imported };
        const h = parseHead(head.header);
        const done = await this.handle(box, m, folder, head.uid, h.from, h.messageId, head.size);
        await this.db.query(
          `INSERT INTO mail_messages (mailbox_id, uid_validity, uid, message_id, sender, subject, sent_at,
                                      status, reason, attachments)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT DO NOTHING`,
          [
            box.id,
            folder.uidValidity,
            head.uid,
            h.messageId,
            h.from,
            h.subject,
            h.date,
            done.status,
            done.reason,
            JSON.stringify(done.attachments),
          ],
        );
        fetched++;
        if (done.status === 'imported') imported++;
      }
      const waiting = await this.db.query<{ id: number; uid: number; sender: string; messageId: string }>(
        `SELECT id, uid, sender, message_id AS "messageId" FROM mail_messages
         WHERE mailbox_id = $1 AND uid_validity = $2 AND status = 'password' ORDER BY uid LIMIT $3`,
        [box.id, folder.uidValidity, BATCH],
      );
      for (const w of waiting) {
        if (!(await this.hasAccess(m))) return { fetched, imported };
        const done = await this.handle(box, m, folder, w.uid, w.sender, '', 0);
        await this.db.query(
          `UPDATE mail_messages SET status = $2, reason = $3, attachments = $4, updated_at = now() WHERE id = $1`,
          [w.id, done.status, done.reason, JSON.stringify(done.attachments)],
        );
        if (done.status === 'imported') imported++;
      }
      const last = Math.max(after, ...uids);
      await this.db.query(
        `UPDATE mailboxes SET uid_validity = $2, last_uid = $3, checked_at = now(), last_error = NULL WHERE id = $1`,
        [box.id, folder.uidValidity, last],
      );
    } catch (e) {
      const known = e instanceof MailError || e instanceof HttpException;
      const said = known ? e.message : tr('mail.checkFailed');
      if (!known) this.log.error(logLine`mailbox ${box.id}: ${e instanceof Error ? e.name : 'error'}`);
      await this.db.query('UPDATE mailboxes SET checked_at = now(), last_error = $2 WHERE id = $1', [
        box.id,
        said,
      ]);
    } finally {
      await folder?.close();
    }
    return { fetched, imported };
  }

  private async handle(
    box: Box,
    m: Member,
    folder: MailFolder,
    uid: number,
    sender: string,
    messageId: string,
    size: number,
  ): Promise<{
    status: MessageStatus;
    reason: string;
    attachments: { name: string; kind: FileKind; status: string }[];
  }> {
    const refused = screenHead(sender, size, box.senders);
    if (refused) return { status: 'rejected', reason: refused, attachments: [] };
    if (messageId) {
      const [twin] = await this.db.query(
        `SELECT 1 FROM mail_messages WHERE mailbox_id = $1 AND message_id = $2
         AND status IN ('imported', 'duplicate')`,
        [box.id, messageId],
      );
      if (twin) return { status: 'duplicate', reason: tr('mail.alreadyReceived'), attachments: [] };
    }
    const raw = await folder.body(uid);
    if (!raw) return { status: 'failed', reason: tr('mail.noBody'), attachments: [] };
    if (raw.length > LIMITS.maxMessageBytes)
      return { status: 'rejected', reason: screenHead(sender, raw.length, box.senders)!, attachments: [] };
    const mail = parseMail(raw);
    const files = mail.attachments.flatMap((a) => {
      const kind = fileKind(a.name, a.type);
      return kind ? [{ ...a, kind }] : [];
    });
    const tooMuch = screenFiles(files.map((f) => ({ name: f.name, size: f.data.length })));
    if (tooMuch) return { status: 'rejected', reason: tooMuch, attachments: [] };
    const outcomes: FileOutcome[] = [];
    for (const f of files) outcomes.push(await this.importFile(m, sender, f));
    const sum = summarize(outcomes, mail.attachments.length - files.length);
    return {
      ...sum,
      attachments: outcomes.map((o) => ({ name: o.name, kind: o.kind, status: o.status })),
    };
  }

  private async importFile(
    m: Member,
    sender: string,
    f: Attachment & { kind: FileKind },
  ): Promise<FileOutcome> {
    const out = (status: FileOutcome['status'], detail: string): FileOutcome => ({
      name: f.name,
      kind: f.kind,
      status,
      detail,
    });
    const saved = (r: { rowsNew: number; rowsDup: number }) =>
      out(r.rowsNew ? 'imported' : 'duplicate', importedDetail(f.name, r.rowsNew, r.rowsDup));
    const file = { name: f.name, data: new Uint8Array(f.data) };
    try {
      const brokerFile = async () => {
        const r = await this.imports.importFile(m, file);
        if (r.needs) throw new BadRequestException(r.message);
        return saved(r);
      };
      if (f.kind === 'xlsx') return await brokerFile();
      if (f.kind === 'mt940') return saved(await this.bank.import(m, file, {}));
      if (f.kind === 'csv') {
        try {
          return saved(await this.bank.import(m, file, {}));
        } catch (e) {
          if (!(e instanceof BadRequestException)) throw e;
          try {
            return await brokerFile();
          } catch (e2) {
            if (!(e2 instanceof BadRequestException)) throw e2;
            return out('unrecognized', tr('mail.layoutUnknown', { name: f.name }));
          }
        }
      }
      const pdf = await readPdf(f.data, await this.pdfPasswords(m, sender));
      if (pdf.kind === 'locked') {
        return out(
          'password',
          pdf.tried
            ? tr('mail.noPasswordFits', { name: f.name })
            : tr('mail.noPasswordForSender', { name: f.name }),
        );
      }
      if (pdf.kind === 'too-big' || pdf.kind === 'too-slow') {
        const limit =
          pdf.kind === 'too-big'
            ? tr('mail.pdfMemory', { size: PDF_LIMITS.memoryBytes / 1024 / 1024 })
            : tr('mail.pdfTime', { seconds: PDF_LIMITS.ms / 1000 });
        return out('failed', tr('mail.pdfRefused', { name: f.name, limit }));
      }
      const text = pdf.kind === 'text' ? pdf.text : '';
      for (const known of CONFIRMATIONS) {
        const parsed = text ? known.read(text) : null;
        if (!parsed) continue;
        return saved(
          await this.imports.importParsed(m, f.name, parsed, {
            adapter: known.adapter,
            broker: known.broker,
            source: 'mail',
          }),
        );
      }
      return out('unrecognized', tr('mail.pdfUnknown', { name: f.name }));
    } catch (e) {
      if (e instanceof HttpException || e instanceof MailError)
        return out('failed', `${f.name}: ${e.message}`);
      this.log.error(logLine`attachment: ${e instanceof Error ? e.name : 'error'}`);
      return out('failed', tr('mail.notSaved', { name: f.name }));
    }
  }

  private async pdfPasswords(m: Member, sender: string): Promise<string[]> {
    const rows = await this.db.query<{ sender: string; secret: string }>(
      `SELECT sender, password_secret AS secret FROM pdf_passwords WHERE ${personal('user_id', '$1')}
       ORDER BY sender = '', updated_at DESC`,
      [m.id],
    );
    return rows
      .filter((r) => !r.sender || senderMatches(sender, r.sender))
      .map((r) => this.openSecret(r.secret));
  }

  /** A sealed secret; a key changed since it was sealed asks for it to be typed again. */
  private openSecret(sealed: string): string {
    this.secrets.need();
    try {
      return this.secrets.open(sealed);
    } catch {
      throw new MailError(tr('mail.secretUnreadable'));
    }
  }

  /** The login to try: the password typed now, else the stored one. */
  private async loginFor(m: Member, input: z.infer<typeof Login>) {
    let password = input.password;
    if (!password) {
      const [box] = await this.db.query<{ secret: string }>(
        `SELECT password_secret AS secret FROM mailboxes WHERE ${personal('user_id', '$1')}`,
        [m.id],
      );
      if (!box)
        throw new BadRequestException({
          message: tr('mail.giveMailboxPassword'),
          fields: { password: tr('mail.giveMailboxPassword') },
        });
      try {
        password = this.openSecret(box.secret);
      } catch (e) {
        throw e instanceof MailError ? new BadRequestException(e.message) : e;
      }
    }
    return this.target(input, password);
  }

  private async target(b: { host: string; port: number; tls: boolean; username: string }, password: string) {
    try {
      const { address } = await resolveTarget(b.host, b.port, this.settings.allow, this.settings.resolve);
      return { host: b.host, address, port: b.port, tls: b.tls, username: b.username, password };
    } catch (e) {
      if (e instanceof BlockedAddressError)
        throw new BadRequestException({ message: e.message, fields: { host: e.message } });
      throw new BadRequestException({
        message: tr('mail.unknownServer'),
        fields: { host: tr('mail.unknownServer') },
      });
    }
  }

  private async open(login: Awaited<ReturnType<MailService['target']>>, folder: string) {
    try {
      return await this.source.open(login, folder);
    } catch (e) {
      if (e instanceof MailError) throw new BadRequestException(e.message);
      throw e;
    }
  }
}
