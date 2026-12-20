import { Module } from '@nestjs/common';
import { FxRates } from './fx.js';
import { IsinSymbols } from './isin-symbols.service.js';
import { PriceSync } from './price-sync.service.js';
import { EurostatHicp, FxSource, InflationSource, MarketPrices, NbpRates, PriceSource } from './sources.js';
import { PublicSharedRates, SharedRates } from './shared-rates.js';
import { FakeFx, FakeInflation, FakePrices, FakeSharedRates } from './fake-sources.js';

const fake = process.env['FAKE_PRICES'] === '1';

@Module({
  providers: [
    PriceSync,
    FxRates,
    IsinSymbols,
    { provide: PriceSource, useClass: fake ? FakePrices : MarketPrices },
    { provide: FxSource, useClass: fake ? FakeFx : NbpRates },
    { provide: InflationSource, useClass: fake ? FakeInflation : EurostatHicp },
    { provide: SharedRates, useClass: fake ? FakeSharedRates : PublicSharedRates },
  ],
  exports: [PriceSync, PriceSource, InflationSource, FxRates, IsinSymbols],
})
export class PricesModule {}
