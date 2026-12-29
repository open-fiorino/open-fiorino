import { BadRequestException } from '@nestjs/common';
import { language, problem } from '../i18n/texts.js';
import { inChild, LIMITS } from './child.js';
import type { Answer, Job, Options, Read, SentFile, Task } from './files.js';

const WORKER = new URL('./file-worker.js', import.meta.url);

/** Reads a file from outside in a process of its own; what is wrong with the file is a 400 with a sentence. */
export async function readSent<T extends Task>(
  task: T,
  file: SentFile,
  options?: Options<T>,
  how: { worker?: URL; limits?: typeof LIMITS } = {},
): Promise<Read<T>> {
  const job: Job<T> = {
    task,
    file: { name: file.name, data: new Uint8Array(file.data) },
    options,
    language: language(),
  };
  const r = await inChild<Answer<T>>(how.worker ?? WORKER, job, how.limits ?? LIMITS);
  if (r.kind === 'too-slow' || r.kind === 'too-big')
    throw new BadRequestException(problem('common.fileTooHard'));
  if (r.kind === 'failed') throw new BadRequestException(problem('common.fileUnreadable'));
  if ('error' in r.value) throw new BadRequestException(r.value.error);
  return r.value.read;
}
