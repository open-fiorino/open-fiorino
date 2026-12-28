import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { Once } from '../common/once.js';
import { ValidBody } from '../common/zod.js';
import { NearbyBody, NearbySales } from './nearby-sales.service.js';
import { ThingBody, ThingsService } from './things.service.js';

@Controller('things')
export class ThingsController {
  constructor(
    private readonly things: ThingsService,
    private readonly nearby: NearbySales,
  ) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.things.list(user);
  }

  @Post()
  @Once()
  create(@CurrentUser() user: User, @ValidBody(ThingBody) b: ThingBody) {
    return this.things.create(user, b);
  }

  @Get('nearby-sales')
  nearbyOn() {
    return this.nearby.on();
  }

  /** A post, so the place stays out of addresses and logs. */
  @Post('nearby-sales')
  @HttpCode(200)
  nearbySales(@ValidBody(NearbyBody) b: NearbyBody) {
    return this.nearby.ask(b);
  }

  @Get(':id')
  details(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.things.details(user, id);
  }

  @Put(':id')
  update(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(ThingBody) b: ThingBody,
  ) {
    return this.things.update(user, id, b);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.things.remove(user, id);
  }
}
