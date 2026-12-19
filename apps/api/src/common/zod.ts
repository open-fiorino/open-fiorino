import { BadRequestException, Body, type PipeTransform, Query } from '@nestjs/common';
import { z, type ZodType } from 'zod';

/** Sentences for problems a schema gives no message of its own. */
z.config({
  customError: (issue) => {
    if (issue.input === undefined || issue.input === null || issue.input === '') return 'Uzupełnij to pole';
    if (issue.code === 'too_big')
      return issue.origin === 'string' ? `Najwyżej ${issue.maximum} znaków` : `Najwięcej ${issue.maximum}`;
    if (issue.code === 'too_small')
      return issue.origin === 'string' ? `Co najmniej ${issue.minimum} znaków` : `Najmniej ${issue.minimum}`;
    return 'Nieprawidłowa wartość';
  },
});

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

const inRange = (d: string) => d >= '1990-01-01' && d <= '2100-12-31';
/** A day as `YYYY-MM-DD` between 1990 and 2100. */
export const day = z.iso.date('Podaj dzień jako RRRR-MM-DD').refine(inRange, 'Podaj dzień jako RRRR-MM-DD');
/** The same for a form field labelled as a date. */
export const date = z.iso.date('Podaj datę').refine(inRange, 'Podaj datę jako RRRR-MM-DD');
/** A month as `YYYY-MM`. */
export const month = z
  .string({ error: 'Podaj miesiąc' })
  .regex(/^(19|20|21)\d\d-(0[1-9]|1[0-2])$/, 'Podaj miesiąc jako RRRR-MM');
/** A multipart field holding JSON, checked against `schema`. */
export const jsonField = <T extends z.ZodType>(schema: T) =>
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
