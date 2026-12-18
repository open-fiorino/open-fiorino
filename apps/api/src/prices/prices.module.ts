import { Module } from '@nestjs/common';
import { PriceSync } from './price-sync.service.js';
import { FxSource, NbpRates, PriceSource, YahooPrices } from './sources.js';
import { FakeFx, FakePrices } from './fake-sources.js';

const fake = process.env['FAKE_PRICES'] === '1';

@Module({
  providers: [
    PriceSync,
    { provide: PriceSource, useClass: fake ? FakePrices : YahooPrices },
    { provide: FxSource, useClass: fake ? FakeFx : NbpRates },
  ],
  exports: [PriceSync, PriceSource],
})
export class PricesModule {}
