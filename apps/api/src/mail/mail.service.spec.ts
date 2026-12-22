import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { BankService } from '../bank/bank.service.js';
import type { Lists } from '../common/list.js';
import type { Db } from '../db/db.service.js';
import type { ImportsService } from '../imports/imports.service.js';
import { MailSource } from './imap.js';
import { MailService, MailSettings } from './mail.service.js';
import { SecretBox, type Secrets } from './secrets.js';
import { tr } from '../i18n/texts.js';

const untouched = new Proxy({}, { get: () => () => Promise.reject(new Error('must not be called')) });

class NoSource extends MailSource {
  open(): never {
    throw new Error('must not connect');
  }
}

const service = () =>
  new MailService(
    untouched as Db,
    untouched as Lists,
    new SecretBox(null) as Secrets,
    new NoSource(),
    new MailSettings([], 0),
    untouched as ImportsService,
    untouched as BankService,
  );
const ola = { id: 1, householdId: 1, role: 'owner' as const };

describe('MailService without a key', () => {
  it('saves no mailbox and no password, and checks nothing', async () => {
    const s = service();
    const box = {
      host: 'imap.example.com',
      port: 993,
      tls: true,
      username: 'ola',
      password: 'x',
      folder: 'INBOX',
      senders: ['xtb.com'],
    };
    await expect(s.save(ola, box)).rejects.toThrow(ServiceUnavailableException);
    await expect(s.addPassword(ola, { name: 'XTB', sender: '', password: 'x' })).rejects.toThrow(
      /OPENFIORINO_SECRET_KEY/,
    );
    await expect(s.updatePassword(ola, 1, { password: 'x' })).rejects.toThrow(/OPENFIORINO_SECRET_KEY/);
    await expect(s.check(ola)).rejects.toThrow(/OPENFIORINO_SECRET_KEY/);
  });
});

describe('MailService logs', () => {
  it('never writes the mailbox password to the log', async () => {
    const logged: string[] = [];
    const spies = (['log', 'error', 'warn', 'debug', 'verbose'] as const).map((level) =>
      vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
        logged.push(args.map(String).join(' '));
      }),
    );
    const box = new SecretBox('test-only-key-0123456789abcdef0123456789');
    const row = {
      id: 1,
      userId: 1,
      host: 'imap.example.com',
      port: 993,
      tls: true,
      username: 'ola',
      secret: box.seal('haslo-aplikacji'),
      folder: 'INBOX',
      senders: ['xtb.com'],
      uidValidity: null,
      lastUid: 0,
      checkedAt: null,
    };
    const saved: unknown[][] = [];
    const db = {
      query: (sql: string, params: unknown[]) => {
        saved.push(params);
        if (sql.includes('FROM mailboxes b')) return Promise.resolve([row]);
        if (sql.includes('last_error AS')) return Promise.resolve([{ lastError: saved.at(-2)?.[1] }]);
        return Promise.resolve([]);
      },
    };
    class Leaky extends MailSource {
      open(login: { password: string }): never {
        throw new Error(`refused ${login.password}`);
      }
    }
    const s = new MailService(
      db as unknown as Db,
      untouched as Lists,
      box as Secrets,
      new Leaky(),
      new MailSettings([], 0, async () => ['93.184.216.34']),
      untouched as ImportsService,
      untouched as BankService,
    );
    await expect(s.check(ola)).rejects.toThrow(/Spróbuj później/);
    for (const spy of spies) spy.mockRestore();
    expect(logged.length).toBeGreaterThan(0);
    expect([...logged, JSON.stringify(saved.slice(1))].join(' ')).not.toContain('haslo-aplikacji');
  });
});

describe('MailService in the background', () => {
  it('checks each mailbox in the language its owner chose, else the one they last used', async () => {
    const owners = [
      { language: 'en', lastLanguage: null },
      { language: 'auto', lastLanguage: 'en' },
      { language: 'auto', lastLanguage: null },
      { language: 'pl', lastLanguage: 'en' },
    ];
    const db = { query: () => Promise.resolve(owners.map((o, i) => ({ ...o, id: i, userId: i }))) };
    const s = new MailService(
      db as unknown as Db,
      untouched as Lists,
      new SecretBox(null) as Secrets,
      new NoSource(),
      new MailSettings([], 0),
      untouched as ImportsService,
      untouched as BankService,
    );
    const seen: string[] = [];
    Object.assign(s, { run: () => Promise.resolve(seen.push(tr('common.noLoan'))) });
    await s.checkAll();
    expect(seen).toEqual([
      'There is no such loan.',
      'There is no such loan.',
      'Nie ma takiego kredytu.',
      'Nie ma takiego kredytu.',
    ]);
  });
});
