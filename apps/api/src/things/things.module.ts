import { Module } from '@nestjs/common';
import { NearbySales } from './nearby-sales.service.js';
import { FakeSalesRegister, GeoportalSales, SalesRegister } from './sales-register.js';
import { ThingsController } from './things.controller.js';
import { ThingsService } from './things.service.js';

@Module({
  controllers: [ThingsController],
  providers: [
    ThingsService,
    NearbySales,
    {
      provide: SalesRegister,
      useFactory: () => (process.env['FAKE_PRICES'] ? new FakeSalesRegister() : new GeoportalSales()),
    },
  ],
  exports: [ThingsService],
})
export class ThingsModule {}
