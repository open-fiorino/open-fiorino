import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { IMPORTERS, Roles } from '../common/access.js';
import { ListParams, type ListQuery } from '../common/list.js';
import { fileOf, upload } from '../common/upload.js';
import { jsonField, ValidBody } from '../common/zod.js';
import { ACCOUNT_TYPES } from '../investments/brokers.js';
import { readSent } from '../reading/reader.js';
import { sources } from './sources.js';
import { IMPORTS, ImportsService } from './imports.service.js';

const column = z.number().int().min(0).max(100);
const Mapping = z.object({
  headerRows: z.number().int().min(0).max(50),
  date: column,
  type: column,
  amount: column,
  symbol: column.optional(),
  quantity: column.optional(),
  price: column.optional(),
  comment: column.optional(),
});
const Upload = z.object({
  adapter: z.string().max(40).optional(),
  wrapper: z.enum(ACCOUNT_TYPES).optional(),
  accountId: z.coerce.number().int().positive().optional(),
  mapping: jsonField(Mapping).optional(),
  newAccount: z.stringbool().optional(),
  preview: z.stringbool().optional(),
});

@Controller('imports')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Get()
  list(@CurrentUser() user: User, @ListParams(IMPORTS) query: ListQuery) {
    return this.imports.list(user, query);
  }

  @Get('sources')
  sources() {
    return sources();
  }

  /** Whose file it is, before a bank or a broker was picked; nothing is saved. */
  @Post('recognise')
  @Roles(...IMPORTERS)
  @HttpCode(200)
  @UseInterceptors(upload)
  async recognise(@UploadedFile() file: Express.Multer.File | undefined) {
    return { target: await readSent('recognise', fileOf(file)) };
  }

  @Post('broker')
  @Roles(...IMPORTERS)
  @UseInterceptors(upload)
  broker(
    @CurrentUser() user: User,
    @UploadedFile() file: Express.Multer.File | undefined,
    @ValidBody(Upload) body: z.infer<typeof Upload>,
  ) {
    return this.imports.importFile(user, fileOf(file), body);
  }

  @Delete(':id')
  @Roles(...IMPORTERS)
  @HttpCode(204)
  undo(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.imports.undo(user, id);
  }
}
