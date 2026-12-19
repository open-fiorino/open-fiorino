import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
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
import { BankService, TAG_LENGTH, TRANSACTIONS } from './bank.service.js';

const day = z.iso.date('Podaj datę jako RRRR-MM-DD');
const id = z.coerce.number().int().positive();
const name = z.string().trim().min(1, 'Podaj nazwę').max(60);
const money = z.number().min(-1e12).max(1e12);
const currency = z.enum(['PLN', 'EUR', 'USD', 'GBP', 'CHF', 'CZK']);

const Mapping = z.object({
  headerRows: z.number().int().min(0).max(50),
  date: z.number().int().min(0).max(100),
  amount: z.number().int().min(0).max(100),
  description: z.number().int().min(0).max(100),
  counterparty: z.number().int().min(0).max(100).optional(),
  balance: z.number().int().min(0).max(100).optional(),
  dateFormat: z.enum(['YMD', 'DMY']),
  decimal: z.enum([',', '.']),
});
const mapping = z
  .string()
  .transform((s, ctx) => {
    try {
      return JSON.parse(s) as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Nieprawidłowe kolumny' });
      return z.NEVER;
    }
  })
  .pipe(Mapping)
  .optional();
const Preview = z.object({ mapping, accountId: id.optional() });
const Import = z.object({ mapping, accountId: id.optional(), accountName: name.optional() });
const NewAccount = z.object({ name, currency: currency.default('PLN') });
const AccountPatch = z
  .object({ name, balance: money, balanceDate: day })
  .partial()
  .refine((p) => (p.balance === undefined) === (p.balanceDate === undefined), 'Podaj saldo razem z dniem');
const NewTransaction = z.object({
  accountId: z.number().int().positive().optional(),
  date: day,
  amount: money.refine((x) => x !== 0, 'Kwota nie może być zerem'),
  description: z.string().trim().min(1, 'Opisz transakcję').max(200),
  categoryId: z.number().int().positive().nullable().optional(),
});
const categoryId = z.number().int().positive();
const tag = z.string().trim().min(1, 'Wpisz tag').max(TAG_LENGTH, `Tag ma najwyżej ${TAG_LENGTH} znaków`);
const ids = z.array(id).min(1, 'Zaznacz transakcje').max(500);
const TransactionPatch = z.object({
  categoryId: categoryId.nullable().optional(),
  rule: z.string().trim().max(60).optional(),
  transfer: z.boolean().optional(),
  note: z.string().trim().max(500, 'Notatka ma najwyżej 500 znaków').optional(),
  tags: z.array(tag).max(10, 'Najwyżej 10 tagów').optional(),
  split: z
    .array(z.object({ categoryId: z.number({ error: 'Wybierz kategorię' }).int().positive(), amount: money }))
    .max(20)
    .nullable()
    .optional(),
  notDuplicate: z.literal(true).optional(),
});
const Bulk = z.union([
  z.object({ ids, categoryId: categoryId.nullable() }),
  z.object({ ids, tag }),
  z.object({ ids, transfer: z.boolean() }),
  z.object({ ids, remove: z.literal(true) }),
]);
const Assign = z.object({
  items: z
    .array(z.object({ id, categoryId: categoryId.nullable() }))
    .min(1)
    .max(500),
});
const NewCategory = z.object({ name: z.string().trim().min(1, 'Podaj nazwę').max(40) });

const upload = FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024, files: 1 } });
const fileOf = (file: Express.Multer.File | undefined) => {
  if (!file) throw new BadRequestException('Wybierz plik do wgrania.');
  return { name: Buffer.from(file.originalname, 'latin1').toString('utf8'), data: file.buffer };
};

@Controller('bank')
export class BankController {
  constructor(private readonly bank: BankService) {}

  @Get('transactions')
  list(@CurrentUser() user: User, @ListParams(TRANSACTIONS) query: ListQuery) {
    return this.bank.transactions(user, query);
  }

  @Get('transactions/totals')
  totals(@CurrentUser() user: User, @ListParams(TRANSACTIONS) query: ListQuery) {
    return this.bank.totals(user, query);
  }

  @Get('transactions/proposals')
  proposals(@CurrentUser() user: User) {
    return this.bank.proposals(user);
  }

  @Post('transactions/bulk')
  bulk(@CurrentUser() user: User, @ValidBody(Bulk) b: z.infer<typeof Bulk>) {
    const { ids: chosen, ...action } = b;
    return this.bank.bulk(user, chosen, action);
  }

  @Post('transactions/assign')
  assign(@CurrentUser() user: User, @ValidBody(Assign) b: z.infer<typeof Assign>) {
    return this.bank.assign(user, b.items);
  }

  @Get('tags')
  tags(@CurrentUser() user: User) {
    return this.bank.tags(user);
  }

  @Post('transactions')
  add(@CurrentUser() user: User, @ValidBody(NewTransaction) b: z.infer<typeof NewTransaction>) {
    return this.bank.add(user, b);
  }

  @Patch('transactions/:id')
  update(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) txId: number,
    @ValidBody(TransactionPatch) b: z.infer<typeof TransactionPatch>,
  ) {
    return this.bank.update(user, txId, b);
  }

  @Delete('transactions/:id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseIntPipe) txId: number) {
    return this.bank.remove(user, txId);
  }

  @Get('accounts')
  accounts(@CurrentUser() user: User) {
    return this.bank.accounts(user);
  }

  @Post('accounts')
  createAccount(@CurrentUser() user: User, @ValidBody(NewAccount) b: z.infer<typeof NewAccount>) {
    return this.bank.createAccount(user, b.name, b.currency);
  }

  @Patch('accounts/:id')
  @HttpCode(204)
  updateAccount(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) accountId: number,
    @ValidBody(AccountPatch) b: z.infer<typeof AccountPatch>,
  ) {
    return this.bank.updateAccount(user, accountId, b);
  }

  @Get('categories')
  categories(@CurrentUser() user: User) {
    return this.bank.categories(user);
  }

  @Post('categories')
  createCategory(@CurrentUser() user: User, @ValidBody(NewCategory) b: z.infer<typeof NewCategory>) {
    return this.bank.createCategory(user, b.name);
  }

  @Get('rules')
  rules(@CurrentUser() user: User) {
    return this.bank.rules(user);
  }

  @Delete('rules/:id')
  @HttpCode(204)
  removeRule(@CurrentUser() user: User, @Param('id', ParseIntPipe) ruleId: number) {
    return this.bank.removeRule(user, ruleId);
  }

  @Post('preview')
  @UseInterceptors(upload)
  preview(
    @CurrentUser() user: User,
    @UploadedFile() file: Express.Multer.File | undefined,
    @ValidBody(Preview) b: z.infer<typeof Preview>,
  ) {
    return this.bank.preview(user, fileOf(file), b.mapping, b.accountId);
  }

  @Post('import')
  @UseInterceptors(upload)
  import(
    @CurrentUser() user: User,
    @UploadedFile() file: Express.Multer.File | undefined,
    @ValidBody(Import) b: z.infer<typeof Import>,
  ) {
    return this.bank.import(user, fileOf(file), b, b.mapping);
  }
}
