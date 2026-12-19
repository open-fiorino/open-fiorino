import { Module } from '@nestjs/common';
import { BillsModule } from '../bills/bills.module.js';
import { LayoutModule } from '../layout/layout.module.js';
import { RemindersController } from './reminders.controller.js';
import { RemindersService } from './reminders.service.js';

@Module({
  imports: [BillsModule, LayoutModule],
  controllers: [RemindersController],
  providers: [RemindersService],
})
export class RemindersModule {}
