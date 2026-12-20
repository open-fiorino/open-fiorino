import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { IMPORTERS, Roles } from '../common/access.js';
import { fileOf, upload } from '../common/upload.js';
import { Once } from '../common/once.js';
import { ValidBody, ValidQuery } from '../common/zod.js';
import {
  AnnexQuery,
  BankInstallments,
  LoanQuery,
  LoansService,
  NewEvent,
  NewLoan,
  PinPayment,
  PayoffQuery,
  SimulationQuery,
} from './loans.service.js';

@Controller('loans')
export class LoansController {
  constructor(private readonly loans: LoansService) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.loans.list(user);
  }

  @Post()
  @Once()
  create(@CurrentUser() user: User, @ValidBody(NewLoan) b: NewLoan) {
    return this.loans.create(user, b);
  }

  @Get('preview')
  preview(@CurrentUser() user: User, @ValidQuery(LoanQuery) q: NewLoan) {
    return this.loans.preview(user, q);
  }

  @Get('choices')
  choices(@CurrentUser() user: User) {
    return this.loans.choices(user);
  }

  /** Every loan together: when they end, and what some extra money a month would change. */
  @Get('payoff')
  payoff(@CurrentUser() user: User, @ValidQuery(PayoffQuery) q: z.infer<typeof PayoffQuery>) {
    return this.loans.payoff(user, q.extra);
  }

  @Get('saving-rates')
  savingRates(@CurrentUser() user: User) {
    return this.loans.savingRates(user);
  }

  @Get('payment/:txId')
  paymentOf(@CurrentUser() user: User, @Param('txId', ParseIntPipe) txId: number) {
    return this.loans.paymentOf(user, txId);
  }

  /** Reads a bank's list of operations; nothing is saved. */
  @Post('history')
  @Roles(...IMPORTERS)
  @HttpCode(200)
  @UseInterceptors(upload)
  history(@UploadedFile() file: Express.Multer.File | undefined) {
    return this.loans.history(fileOf(file));
  }

  @Get(':id/preview')
  previewSaved(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidQuery(LoanQuery) q: NewLoan,
  ) {
    return this.loans.preview(user, q, id);
  }

  @Get(':id')
  details(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.loans.details(user, id);
  }

  @Put(':id')
  @HttpCode(204)
  update(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number, @ValidBody(NewLoan) b: NewLoan) {
    return this.loans.update(user, id, b);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.loans.remove(user, id);
  }

  @Get(':id/removal')
  removal(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.loans.removal(user, id);
  }

  @Post(':id/restore')
  @HttpCode(204)
  restore(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.loans.restore(user, id);
  }

  /** Keeps the installments of the bank's list, so transactions are matched with what really went through. */
  @Put(':id/history')
  @Roles(...IMPORTERS)
  @HttpCode(204)
  keepHistory(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(BankInstallments) b: z.infer<typeof BankInstallments>,
  ) {
    return this.loans.keepHistory(user, id, b.installments);
  }

  @Post(':id/events')
  @Once()
  addEvent(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(NewEvent) b: NewEvent,
  ) {
    return this.loans.addEvent(user, id, b);
  }

  @Delete(':id/events/:eventId')
  @HttpCode(204)
  removeEvent(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Param('eventId', ParseIntPipe) eventId: number,
  ) {
    return this.loans.removeEvent(user, id, eventId);
  }

  @Post(':id/payments')
  @HttpCode(204)
  pin(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(PinPayment) b: PinPayment,
  ) {
    return this.loans.pin(user, id, b.txId);
  }

  @Delete(':id/payments/:txId')
  @HttpCode(204)
  unpin(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Param('txId', ParseIntPipe) txId: number,
  ) {
    return this.loans.unpin(user, id, txId);
  }

  @Get(':id/simulate')
  simulate(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidQuery(SimulationQuery) q: z.infer<typeof SimulationQuery>,
  ) {
    return this.loans.simulate(user, id, q);
  }

  @Get(':id/annex')
  annex(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidQuery(AnnexQuery) q: z.infer<typeof AnnexQuery>,
  ) {
    return this.loans.annex(user, id, q);
  }
}
