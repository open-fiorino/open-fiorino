import { Module } from '@nestjs/common';
import { BankController } from './bank.controller.js';
import { BankService } from './bank.service.js';
import { CategoriesService } from './categories.service.js';
import { PrivacyController } from './privacy.controller.js';
import { PrivacyService } from './privacy.service.js';
import { PricesModule } from '../prices/prices.module.js';

@Module({
  imports: [PricesModule],
  controllers: [BankController, PrivacyController],
  providers: [BankService, CategoriesService, PrivacyService],
  exports: [BankService, CategoriesService, PrivacyService],
})
export class BankModule {}
