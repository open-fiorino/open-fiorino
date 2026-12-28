import {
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
import { Once } from '../common/once.js';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { IMPORTERS, Roles } from '../common/access.js';
import { ListParams, type ListQuery } from '../common/list.js';
import { fileOf, upload } from '../common/upload.js';
import { jsonField, ValidBody } from '../common/zod.js';
import { BankService, TAG_LENGTH, TRANSACTIONS } from './bank.service.js';
import { says } from '../i18n/texts.js';

const day = z.iso.date(says('common.dateFormat'));
const id = z.coerce.number().int().positive();
const name = z.string().trim().min(1, says('common.giveName')).max(60);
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
const mapping = jsonField(Mapping).optional();
/** Which account of a file that holds several. */
const part = z.coerce.number().int().min(0).max(200).default(0);
const Preview = z.object({ mapping, accountId: id.optional(), part });
const Import = z.object({ mapping, accountId: id.optional(), accountName: name.optional(), part });
const NewAccount = z.object({ name, currency: currency.default('PLN') });
const AccountPatch = z
  .object({ name, balance: money, balanceDate: day })
  .partial()
  .refine(
    (p) => (p.balance === undefined) === (p.balanceDate === undefined),
    says('bank.giveBalanceWithDay'),
  );
const NewTransaction = z.object({
  accountId: z.number().int().positive().optional(),
  date: day,
  amount: money.refine((x) => x !== 0, says('bank.amountZero')),
  description: z.string().trim().min(1, says('bank.describeTransaction')).max(200),
  categoryId: z.number().int().positive().nullable().optional(),
});
const categoryId = z.number().int().positive();
const tag = z
  .string()
  .trim()
  .min(1, says('bank.giveTag'))
  .max(TAG_LENGTH, says('bank.tagTooLong', { max: TAG_LENGTH }));
const ids = z.array(id).min(1, says('bank.pickTransactions')).max(500);
/** An own account on the other side, or null for an account outside the app. */
const transfer = z.object({ accountId: z.number().int().positive().nullable() });
const TransactionPatch = z.object({
  categoryId: categoryId.nullable().optional(),
  rule: z.string().trim().max(60).optional(),
  once: z.boolean().optional(),
  transfer: transfer.optional(),
  note: z.string().trim().max(500, says('bank.noteTooLong')).optional(),
  tags: z.array(tag).max(10, says('bank.tooManyTags')).optional(),
  split: z
    .array(
      z.object({
        categoryId: z.number(says('bank.pickCategory')).int().positive(),
        amount: money,
      }),
    )
    .max(20)
    .nullable()
    .optional(),
  notDuplicate: z.literal(true).optional(),
});
/** Exactly one action: a body with two is refused, not cut to the first. */
const Bulk = z.union([
  z.strictObject({ ids, categoryId: categoryId.nullable() }),
  z.strictObject({ ids, tag }),
  z.strictObject({ ids, transfer }),
  z.strictObject({ ids, remove: z.literal(true) }),
]);
const Assign = z.object({
  items: z
    .array(z.object({ id, categoryId: categoryId.nullable() }))
    .min(1)
    .max(500),
});
const NewCategory = z.object({ name: z.string().trim().min(1, says('common.giveName')).max(40) });

@Controller('bank')
export class BankController {
  constructor(private readonly bank: BankService) {}

  @Get('transactions')
  list(@CurrentUser() user: User, @ListParams(TRANSACTIONS) query: ListQuery) {
    return this.bank.transactions(user, query);
  }

  @Get('months')
  months(@CurrentUser() user: User) {
    return this.bank.months(user);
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
  @Once()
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

  @Get('accounts/:id')
  account(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.bank.account(user, id);
  }

  @Post('accounts')
  @Once()
  createAccount(@CurrentUser() user: User, @ValidBody(NewAccount) b: z.infer<typeof NewAccount>) {
    return this.bank.createAccount(user, b.name, b.currency);
  }

  /** What goes with the account and what loses its link, to say it before. */
  @Get('accounts/:id/removal')
  accountRemoval(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.bank.accountRemoval(user, id);
  }

  @Delete('accounts/:id')
  @HttpCode(204)
  removeAccount(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.bank.removeAccount(user, id);
  }

  @Post('accounts/:id/restore')
  @HttpCode(204)
  restoreAccount(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.bank.restoreAccount(user, id);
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
  @Once()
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
  @Roles(...IMPORTERS)
  @UseInterceptors(upload)
  preview(
    @CurrentUser() user: User,
    @UploadedFile() file: Express.Multer.File | undefined,
    @ValidBody(Preview) b: z.infer<typeof Preview>,
  ) {
    return this.bank.preview(user, fileOf(file), b);
  }

  @Post('import')
  @Roles(...IMPORTERS)
  @UseInterceptors(upload)
  import(
    @CurrentUser() user: User,
    @UploadedFile() file: Express.Multer.File | undefined,
    @ValidBody(Import) b: z.infer<typeof Import>,
  ) {
    return this.bank.import(user, fileOf(file), b, b.mapping);
  }
}
