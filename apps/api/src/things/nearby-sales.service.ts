import { BadGatewayException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { today } from '../common/dates.js';
import { logLine } from '../common/log.js';
import { problem, says } from '../i18n/texts.js';
import { cleanSales, MIN_SALES, type PriceHint, priceHint, salesSince, squareAround } from './sales.js';
import { SalesRegister, salesRegisterOn } from './sales-register.js';
import { ThingsService } from './things.service.js';

export const NearbyBody = z.object({
  lat: z
    .number(says('things.markPlace'))
    .min(49, says('things.placeInPoland'))
    .max(55, says('things.placeInPoland')),
  lon: z
    .number(says('things.markPlace'))
    .min(14, says('things.placeInPoland'))
    .max(24.2, says('things.placeInPoland')),
  area: z
    .number(says('things.giveArea'))
    .min(10, says('things.areaRange'))
    .max(500, says('things.areaRange')),
  consent: z.literal(true, says('things.consentFirst')),
});
export type NearbyBody = z.infer<typeof NearbyBody>;

/** What the register says about flats like the person's; nothing of single sales. */
export interface NearbyAnswer {
  /** The side of the square asked last, in km. */
  km: number;
  /** Null with fewer than ten sales even in the larger square. */
  hint: PriceHint | null;
  /** Sales left after cleaning in the square asked last. */
  count: number;
  /** The day the register answered. */
  answeredOn: string;
}

/** Asks the public register of prices about flats sold near a point, only with a rounded square. */
@Injectable()
export class NearbySales {
  private readonly log = new Logger(NearbySales.name);

  constructor(
    private readonly register: SalesRegister,
    private readonly things: ThingsService,
  ) {}

  on(): { on: boolean } {
    return { on: salesRegisterOn() };
  }

  async ask(b: NearbyBody, day = today()): Promise<NearbyAnswer> {
    if (!salesRegisterOn()) throw new NotFoundException(problem('things.salesOff'));
    const index = await this.things.index();
    let km = 1;
    for (;;) {
      const rows = await this.read(km, b, day);
      const sales = cleanSales(rows, b.area, day);
      if (sales.length >= MIN_SALES || km === 2)
        return { km, hint: priceHint(sales, index, day), count: sales.length, answeredOn: day };
      km = 2;
    }
  }

  private async read(km: number, b: NearbyBody, day: string) {
    try {
      return await this.register.sales(squareAround(b, km), salesSince(day));
    } catch (e) {
      this.log.warn(logLine`register of prices: ${e}`);
      throw new BadGatewayException(problem('things.salesDown'));
    }
  }
}
