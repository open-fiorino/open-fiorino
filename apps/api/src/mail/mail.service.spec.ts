import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { BankService } from '../bank/bank.service.js';
import type { Lists } from '../common/list.js';
import type { Db } from '../db/db.service.js';
import type { ImportsService } from '../imports/imports.service.js';
import { MailSource } from './imap.js';
import { MailService, MailSettings } from './mail.service.js';
import { SecretBox, type Secrets } from './secrets.js';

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
      /BILANS_SECRET_KEY/,
    );
    await expect(s.updatePassword(ola, 1, { password: 'x' })).rejects.toThrow(/BILANS_SECRET_KEY/);
    await expect(s.check(ola)).rejects.toThrow(/BILANS_SECRET_KEY/);
  });
});
