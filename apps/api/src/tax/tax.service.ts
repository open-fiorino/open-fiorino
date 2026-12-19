import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { Access, type Member } from '../common/access.js';
import { Db } from '../db/db.service.js';
import type { EngineInstrument } from '../investments/engine.js';
import { majorOf, unitOf } from '../prices/price-sync.service.js';
import { type LossEntry, type Pit38, pit38, type RateBefore, type TaxOp } from './engine.js';
import { DISCLAIMER, FIELD_LABELS, type FieldKey, RULES, rulesFor } from './rules.js';

const amount = z.number().min(0, 'Kwota nie może być ujemna').max(1e11, 'Za duża kwota');
export const Pit8c = z.object({ revenue: amount.nullable(), cost: amount.nullable() });
export type Pit8c = z.infer<typeof Pit8c>;
export const LossInput = z
  .object({ amount: amount.positive('Podaj stratę większą od zera'), deducted: amount.default(0) })
  .refine((l) => l.deducted <= l.amount, {
    message: 'Odliczone nie może być większe niż strata',
    path: ['deducted'],
  });
export type LossInput = z.infer<typeof LossInput>;

const checkYear = (year: number) => {
  if (year < 2000 || year > 2100) throw new BadRequestException('Podaj rok od 2000 do 2100.');
};
const round2 = (x: number) => Math.round(x * 100) / 100;
const thisYear = () => new Date().getUTCFullYear();

@Injectable()
export class TaxService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
  ) {}

  /** A tax return is personal: only the brokerage accounts the person owns alone count. */
  private async accounts(m: Member): Promise<number[]> {
    return (await this.access.scope(m)).own('broker');
  }

  /** Years with a sale or a dividend on an ordinary account, and this year; newest first. */
  async years(m: Member) {
    const rows = await this.db.query<{ year: number }>(
      `SELECT DISTINCT extract(year FROM o.time)::int AS year
       FROM broker_ops o JOIN broker_accounts a ON a.id = o.account_id
       WHERE o.account_id = ANY($1::bigint[]) AND a.wrapper = 'regular' AND o.type IN ('sell', 'dividend')`,
      [await this.accounts(m)],
    );
    const years = [...new Set([thisYear(), ...rows.map((r) => r.year)])].sort((a, b) => b - a);
    return years.map((year) => ({ year, supported: RULES.some((r) => r.year === year) }));
  }

  async pit38(m: Member, year: number) {
    const userId = m.id;
    const rules = rulesFor(year);
    if (!rules) {
      throw new NotFoundException(
        `Nie mamy jeszcze sprawdzonych zasad PIT-38 za ${year}. Wybierz rok ${RULES.map((r) => r.year).join(', ')}.`,
      );
    }
    const [{ ops, instruments, rateBefore }, saved, manual] = await Promise.all([
      this.load(await this.accounts(m), year),
      this.db.one<{ revenue: number | null; cost: number | null }>(
        'SELECT pit8c_revenue AS revenue, pit8c_cost AS cost FROM tax_years WHERE user_id = $1 AND year = $2',
        [userId, year],
      ),
      this.db.query<LossEntry>(
        'SELECT year, amount, deducted FROM tax_losses WHERE user_id = $1 AND year < $2 ORDER BY year',
        [userId, year],
      ),
    ]);
    const r = pit38(ops, instruments, rateBefore, year, manual, rules);
    const pit8c = saved && (saved.revenue !== null || saved.cost !== null) ? saved : null;
    return {
      ...r,
      fields: r.complete ? fieldsOf(r, rules.fields) : [],
      form: rules.form,
      deadline: rules.deadline,
      ratePct: rules.rate * 100,
      sources: rules.sources,
      treaty: rules.treaty,
      disclaimer: DISCLAIMER,
      pit8c: pit8c && {
        revenue: pit8c.revenue,
        cost: pit8c.cost,
        revenueDiff: pit8c.revenue === null ? null : round2(r.revenue - pit8c.revenue),
        costDiff: pit8c.cost === null ? null : round2(r.cost - pit8c.cost),
      },
      manualLosses: manual,
    };
  }

  async csv(m: Member, year: number): Promise<string> {
    const r = await this.pit38(m, year);
    if (!r.complete) throw new BadRequestException('Uzupełnij historię, zanim pobierzesz zestawienie.');
    const lines: (string | number)[][] = [
      [`PIT-38 za ${year}`],
      [r.disclaimer],
      [],
      ['Pozycja', 'Pole', 'Kwota'],
      ...r.fields.map((f) => [f.label, f.field ?? '', plMoney(f.amount)]),
      [],
      [
        'Data sprzedaży',
        'Rachunek',
        'Walor',
        'Ilość',
        'Kwota na rachunku',
        'Waluta',
        'Kurs NBP',
        'Z dnia',
        'Przychód',
        'Koszt',
        'W tym prowizje',
        'Wynik',
        'Zakupy (data, ilość, kwota, kurs)',
      ],
      ...r.sales.map((s) => [
        s.date,
        s.account,
        s.symbol,
        plNum(s.quantity),
        plMoney(s.amount),
        s.currency,
        s.rate ? plNum(s.rate.rate) : '',
        s.rate?.date ?? '',
        plMoney(s.revenue),
        plMoney(s.cost),
        plMoney(s.fees),
        plMoney(s.result),
        s.bought
          .map(
            (b) =>
              `${b.date} ${plNum(b.quantity)} szt. ${plMoney(b.amount)} ${b.currency}${b.rate ? ` × ${plNum(b.rate.rate)}` : ''}`,
          )
          .join('; '),
      ]),
      [
        'Razem',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        plMoney(r.revenue),
        plMoney(r.cost),
        plMoney(r.fees),
        plMoney(r.revenue - r.cost),
        '',
      ],
    ];
    if (r.dividends.rows.length) {
      lines.push(
        [],
        [
          'Data dywidendy',
          'Walor',
          'Kraj',
          'Przed podatkiem',
          'Pobrane u źródła',
          'Stawka z umowy',
          'Do odliczenia',
        ],
        ...r.dividends.rows.map((d) => [
          d.date,
          d.symbol,
          d.country ?? '',
          plMoney(d.gross),
          plMoney(d.withheld),
          d.treatyRate === null ? '' : `${plNum(d.treatyRate * 100)}%`,
          plMoney(d.credit),
        ]),
      );
    }
    return '﻿' + lines.map((l) => l.map(cell).join(';')).join('\r\n') + '\r\n';
  }

  async savePit8c(userId: number, year: number, b: Pit8c) {
    checkYear(year);
    await this.db.query(
      `INSERT INTO tax_years (user_id, year, pit8c_revenue, pit8c_cost) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, year) DO UPDATE SET pit8c_revenue = $3, pit8c_cost = $4`,
      [userId, year, b.revenue, b.cost],
    );
  }

  async saveLoss(userId: number, year: number, b: LossInput) {
    checkYear(year);
    await this.db.query(
      `INSERT INTO tax_losses (user_id, year, amount, deducted) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, year) DO UPDATE SET amount = $3, deducted = $4`,
      [userId, year, b.amount, b.deducted],
    );
  }

  async removeLoss(userId: number, year: number) {
    const rows = await this.db.query(
      'DELETE FROM tax_losses WHERE user_id = $1 AND year = $2 RETURNING year',
      [userId, year],
    );
    if (!rows.length) throw new NotFoundException('Nie ma wpisanej straty z tego roku.');
  }

  /** Operations of ordinary accounts up to the end of the year; IKE and IKZE stay out. */
  private async load(accounts: number[], year: number) {
    const ops = await this.db.query<TaxOp>(
      `SELECT o.id, o.account_id AS "accountId", a.name AS account, o.instrument_id AS "instrumentId",
              coalesce(i.symbol, '') AS symbol, coalesce(i.name, '') AS name, o.type, o.time::date::text AS date,
              o.time, o.quantity, o.price, o.amount, a.currency
       FROM broker_ops o JOIN broker_accounts a ON a.id = o.account_id
       LEFT JOIN instruments i ON i.id = o.instrument_id
       WHERE o.account_id = ANY($1::bigint[]) AND a.wrapper = 'regular' AND o.time < make_date($2 + 1, 1, 1)
         AND o.type IN ('buy', 'sell', 'fee', 'dividend', 'tax')
       ORDER BY o.time, o.id`,
      [accounts, year],
    );
    const ids = [...new Set(ops.map((o) => o.instrumentId).filter((x): x is number => x !== null))];
    const [splits, prices] = await Promise.all([
      this.db.query<{ id: number; date: string; ratio: number }>(
        'SELECT instrument_id AS id, date, ratio FROM splits WHERE instrument_id = ANY($1) ORDER BY date',
        [ids],
      ),
      // Prices only decide whether a statement already shows split-adjusted numbers.
      this.db.query<{ id: number; date: string; close: number }>(
        `SELECT p.instrument_id AS id, p.date, p.close FROM prices p
         WHERE p.instrument_id IN (SELECT instrument_id FROM splits WHERE instrument_id = ANY($1))
         ORDER BY p.date`,
        [ids],
      ),
    ]);
    const instruments = new Map<number, EngineInstrument>(
      ids.map((id) => [
        id,
        {
          id,
          currency: null,
          prices: prices.filter((p) => p.id === id),
          splits: splits.filter((s) => s.id === id),
        },
      ]),
    );
    return { ops, instruments, rateBefore: await this.rates(ops.map((o) => o.currency)) };
  }

  private async rates(currencies: string[]): Promise<RateBefore> {
    const need = [...new Set(currencies.map(majorOf))].filter((c) => c !== 'PLN');
    const rows = await this.db.query<{ currency: string; dates: string[]; rates: number[] }>(
      `SELECT currency, array_agg(date::text ORDER BY date) AS dates, array_agg(rate ORDER BY date) AS rates
       FROM fx_rates WHERE currency = ANY($1) GROUP BY 1`,
      [need],
    );
    const tables = new Map(rows.map((r) => [r.currency.trim(), r]));
    return (currency, date) => {
      const t = tables.get(majorOf(currency));
      if (!t) return null;
      let lo = -1;
      let hi = t.dates.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (t.dates[mid] < date) lo = mid;
        else hi = mid - 1;
      }
      // A table older than two weeks means the rates have not been fetched yet.
      if (lo < 0 || Date.parse(date) - Date.parse(t.dates[lo]) > 14 * 86_400_000) return null;
      return { rate: t.rates[lo] * unitOf(currency), date: t.dates[lo] };
    };
  }
}

export interface Field {
  key: FieldKey;
  label: string;
  field: string | null;
  amount: number;
  note?: string;
}

function fieldsOf(r: Pit38, numbers: Partial<Record<FieldKey, string>> | null): Field[] {
  const values: Record<FieldKey, number> = {
    revenue: r.revenue,
    cost: r.cost,
    income: r.income,
    loss: r.loss,
    deduction: r.deduction,
    base: r.base,
    tax: r.tax,
    taxDue: r.taxDue,
    divTax: r.dividends.tax,
    divCredit: r.dividends.credit,
    divDue: r.dividends.due,
    total: r.total,
  };
  return (Object.keys(FIELD_LABELS) as FieldKey[])
    .filter((k) => !k.startsWith('div') || r.dividends.rows.length)
    .map((key) => ({ key, label: FIELD_LABELS[key], field: numbers?.[key] ?? null, amount: values[key] }));
}

const plNum = (x: number) => String(Math.round(x * 1e6) / 1e6).replace('.', ',');
const plMoney = (x: number) => x.toFixed(2).replace('.', ',');
const cell = (v: string | number) => {
  // A spreadsheet would run text that starts like a formula.
  const s = typeof v === 'string' && /^[=+@\t\r-]/.test(v) && !/^-[\d,]+$/.test(v) ? `'${v}` : String(v);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
