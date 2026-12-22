import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { Access, Imports, type Member, type Scope, Writes } from '../common/access.js';
import { Db } from '../db/db.service.js';
import { brokerLabel } from '../investments/brokers.js';
import { InvestmentsService } from '../investments/investments.service.js';
import {
  businessOnly,
  TAX_FORMS,
  TAX_RATES,
  type TaxForm,
  taxOf,
  ikzeBenefit,
  limitState,
  type Payer,
  paidOf,
  ppkSplit,
  terms,
} from './relief.js';
import { OKI, PPK, RELIEF, RELIEF_SOURCES, reliefFor } from './relief-rules.js';
import { rulesFor } from './rules.js';
import { today } from '../common/dates.js';
import { grosze } from '../common/money.js';
import { locale, problem, says, tr } from '../i18n/texts.js';

export const ReliefSettings = z
  .object({
    form: z.enum(TAX_FORMS, says('tax.pickForm')),
    rate: z.number(),
    business: z.boolean(),
  })
  .refine((b) => (TAX_RATES[b.form] as readonly number[]).includes(b.rate), {
    path: ['rate'],
    ...says('tax.pickRate'),
  });
export type ReliefSettings = z.infer<typeof ReliefSettings>;

export const ReliefPaid = z.object({
  amount: z.number().min(0, says('common.amountNegative')).max(1e9, says('tax.amountTooLarge')).nullable(),
});
export type ReliefPaid = z.infer<typeof ReliefPaid>;

type Kind = 'ike' | 'ikze';

interface AccountRow {
  id: number;
  name: string;
  broker: string;
  brokerName: string | null;
  wrapper: Kind | 'ppk' | 'oki';
  owner: number | null;
}

@Injectable()
export class ReliefService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly investments: InvestmentsService,
  ) {}

  years() {
    return Object.keys(RELIEF)
      .map(Number)
      .sort((a, b) => b - a);
  }

  /**
   * Limits of one year for each person whose IKE, IKZE or PPK the member sees in full, and the member.
   * Deposits of an account seen only by its balance stay unknown, so such an account is left out.
   */
  async year(m: Member, year: number, day = today()) {
    const rules = reliefFor(year);
    if (!rules) {
      throw new NotFoundException(
        problem('tax.noLimitsPick', {
          year,
          first: Math.min(...this.years()),
          last: Math.max(...this.years()),
        }),
      );
    }
    const scope = await this.access.scope(m);
    const ids = scope.ids('broker', 'full');
    const [accounts, people, deposits, stated, settings, businesses] = await Promise.all([
      this.db.query<AccountRow>(
        `SELECT id, name, broker, broker_name AS "brokerName", wrapper, user_id AS owner FROM broker_accounts
         WHERE id = ANY($1::bigint[]) AND wrapper IN ('ike', 'ikze', 'ppk', 'oki') AND user_id IS NOT NULL ORDER BY id`,
        [ids],
      ),
      this.db.query<{ id: number; name: string }>(
        'SELECT id, name FROM users WHERE household_id = $1 ORDER BY id',
        [m.householdId],
      ),
      this.db.query<{
        accountId: number;
        date: string;
        amount: number;
        payer: Payer | null;
        comment: string;
      }>(
        `SELECT o.account_id AS "accountId", o.time::date::text AS date,
                round((o.amount * fx_rate(a.currency, o.time::date))::numeric, 2)::float8 AS amount,
                o.payer, o.comment
         FROM broker_ops o JOIN broker_accounts a ON a.id = o.account_id
         WHERE o.account_id = ANY($1::bigint[]) AND a.wrapper IN ('ike', 'ikze', 'ppk') AND o.type = 'deposit'
           AND o.amount > 0 AND o.time < make_date($2 + 1, 1, 1)`,
        [ids, year],
      ),
      this.db.query<{ accountId: number; amount: number }>(
        'SELECT account_id AS "accountId", amount::float8 AS amount FROM relief_paid WHERE account_id = ANY($1::bigint[]) AND year = $2',
        [ids, year],
      ),
      this.db.query<{
        userId: number;
        form: TaxForm | null;
        rate: number | null;
        business: boolean | null;
      }>(
        `SELECT t.user_id AS "userId", t.ikze_form AS form, t.ikze_rate::float8 AS rate, t.ikze_business AS business
         FROM tax_years t JOIN users u ON u.id = t.user_id WHERE t.year = $1 AND u.household_id = $2`,
        [year, m.householdId],
      ),
      this.db.query<{ id: number; userId: number; tax: TaxForm; lumpRate: number | null }>(
        'SELECT id, user_id AS "userId", tax, lump_rate::float8 AS "lumpRate" FROM businesses WHERE household_id = $1 ORDER BY id',
        [m.householdId],
      ),
    ]);
    const statedOf = new Map(stated.map((s) => [s.accountId, s.amount]));
    const settingsOf = new Map(settings.map((s) => [s.userId, s]));
    const okiOn = OKI !== null && year >= Number(OKI.start.slice(0, 4));
    const valued = accounts.some((a) => a.wrapper === 'ppk' || (okiOn && a.wrapper === 'oki'));
    const values = valued ? await this.values(scope) : new Map<number, number>();

    const shown = new Set(accounts.map((a) => a.owner!));
    if (m.whose === undefined || m.whose === null || m.whose === m.id) shown.add(m.id);

    const person = (p: { id: number; name: string }, tone: number) => {
      const own = accounts.filter((a) => a.owner === p.id);
      const me = p.id === m.id;
      const firms = businesses.filter((b) => b.userId === p.id);
      const firm = firms.find((b) => me || scope.whole.allows('business', b.id, 'full'));
      // A business the member does not see leaves no trace: its owner looks like a person without one.
      const saved = firms.length && !firm ? undefined : settingsOf.get(p.id);
      const { form, rate } = saved?.form
        ? taxOf(saved.form, saved.rate)
        : taxOf(firm?.tax ?? 'scale', firm?.lumpRate ?? null);
      const business = rules.ikze.business !== null && (businessOnly(form) || (saved?.business ?? !!firm));
      const wrap = (kind: Kind, limit: number) => {
        const list = own.filter((a) => a.wrapper === kind);
        if (!list.length && !me) return null;
        const rows = list.map((a) => {
          const counted = deposits
            .filter((d) => d.accountId === a.id && d.date.startsWith(String(year)))
            .reduce((s, d) => s + grosze(d.amount), 0);
          const own = statedOf.get(a.id) ?? null;
          return {
            id: a.id,
            name: a.name,
            broker: brokerLabel(a.broker, a.brokerName),
            counted: counted / 100,
            stated: own,
            paid: paidOf(counted / 100, own),
            canChange: scope.allows('broker', a.id, 'write'),
          };
        });
        return {
          ...limitState(
            rows.reduce((s, r) => s + r.paid, 0),
            limit,
          ),
          accounts: rows,
        };
      };
      const ikzeLimit = business ? rules.ikze.business! : rules.ikze.limit;
      const ikze = wrap('ikze', ikzeLimit);
      return {
        id: p.id,
        name: p.name,
        tone,
        me,
        settings: { form, rate, business, saved: !!saved },
        ike: wrap('ike', rules.ike.limit),
        ikze: ikze && {
          ...ikze,
          benefit: ikzeBenefit(ikze.paid, ikze.limit, rate),
          fullBenefit: ikzeBenefit(ikze.limit, ikze.limit, rate),
        },
        ppk: own
          .filter((a) => a.wrapper === 'ppk')
          .map((a) => ({
            id: a.id,
            name: a.name,
            broker: brokerLabel(a.broker, a.brokerName),
            value: values.get(a.id) ?? null,
            ...ppkSplit(
              deposits.filter((d) => d.accountId === a.id),
              year,
            ),
          })),
        oki: okiOn
          ? own
              .filter((a) => a.wrapper === 'oki')
              .map((a) => {
                const value = values.get(a.id) ?? 0;
                return {
                  id: a.id,
                  name: a.name,
                  broker: brokerLabel(a.broker, a.brokerName),
                  value,
                  above: Math.max(Math.round((value - OKI!.investments) * 100), 0) / 100,
                };
              })
          : [],
      };
    };

    const pit = rulesFor(year)?.deadline ?? `${year + 1}-04-30`;
    return {
      year,
      years: this.years(),
      today: day,
      deadline: `${year}-12-31`,
      terms: terms(year, day, pit, OKI?.start ?? null),
      limits: {
        ike: rules.ike.limit,
        ikze: rules.ikze.limit,
        ikzeBusiness: rules.ikze.business,
        rates: TAX_RATES,
      },
      ppk: PPK,
      oki: OKI && {
        start: OKI.start,
        investments: OKI.investments,
        savings: OKI.savings,
        rate: OKI.rate[year] ?? null,
        url: OKI.url,
      },
      sources: [
        ...[...rules.sources, ...RELIEF_SOURCES].map(({ rule, url }) => ({ rule, url })),
        ...(OKI
          ? [
              {
                rule: tr('tax.ruleOki', {
                  start: OKI.start.split('-').reverse().join('.'),
                  investments: OKI.investments.toLocaleString(locale()),
                  savings: OKI.savings.toLocaleString(locale()),
                }),
                url: OKI.url,
              },
            ]
          : []),
      ],
      people: people.map(person).filter((p) => shown.has(p.id)),
    };
  }

  /** Values of the accounts seen in full today, as on the investments page. */
  private async values(scope: Scope) {
    const p = await this.investments.portfolio(scope);
    return new Map(p.accounts.map((a) => [a.id, a.value]));
  }

  /** The person's own rate and business: they decide the IKZE deduction and limit only for them. */
  @Imports()
  async saveSettings(m: Member, year: number, b: ReliefSettings) {
    if (!reliefFor(year)) throw new NotFoundException(problem('tax.noLimits', { year }));
    await this.db.query(
      `INSERT INTO tax_years (user_id, year, ikze_rate, ikze_business, ikze_form) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, year) DO UPDATE SET ikze_rate = $3, ikze_business = $4, ikze_form = $5`,
      [m.id, year, b.rate, b.business || businessOnly(b.form), b.form],
    );
  }

  /** Deposits of a year typed in for an account; `null` goes back to the ones counted from operations. */
  @Writes()
  async savePaid(m: Member, accountId: number, year: number, b: ReliefPaid) {
    (await this.access.scope(m)).need('broker', accountId, 'write');
    if (!reliefFor(year)) throw new NotFoundException(problem('tax.noLimits', { year }));
    if (b.amount === null) {
      await this.db.query('DELETE FROM relief_paid WHERE account_id = $1 AND year = $2', [accountId, year]);
      return;
    }
    const row = await this.db.one<{ wrapper: string }>('SELECT wrapper FROM broker_accounts WHERE id = $1', [
      accountId,
    ]);
    if (row?.wrapper !== 'ike' && row?.wrapper !== 'ikze') {
      throw new BadRequestException(problem('tax.depositsOnlyRelief'));
    }
    await this.db.query(
      `INSERT INTO relief_paid (account_id, year, amount) VALUES ($1, $2, $3)
       ON CONFLICT (account_id, year) DO UPDATE SET amount = $3`,
      [accountId, year, b.amount],
    );
  }
}
