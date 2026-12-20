import { BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { checkFile } from './file-limits.js';
import { problem } from '../i18n/texts.js';

/** Accepts one uploaded `file` of at most 20 MB. */
export const upload = FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024, files: 1 } });

/** The uploaded file with its name decoded as UTF-8; a missing or too large one is a user error. */
export const fileOf = (file: Express.Multer.File | undefined) => {
  if (!file) throw new BadRequestException(problem('common.pickFile'));
  checkFile(file.buffer);
  return { name: Buffer.from(file.originalname, 'latin1').toString('utf8'), data: file.buffer };
};
