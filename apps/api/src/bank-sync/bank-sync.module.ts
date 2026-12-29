import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BankModule } from '../bank/bank.module.js';
import { LayoutModule } from '../layout/layout.module.js';
import { MailModule } from '../mail/mail.module.js';
import { BankSyncController } from './bank-sync.controller.js';
import { BankSyncService, BankSyncSettings } from './bank-sync.service.js';
import { EnableBanking } from './enable-banking.js';
import { BankSource } from './source.js';

const pretended = process.env['FAKE_BANKS'] || undefined;

/** Off without `OPENFIORINO_SECRET_KEY`, and until a person gives a key of their own. `FAKE_BANKS`: a pretended provider, for tests. */
@Module({
  imports: [AuthModule, BankModule, LayoutModule, MailModule],
  controllers: [BankSyncController],
  providers: [
    BankSyncService,
    { provide: BankSource, useFactory: () => new EnableBanking(pretended) },
    // A quarter of an hour late does not matter for a daily fetch; a test does not wait that long.
    { provide: BankSyncSettings, useValue: new BankSyncSettings(pretended ? 500 : 15 * 60_000) },
  ],
})
export class BankSyncModule {}
