import { BadGatewayException, Logger, NotFoundException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NearbySales } from './nearby-sales.service.js';
import type { RegisterSale, Square } from './sales.js';
import { SalesRegister } from './sales-register.js';
import type { ThingsService } from './things.service.js';

const TODAY = '2026-12-28';
const body = { lat: 52.23, lon: 21.01, area: 50, consent: true as const };

const flats = (n: number): RegisterSale[] =>
  Array.from({ length: n }, (_, i) => ({
    id: String(i),
    deal: `d|${i}`,
    flat: `L${i}`,
    kind: 'nieruchomoscLokalowa',
    use: 'mieszkalna',
    trade: 'wolnyRynek',
    market: 'rynekWtorny',
    share: '1/1',
    date: '2026-06-10',
    area: 50,
    price: 500_000 + i * 10_000,
    dealPrice: null,
  }));

class Register extends SalesRegister {
  asked: Square[] = [];
  constructor(private readonly found: (s: Square) => RegisterSale[]) {
    super();
  }
  async sales(s: Square) {
    this.asked.push(s);
    return this.found(s);
  }
}

const things = { index: async () => [] } as unknown as ThingsService;

describe('NearbySales', () => {
  beforeEach(() => vi.stubEnv('SALES_REGISTER', 'on'));
  afterEach(() => vi.unstubAllEnvs());

  it('answers from the small square when it has ten sales', async () => {
    const register = new Register(() => flats(10));
    const answer = await new NearbySales(register, things).ask(body, TODAY);
    expect(answer).toMatchObject({ km: 1, count: 10, answeredOn: TODAY, hint: { median: 10_900 } });
    expect(register.asked.map((s) => s.half)).toEqual([500]);
  });

  it('grows the square once, then says there are too few', async () => {
    const register = new Register((s) => flats(s.half === 500 ? 4 : 12));
    expect(await new NearbySales(register, things).ask(body, TODAY)).toMatchObject({ km: 2, count: 12 });
    const few = new Register(() => flats(3));
    expect(await new NearbySales(few, things).ask(body, TODAY)).toEqual({
      km: 2,
      count: 3,
      hint: null,
      answeredOn: TODAY,
    });
    expect(few.asked.map((s) => s.half)).toEqual([500, 1000]);
  });

  it('says the register does not answer', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const down = new Register(() => {
      throw new Error('timeout');
    });
    await expect(new NearbySales(down, things).ask(body, TODAY)).rejects.toThrow(BadGatewayException);
  });

  it('asks nothing when the register is off on the server', async () => {
    vi.stubEnv('SALES_REGISTER', 'off');
    const register = new Register(() => flats(10));
    const nearby = new NearbySales(register, things);
    expect(nearby.on()).toEqual({ on: false });
    await expect(nearby.ask(body)).rejects.toThrow(NotFoundException);
    expect(register.asked).toEqual([]);
  });
});
