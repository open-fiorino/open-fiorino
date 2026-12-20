import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { EnvelopesModule } from '../envelopes/envelopes.module.js';
import { InvestmentsModule } from '../investments/investments.module.js';
import { LayoutModule } from '../layout/layout.module.js';
import { LoansModule } from '../loans/loans.module.js';
import { PricesModule } from '../prices/prices.module.js';
import { TaxModule } from '../tax/tax.module.js';
import { BadgesController } from './badges.controller.js';
import { BadgesService } from './badges.service.js';
import { DeedsModule } from './deeds.js';
import { BadgeFacts } from './facts.service.js';
import { ProfileController, PublicController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

@Module({
  imports: [
    AuthModule,
    DeedsModule,
    EnvelopesModule,
    InvestmentsModule,
    LayoutModule,
    LoansModule,
    PricesModule,
    TaxModule,
  ],
  controllers: [BadgesController, ProfileController, PublicController],
  providers: [BadgesService, BadgeFacts, ProfileService],
  exports: [BadgesService],
})
export class BadgesModule {}
