import { Module } from '@nestjs/common';
import { FxRates } from './fx.js';
import { PriceSync } from './price-sync.service.js';
import { EurostatHicp, FxSource, InflationSource, NbpRates, PriceSource, YahooPrices } from './sources.js';
import { FakeFx, FakeInflation, FakePrices } from './fake-sources.js';

const fake = process.env['FAKE_PRICES'] === '1';

@Module({
  providers: [
    PriceSync,
    FxRates,
    { provide: PriceSource, useClass: fake ? FakePrices : YahooPrices },
    { provide: FxSource, useClass: fake ? FakeFx : NbpRates },
    { provide: InflationSource, useClass: fake ? FakeInflation : EurostatHicp },
  ],
  exports: [PriceSync, PriceSource, InflationSource, FxRates],
})
export class PricesModule {}
