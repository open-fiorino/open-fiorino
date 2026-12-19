import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { Once } from '../common/once.js';
import { ValidBody, ValidQuery } from '../common/zod.js';
import { BusinessBody, BusinessService, DayQuery, NewLease } from './business.service.js';

@Controller('businesses')
export class BusinessController {
  constructor(private readonly businesses: BusinessService) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.businesses.list(user);
  }

  @Post()
  @Once()
  create(@CurrentUser() user: User, @ValidBody(BusinessBody) b: BusinessBody) {
    return this.businesses.create(user, b);
  }

  @Get('leases')
  leases(@CurrentUser() user: User) {
    return this.businesses.leases(user);
  }

  @Get(':id')
  details(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidQuery(DayQuery) q: z.infer<typeof DayQuery>,
  ) {
    return this.businesses.details(user, id, q.day);
  }

  @Put(':id')
  update(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(BusinessBody) b: BusinessBody,
  ) {
    return this.businesses.update(user, id, b);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.businesses.remove(user, id);
  }

  @Post(':id/leases')
  @Once()
  addLease(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(NewLease) l: NewLease,
  ) {
    return this.businesses.addLease(user, id, l);
  }

  @Delete(':id/leases/:leaseId')
  @HttpCode(204)
  removeLease(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Param('leaseId', ParseIntPipe) leaseId: number,
  ) {
    return this.businesses.removeLease(user, id, leaseId);
  }
}
