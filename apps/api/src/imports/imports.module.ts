import { Module } from '@nestjs/common';
import { PricesModule } from '../prices/prices.module.js';
import { ImportsController } from './imports.controller.js';
import { ImportsService } from './imports.service.js';

@Module({ imports: [PricesModule], controllers: [ImportsController], providers: [ImportsService] })
export class ImportsModule {}
