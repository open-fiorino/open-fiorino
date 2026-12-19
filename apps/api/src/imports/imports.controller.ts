import {
  BadRequestException,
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
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { ListParams, type ListQuery } from '../common/list.js';
import { ValidBody } from '../common/zod.js';
import { ACCOUNT_TYPES } from '../investments/brokers.js';
import { IMPORTS, ImportsService } from './imports.service.js';

const json = <T extends z.ZodType>(schema: T) =>
  z
    .string()
    .transform((s, ctx) => {
      try {
        return JSON.parse(s) as unknown;
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Nieprawidłowe kolumny' });
        return z.NEVER;
      }
    })
    .pipe(schema);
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
  mapping: json(Mapping).optional(),
});

@Controller('imports')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Get()
  list(@CurrentUser() user: User, @ListParams(IMPORTS) query: ListQuery) {
    return this.imports.list(user, query);
  }

  @Get('adapters')
  adapters() {
    return this.imports.adapters();
  }

  @Post('broker')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024, files: 1 } }))
  broker(
    @CurrentUser() user: User,
    @UploadedFile() file: Express.Multer.File | undefined,
    @ValidBody(Upload) body: z.infer<typeof Upload>,
  ) {
    if (!file) throw new BadRequestException('Wybierz plik do wgrania.');
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8');
    return this.imports.importFile(user, { name, data: file.buffer }, body);
  }

  @Delete(':id')
  @HttpCode(204)
  undo(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.imports.undo(user, id);
  }
}
