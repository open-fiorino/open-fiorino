import { Module } from '@nestjs/common';
import { BankModule } from '../bank/bank.module.js';
import { ImportsModule } from '../imports/imports.module.js';
import { parseAllowList } from './address.js';
import { ImapSource, MailSource } from './imap.js';
import { MailController } from './mail.controller.js';
import { MailService, MailSettings } from './mail.service.js';
import { Secrets } from './secrets.js';

const env = process.env;
const minutes = Number(env['MAIL_CHECK_MINUTES'] ?? 30);

/** Off without `OPENFIORINO_SECRET_KEY`; addresses inside the server's network only with `MAIL_ALLOW_INTERNAL`. */
@Module({
  imports: [ImportsModule, BankModule],
  controllers: [MailController],
  providers: [
    MailService,
    Secrets,
    { provide: MailSource, useClass: ImapSource },
    {
      provide: MailSettings,
      useValue: new MailSettings(
        parseAllowList(env['MAIL_ALLOW_INTERNAL']),
        Number.isFinite(minutes) && minutes >= 0 ? minutes : 30,
      ),
    },
  ],
  exports: [Secrets],
})
export class MailModule {}
