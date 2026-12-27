import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { Once } from '../common/once.js';
import { ValidBody, ValidQuery } from '../common/zod.js';
import {
  Amounts,
  CategoryName,
  EnvelopePatch,
  EnvelopesService,
  MonthQuery,
  Move,
  NewEnvelope,
  Start,
} from './envelopes.service.js';
import { Join, JoiningService } from './joining.service.js';
import { Assign, Earlier, Forget, KindTo, ShopsService, Undo, Word } from './shops.service.js';

@Controller('envelopes')
export class EnvelopesController {
  constructor(
    private readonly envelopes: EnvelopesService,
    private readonly joining: JoiningService,
    private readonly shops: ShopsService,
  ) {}

  @Get()
  month(@CurrentUser() user: User, @ValidQuery(MonthQuery) q: z.infer<typeof MonthQuery>) {
    return this.envelopes.month(user, q.month);
  }

  @Get('start')
  starting(@CurrentUser() user: User, @ValidQuery(MonthQuery) q: z.infer<typeof MonthQuery>) {
    return this.envelopes.starting(user, q.month);
  }

  @Post('start')
  @Once()
  start(@CurrentUser() user: User, @ValidBody(Start) b: Start) {
    return this.envelopes.start(user, b);
  }

  @Post()
  @Once()
  create(@CurrentUser() user: User, @ValidBody(NewEnvelope) b: NewEnvelope) {
    return this.envelopes.create(user, b);
  }

  @Put('amounts')
  @HttpCode(204)
  amounts(@CurrentUser() user: User, @ValidBody(Amounts) b: Amounts) {
    return this.envelopes.setAmounts(user, b);
  }

  @Post('moves')
  @Once()
  move(@CurrentUser() user: User, @ValidBody(Move) b: Move) {
    return this.envelopes.move(user, b);
  }

  @Delete('moves/:id')
  @HttpCode(204)
  undoMove(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.envelopes.undoMove(user, id);
  }

  @Get('join')
  proposal(@CurrentUser() user: User) {
    return this.joining.proposal(user);
  }

  @Post('join')
  @HttpCode(204)
  join(@CurrentUser() user: User, @ValidBody(Join) b: Join) {
    return this.joining.join(user, b);
  }

  @Post('join/undo')
  @HttpCode(204)
  undoJoin(@CurrentUser() user: User) {
    return this.joining.undo(user);
  }

  @Post('join/decline')
  @HttpCode(204)
  decline(@CurrentUser() user: User) {
    return this.joining.decline(user);
  }

  @Patch('categories/:id')
  @HttpCode(204)
  rename(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(CategoryName) b: z.infer<typeof CategoryName>,
  ) {
    return this.envelopes.rename(user, id, b.name);
  }

  @Get('loose')
  loose(@CurrentUser() user: User, @ValidQuery(MonthQuery) q: z.infer<typeof MonthQuery>) {
    return this.shops.loose(user, q.month);
  }

  @Post('loose')
  @Once()
  assign(@CurrentUser() user: User, @ValidBody(Assign) b: Assign) {
    return this.shops.assign(user, b);
  }

  @Post('shops/forget')
  @HttpCode(204)
  forget(@CurrentUser() user: User, @ValidBody(Forget) b: z.infer<typeof Forget>) {
    return this.shops.forget(user, b.key);
  }

  @Get('shops')
  shopCounts(@CurrentUser() user: User) {
    return this.shops.counts(user);
  }

  @Get('kinds')
  kinds(@CurrentUser() user: User) {
    return this.shops.kinds(user);
  }

  @Post('kinds')
  @HttpCode(200)
  sendKind(@CurrentUser() user: User, @ValidBody(KindTo) b: KindTo) {
    return this.shops.sendKind(user, b);
  }

  @Post('kinds/earlier')
  @HttpCode(200)
  moveEarlier(@CurrentUser() user: User, @ValidBody(Earlier) b: z.infer<typeof Earlier>) {
    return this.shops.moveEarlier(user, b.kind);
  }

  @Post('kinds/earlier/undo')
  @HttpCode(204)
  undoEarlier(@CurrentUser() user: User, @ValidBody(Undo) b: Undo) {
    return this.shops.undoEarlier(user, b);
  }

  @Get(':id/shops')
  shopsOf(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.shops.of(user, id);
  }

  @Post(':id/shops')
  @Once()
  addShop(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(Word) b: z.infer<typeof Word>,
  ) {
    return this.shops.add(user, id, b.word);
  }

  @Patch(':id')
  @HttpCode(204)
  update(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(EnvelopePatch) b: EnvelopePatch,
  ) {
    return this.envelopes.update(user, id, b);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.envelopes.remove(user, id);
  }
}
