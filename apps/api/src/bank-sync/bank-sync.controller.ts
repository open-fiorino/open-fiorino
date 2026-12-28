import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { IMPORTERS, Roles } from '../common/access.js';
import { ValidBody } from '../common/zod.js';
import { Assign, Automatic, BankSyncService, Finish, Key, Start } from './bank-sync.service.js';
import type { Present } from './source.js';

/** The person's own connections with banks; what they fetch lands in the accounts they may add to. */
@Controller('bank-sync')
export class BankSyncController {
  constructor(private readonly sync: BankSyncService) {}

  @Get()
  status(@CurrentUser() user: User) {
    return this.sync.status(user);
  }

  @Put('key')
  @Roles(...IMPORTERS)
  @HttpCode(204)
  saveKey(@CurrentUser() user: User, @ValidBody(Key) body: z.infer<typeof Key>) {
    return this.sync.saveKey(user, body);
  }

  @Delete('key')
  @Roles(...IMPORTERS)
  @HttpCode(204)
  removeKey(@CurrentUser() user: User) {
    return this.sync.removeKey(user);
  }

  @Get('banks')
  @Roles(...IMPORTERS)
  banks(@CurrentUser() user: User) {
    return this.sync.banks(user);
  }

  @Post('start')
  @Roles(...IMPORTERS)
  @HttpCode(200)
  start(@CurrentUser() user: User, @ValidBody(Start) body: z.infer<typeof Start>) {
    return this.sync.start(user, body.bank);
  }

  @Post('finish')
  @Roles(...IMPORTERS)
  @HttpCode(200)
  finish(@CurrentUser() user: User, @ValidBody(Finish) body: z.infer<typeof Finish>) {
    return this.sync.finish(user, body);
  }

  @Put('connections/:id/accounts')
  @Roles(...IMPORTERS)
  @HttpCode(204)
  assign(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(Assign) body: z.infer<typeof Assign>,
  ) {
    return this.sync.assign(user, id, body);
  }

  @Post('connections/:id/fetch')
  @Roles(...IMPORTERS)
  @HttpCode(200)
  fetch(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.sync.fetchNow(user, id, presentOf(req));
  }

  @Patch('connections/:id')
  @Roles(...IMPORTERS)
  @HttpCode(204)
  setAutomatic(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(Automatic) body: z.infer<typeof Automatic>,
  ) {
    return this.sync.setAutomatic(user, id, body.automatic);
  }

  @Delete('connections/:id')
  @Roles(...IMPORTERS)
  @HttpCode(204)
  disconnect(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.sync.disconnect(user, id);
  }
}

/**
 * Proof for the bank that the person asked for the fetch: https://enablebanking.com/docs/faq. The address of the app is
 * not among them.
 */
function presentOf(req: Request): Present {
  const said = {
    'Psu-Ip-Address': (req.ip ?? '').replace(/^::ffff:(?=\d+\.)/i, ''),
    'Psu-User-Agent': req.get('user-agent'),
    'Psu-Accept': req.get('accept'),
    'Psu-Accept-Encoding': req.get('accept-encoding'),
    'Psu-Accept-Language': req.get('accept-language'),
  };
  return Object.fromEntries(
    Object.entries(said).flatMap(([name, value]) => (value ? [[name, value.slice(0, 500)]] : [])),
  );
}
