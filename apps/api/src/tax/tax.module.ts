import { Module } from '@nestjs/common';
import { InvestmentsModule } from '../investments/investments.module.js';
import { PricesModule } from '../prices/prices.module.js';
import { ReliefService } from './relief.service.js';
import { TaxController } from './tax.controller.js';
import { TaxService } from './tax.service.js';

@Module({
  imports: [InvestmentsModule, PricesModule],
  controllers: [TaxController],
  providers: [TaxService, ReliefService],
  exports: [ReliefService],
})
export class TaxModule {}
