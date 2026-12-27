import { Module } from '@nestjs/common';
import { Db } from '../db/db.service.js';
import { sourceInUse } from './choice.js';
import { EodhdPrices } from './eodhd.js';
import { FxRates } from './fx.js';
import { IsinSymbols } from './isin-symbols.service.js';
import { PriceSync } from './price-sync.service.js';
import { PriceSource } from './source.js';
import {
  EurostatHicp,
  EurostatHousePrices,
  FxSource,
  HousePriceSource,
  InflationSource,
  MarketPrices,
  NbpRates,
  NoPrices,
  YahooPrices,
} from './sources.js';
import { PublicSharedRates, SharedRates } from './shared-rates.js';
import { FakeFx, FakeHousePrices, FakeInflation, FakePrices, FakeSharedRates } from './fake-sources.js';

/** For tests: `1` for invented sources, or the address of a pretended EODHD beside them. */
const pretended = process.env['FAKE_PRICES'];
const fake = !!pretended;

async function priceSource(db: Db): Promise<PriceSource> {
  const { source, key } = await sourceInUse(db);
  const bonds = fake ? new FakePrices() : undefined;
  if (source === 'off') return new MarketPrices(new NoPrices(), bonds);
  if (source === 'eodhd') return new MarketPrices(new EodhdPrices(key, fake ? pretended : undefined), bonds);
  return new MarketPrices(fake ? new FakePrices() : new YahooPrices(), bonds);
}

@Module({
  providers: [
    PriceSync,
    FxRates,
    IsinSymbols,
    { provide: PriceSource, inject: [Db], useFactory: priceSource },
    { provide: FxSource, useClass: fake ? FakeFx : NbpRates },
    { provide: InflationSource, useClass: fake ? FakeInflation : EurostatHicp },
    { provide: HousePriceSource, useClass: fake ? FakeHousePrices : EurostatHousePrices },
    { provide: SharedRates, useClass: fake ? FakeSharedRates : PublicSharedRates },
  ],
  exports: [PriceSync, PriceSource, InflationSource, FxRates, IsinSymbols],
})
export class PricesModule {}
