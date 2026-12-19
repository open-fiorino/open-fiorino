import { Module } from '@nestjs/common';
import { InvestmentsModule } from '../investments/investments.module.js';
import { ReliefService } from './relief.service.js';
import { TaxController } from './tax.controller.js';
import { TaxService } from './tax.service.js';

@Module({
  imports: [InvestmentsModule],
  controllers: [TaxController],
  providers: [TaxService, ReliefService],
})
export class TaxModule {}
