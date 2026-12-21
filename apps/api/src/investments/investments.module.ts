import { Module } from '@nestjs/common';
import { PricesModule } from '../prices/prices.module.js';
import { AlertsService } from './alerts.service.js';
import { BondRates } from './bond-rates.service.js';
import { BondTables, FakeBondTables, PublicBondTables } from './bond-tables.js';
import { DividendsService } from './dividends.service.js';
import { GoalService } from './goal.service.js';
import { InvestmentsController } from './investments.controller.js';
import { InvestmentsService } from './investments.service.js';
import { MixService } from './mix.service.js';
import { PayoutsService } from './payouts.service.js';
import { PositionsService } from './positions.service.js';
import { ShareService } from './share.service.js';
import { TypedPrices } from './typed-prices.service.js';
import { TradesService } from './trades.service.js';

@Module({
  imports: [PricesModule],
  controllers: [InvestmentsController],
  providers: [
    BondRates,
    {
      provide: BondTables,
      useFactory: () => (process.env['FAKE_PRICES'] ? new FakeBondTables() : new PublicBondTables()),
    },
    InvestmentsService,
    AlertsService,
    DividendsService,
    GoalService,
    TradesService,
    TypedPrices,
    MixService,
    PayoutsService,
    PositionsService,
    ShareService,
  ],
  exports: [AlertsService, InvestmentsService, TradesService],
})
export class InvestmentsModule {}
