import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BankModule } from '../bank/bank.module.js';
import { MailModule } from '../mail/mail.module.js';
import { BankSyncController } from './bank-sync.controller.js';
import { BankSyncService } from './bank-sync.service.js';
import { EnableBanking } from './enable-banking.js';
import { BankSource } from './source.js';

/** Off without `OPENFIORINO_SECRET_KEY`, and until a person gives a key of their own. `FAKE_BANKS`: a pretended provider, for tests. */
@Module({
  imports: [AuthModule, BankModule, MailModule],
  controllers: [BankSyncController],
  providers: [
    BankSyncService,
    { provide: BankSource, useFactory: () => new EnableBanking(process.env['FAKE_BANKS'] || undefined) },
  ],
})
export class BankSyncModule {}
