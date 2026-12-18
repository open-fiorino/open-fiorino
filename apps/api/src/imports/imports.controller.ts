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
import { IMPORTS, ImportsService } from './imports.service.js';

const Upload = z.object({ wrapper: z.enum(['regular', 'ike', 'ikze']).optional() });

@Controller('imports')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Get()
  list(@CurrentUser() user: User, @ListParams(IMPORTS) query: ListQuery) {
    return this.imports.list(user.id, query);
  }

  @Post('xtb')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024, files: 1 } }))
  xtb(
    @CurrentUser() user: User,
    @UploadedFile() file: Express.Multer.File | undefined,
    @ValidBody(Upload) body: z.infer<typeof Upload>,
  ) {
    if (!file) throw new BadRequestException('Wybierz plik do wgrania.');
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8');
    return this.imports.importXtb(user.id, { name, data: file.buffer }, body.wrapper);
  }

  @Delete(':id')
  @HttpCode(204)
  undo(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.imports.undo(user.id, id);
  }
}
