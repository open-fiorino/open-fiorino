import { Module } from '@nestjs/common';
import { BankModule } from '../bank/bank.module.js';
import { BusinessController } from './business.controller.js';
import { BusinessService } from './business.service.js';

@Module({ imports: [BankModule], controllers: [BusinessController], providers: [BusinessService] })
export class BusinessModule {}
