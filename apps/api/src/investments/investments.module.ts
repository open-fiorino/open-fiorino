import { Module } from '@nestjs/common';
import { PricesModule } from '../prices/prices.module.js';
import { InvestmentsController } from './investments.controller.js';
import { InvestmentsService } from './investments.service.js';
import { MixService } from './mix.service.js';
import { PositionsService } from './positions.service.js';
import { TradesService } from './trades.service.js';

@Module({
  imports: [PricesModule],
  controllers: [InvestmentsController],
  providers: [InvestmentsService, TradesService, MixService, PositionsService],
  exports: [InvestmentsService, TradesService],
})
export class InvestmentsModule {}
