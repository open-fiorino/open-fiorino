import { BadRequestException, Body, type PipeTransform, Query } from '@nestjs/common';
import type { ZodType } from 'zod';

class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const r = this.schema.safeParse(value);
    if (r.success) return r.data;
    throw new BadRequestException({
      message: r.error.issues[0]?.message ?? 'Nieprawidłowe dane',
      fields: Object.fromEntries(r.error.issues.map((i) => [i.path.join('.'), i.message])),
    });
  }
}

/** Request body checked against a schema. */
export const ValidBody = (schema: ZodType) => Body(new ZodPipe(schema));
/** Query string checked against a schema. Lists use `ListParams` instead. */
export const ValidQuery = (schema: ZodType) => Query(new ZodPipe(schema));
