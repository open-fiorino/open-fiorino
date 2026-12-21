import { Module } from '@nestjs/common';
import { BankModule } from '../bank/bank.module.js';
import { BillsModule } from '../bills/bills.module.js';
import { JarsModule } from '../savings/jars.module.js';
import { EnvelopesController } from './envelopes.controller.js';
import { EnvelopesService } from './envelopes.service.js';
import { JoiningService } from './joining.service.js';
import { ShopsService } from './shops.service.js';

@Module({
  imports: [BankModule, BillsModule, JarsModule],
  controllers: [EnvelopesController],
  providers: [EnvelopesService, JoiningService, ShopsService],
  exports: [EnvelopesService, JoiningService],
})
export class EnvelopesModule {}
