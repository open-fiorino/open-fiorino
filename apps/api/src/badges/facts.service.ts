import { Injectable } from '@nestjs/common';
import { normalizeText } from '../bank/engine.js';
import { assign, type Bill, billState, ended, type Tx } from '../bills/engine.js';
import {
  Access,
  countedParts,
  countedTx,
  inPln,
  type Member,
  personalRow,
  type Role,
  type Scope,
  seenTx,
} from '../common/access.js';
import { addDays, shiftMonth, today } from '../common/dates.js';
import { Db } from '../db/db.service.js';
import { EnvelopesService } from '../envelopes/envelopes.service.js';
import { quoteOf, valuate } from '../investments/engine.js';
import { InvestmentsService, pnlOf } from '../investments/investments.service.js';
import { type AssetClass, cashOf, classOf, deviation, type Region, regionOf } from '../investments/mix.js';
import { ownTransfers } from '../investments/paid-in.js';
import { LayoutService } from '../layout/layout.service.js';
import { LoansService } from '../loans/loans.service.js';
import { FxRates } from '../prices/fx.js';
import { type BankHistory, balanceAt, investAt, knownSince } from '../reports/engine.js';
import { ReliefService } from '../tax/relief.service.js';
import { LIMITS } from './catalogue.js';
import { lastDay, monthOf, monthsBetween } from './months.js';
import { type LoanFacts, owed } from './rules-debts.js';
import { amountAt } from '../envelopes/engine.js';
import { type HomeFacts, type Jar, type Moved, type PersonFacts, usualSpending } from './rules-home.js';
import type { Asset, InvestingFacts } from './rules-investing.js';

export interface Person {
  id: number;
  role: Role;
  since: string;
}

/** What people do in the app that only a note says. */
export type Deed = 'month' | 'year' | 'export' | 'offPlan' | 'onPlan';

/** Gold and other metals by the name of the fund; not mines, not banks with gold in their name. */
const METAL = /\b(gold|silver|platinum|palladium|precious metals?|zlot\w*|srebr\w*)\b/;
const NOT_METAL = /\b(min(e|es|ers|ing)|producers?|sachs|bank|royalt\w+)\b/;
export const isMetal = (assetClass: AssetClass, name: string) => {
  const plain = normalizeText(name);
  return assetClass === 'fund' && METAL.test(plain) && !NOT_METAL.test(plain);
};

/** Reads what the rules of badges and streaks need, with the calculations the screens use. */
@Injectable()
export class BadgeFacts {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly investments: InvestmentsService,
    private readonly loans: LoansService,
    private readonly envelopes: EnvelopesService,
    private readonly relief: ReliefService,
    private readonly layout: LayoutService,
    private readonly rates: FxRates,
  ) {}

  people(householdId: number): Promise<Person[]> {
    return this.db.query<Person>(
      `SELECT id, role, created_at::date::text AS since FROM users
       WHERE household_id = $1 AND disabled_at IS NULL ORDER BY id`,
      [householdId],
    );
  }

  /** Accounts every adult of the home sees in full: badges of the home must not tell of any other. */
  async common(householdId: number, people: Person[]): Promise<Scope | null> {
    const adults = people.filter((p) => p.role !== 'child').toSorted((a, b) => order(a.role) - order(b.role));
    const scopes = await Promise.all(
      adults.map((p) => this.access.scope({ id: p.id, role: p.role, householdId, whose: null })),
    );
    const [first, ...others] = scopes;
    return first ? first.seenByAll(others) : null;
  }

  async home(
    scope: Scope,
    people: Person[],
    badges: ReadonlyMap<number, number>,
    keptBefore: ReadonlySet<string>,
  ): Promise<{ facts: HomeFacts; loans: LoanFacts[]; onTime: string[]; overpaid: string[] }> {
    const day = today();
    const { householdId, member } = scope;
    const bank = scope.home();
    const [accounts, days, months, plans, deeds, jars, imports, outcomes, invest, layout, firsts, fresh] =
      await Promise.all([
        this.db.query<{
          id: number;
          kind: 'bank' | 'broker';
          owner: number | null;
          since: string;
          wrapper: string | null;
          currency: string;
          balance: number | null;
          balanceDate: string | null;
          name: string;
        }>(
          `SELECT id, 'bank' AS kind, user_id AS owner, created_at::date::text AS since, NULL AS wrapper, currency,
                  balance, balance_date::text AS "balanceDate", name FROM bank_accounts WHERE id = ANY($1::bigint[])
           UNION ALL
           SELECT id, 'broker', user_id, created_at::date::text, wrapper, currency, NULL, NULL, name
           FROM broker_accounts WHERE id = ANY($2::bigint[])`,
          [bank, scope.ids('broker')],
        ),
        this.db.query<{ accountId: number; date: string; amount: number }>(
          `SELECT account_id AS "accountId", date, sum(amount) AS amount FROM ${seenTx('$2')} t
           WHERE account_id = ANY($1::bigint[]) GROUP BY 1, 2 ORDER BY 2`,
          [bank, member.id],
        ),
        this.months(bank, member.id, day),
        this.db.query<{ month: string }>(
          `SELECT DISTINCT to_char(p.month, 'YYYY-MM') AS month FROM envelope_plans p
           JOIN envelopes e ON e.id = p.envelope_id WHERE e.household_id = $1 AND p.month <= $2::date ORDER BY 1`,
          [householdId, day],
        ),
        this.db.query<{ deed: Deed; key: string; by: number; on: string }>(
          `SELECT deed, key, user_id AS by, done_at::date::text AS on FROM badge_deeds
           WHERE household_id = $1 AND deed IN ('month', 'export') ORDER BY done_at`,
          [householdId],
        ),
        this.jars(householdId),
        this.db.query<{ accountId: number; from: string; to: string }>(
          `SELECT bank_account_id AS "accountId", date_from::text AS from, date_to::text AS to FROM imports
           WHERE bank_account_id = ANY($1::bigint[]) AND date_from IS NOT NULL AND date_to IS NOT NULL`,
          [bank],
        ),
        this.loans.outcomes(scope),
        this.investments.load(scope.ids('broker'), {}),
        this.layout.get(member),
        this.db.first<{ bank: string | null; broker: string | null; loan: string | null }>(
          `SELECT (SELECT min(date)::text FROM bank_tx WHERE account_id = ANY($1::bigint[])) AS bank,
                  (SELECT min(time)::date::text FROM broker_ops WHERE account_id = ANY($2::bigint[])) AS broker,
                  (SELECT min(created_at)::date::text FROM loans WHERE id = ANY($3::bigint[])) AS loan`,
          [bank, scope.ids('broker'), scope.ids('loan')],
        ),
        this.db.query<{ month: string }>(
          `SELECT DISTINCT to_char(date, 'YYYY-MM') AS month FROM bank_tx
           WHERE account_id = ANY($1::bigint[]) AND source = 'file' ORDER BY 1`,
          [bank],
        ),
      ]);

    const unknown = plans.map((p) => p.month).filter((m) => !keptBefore.has(m) && m < monthOf(day));
    const now = await this.envelopes.kept(scope, unknown);
    const kept: HomeFacts['plans'] = plans.map(({ month }) => ({
      month,
      kept: keptBefore.has(month) || now.has(month),
    }));

    const loans: LoanFacts[] = outcomes.map(({ loan, plain, overpaid, rates }) => ({
      amount: loan.amount,
      from: loan.signed ?? loan.payouts[0]?.date ?? `${shiftMonth(monthOf(loan.firstDue), -1)}-01`,
      rows: loan.rows,
      plain,
      overpaid,
      rates: loan.rateType === 'fixed' ? rates : [],
      rate: loan.rate,
    }));
    const bankAccounts = accounts.filter((a) => a.kind === 'bank');
    const wealth = await this.wealth(bankAccounts, days, invest.result.points, day);
    const { quiet, stopped } = await this.quiet(scope, bank, imports, day);

    return {
      loans,
      onTime: await this.onTime(scope, day),
      overpaid: [...new Set(loans.flatMap((l) => l.overpaid.map((o) => monthOf(o.date))))],
      facts: {
        today: day,
        people: people.map((p) => ({
          id: p.id,
          since: p.since,
          child: p.role === 'child',
          badges: badges.get(p.id) ?? 0,
        })),
        pillars: [
          ...(layout.features.saving.on ? [firsts.bank] : []),
          ...(layout.features.investing.on ? [firsts.broker] : []),
          ...(layout.features.loans.on ? [firsts.loan] : []),
        ],
        accounts: accounts.map(({ owner, since }) => ({ owner, since })),
        months,
        plans: kept,
        firstPlan: plans[0] ? `${plans[0].month}-01` : null,
        fresh: fresh.map((f) => f.month),
        jars: jars.map(({ made, target, initial, moves }) => ({
          made,
          initial,
          moves,
          target: target ?? Infinity,
        })),
        quiet,
        ended: stopped,
        wealth,
        debts: Object.fromEntries(
          wealth.map((w) => [w.day, loans.reduce((s, l) => s + (l.from <= w.day ? owed(l, w.day) : 0), 0)]),
        ),
        summaries: deeds.filter((d) => d.deed === 'month').map((d) => ({ month: d.key, by: d.by, on: d.on })),
        copied: deeds.find((d) => d.deed === 'export')?.on ?? null,
        retirement: accounts.flatMap((a) =>
          (a.wrapper === 'ike' || a.wrapper === 'ikze') && a.owner !== null
            ? [{ owner: a.owner, since: a.since }]
            : [],
        ),
      },
    };
  }

  /** Income and spending of full months covered by transactions, oldest first. */
  private async months(bank: number[], viewer: number, day: string): Promise<HomeFacts['months']> {
    if (!bank.length) return [];
    const [sums, parts, span] = await Promise.all([
      this.db.query<{ month: string; income: number; expenses: number }>(
        `SELECT to_char(t.date, 'YYYY-MM') AS month, coalesce(sum(${inPln('t', '$2')}) FILTER (WHERE t.amount > 0), 0) AS income,
                coalesce(sum(-${inPln('t', '$2')}) FILTER (WHERE t.amount < 0), 0) AS expenses
         FROM ${countedTx('$2')} t WHERE t.account_id = ANY($1::bigint[]) AND NOT t.transfer GROUP BY 1 ORDER BY 1`,
        [bank, viewer],
      ),
      this.db.query<{ month: string; loose: number; count: number }>(
        `SELECT to_char(p.date, 'YYYY-MM') AS month, count(*) FILTER (WHERE p.category_id IS NULL) AS loose,
                count(*) AS count
         FROM ${countedParts('$2')} p
         WHERE p.account_id = ANY($1::bigint[]) AND NOT p.transfer AND p.amount < 0 GROUP BY 1`,
        [bank, viewer],
      ),
      this.db.first<{ from: string | null; to: string | null }>(
        'SELECT min(date)::text AS from, max(date)::text AS to FROM bank_tx WHERE account_id = ANY($1::bigint[])',
        [bank],
      ),
    ]);
    const { from, to } = span;
    if (!from || !to) return [];
    return sums
      .filter(({ month: m }) => {
        const end = lastDay(m);
        // The first days of a month and the last ones may have no transaction at all.
        return from <= `${m}-05` && end < day && to >= addDays(end, -5);
      })
      .map((s) => {
        const p = parts.find((x) => x.month === s.month);
        return { ...s, loose: p?.loose ?? 0, count: p?.count ?? 0 };
      });
  }

  private async wealth(
    accounts: {
      id: number;
      name: string;
      currency: string;
      balance: number | null;
      balanceDate: string | null;
    }[],
    days: { accountId: number; date: string; amount: number }[],
    points: Parameters<typeof pnlOf>[0][],
    day: string,
  ): Promise<HomeFacts['wealth']> {
    const history: (BankHistory & { currency: string })[] = accounts.flatMap((a) =>
      a.balance === null || a.balanceDate === null
        ? []
        : [
            {
              id: a.id,
              name: a.name,
              currency: a.currency,
              balance: a.balance,
              balanceDate: a.balanceDate,
              days: days.filter((d) => d.accountId === a.id),
            },
          ],
    );
    const since = [days[0]?.date, points[0]?.date, ...history.map((h) => h.balanceDate)]
      .filter((d): d is string => !!d)
      .sort()[0];
    if (!since) return [];
    const rate = await this.rates.load(
      history.map((h) => h.currency),
      true,
    );
    const known = history.map((h) => ({ h, from: knownSince(h) }));
    const invested = points.map((p) => ({ date: p.date, value: p.value, pnl: 0 }));
    return monthsBetween(monthOf(since), monthOf(day)).map((month) => {
      const at = lastDay(month) < day ? lastDay(month) : day;
      let bank: number | null = null;
      for (const { h, from } of known) {
        const r = rate(h.currency, at);
        // An account not known yet can only add to the sum.
        if (r === null || (from !== null && at < from)) continue;
        bank = (bank ?? 0) + balanceAt(h, at) * r;
      }
      return { month, day: at, bank, invested: investAt(invested, at).value };
    });
  }

  /** Days without spending outside regular payments, of those covered by files, and payments that stopped. */
  private async quiet(
    scope: Scope,
    bank: number[],
    imports: { accountId: number; from: string; to: string }[],
    day: string,
  ) {
    const viewer = scope.member.id;
    const [rows, bills, ends] = await Promise.all([
      this.db.query<{
        id: number;
        accountId: number;
        date: string;
        amount: number;
        description: string;
        counterparty: string;
        personal: boolean;
      }>(
        `SELECT t.id, t.account_id AS "accountId", t.date, t.amount, t.description, t.counterparty,
                ${personalRow('t')} AS personal
         FROM ${countedTx('$2')} t WHERE t.account_id = ANY($1::bigint[]) AND NOT t.transfer AND t.amount < 0`,
        [bank, viewer],
      ),
      this.db.query<Bill>(
        `SELECT id, account_id AS "accountId", kind, pattern, amount, cycle, anchor FROM bills
         WHERE household_id = $1 AND status = 'active' AND kind = 'payment'
           AND (account_id IS NULL OR account_id = ANY($2::bigint[]))`,
        [scope.householdId, bank],
      ),
      this.db.query<{ id: number; end: string | null }>(
        'SELECT account_id AS id, max(date)::text AS end FROM bank_tx WHERE account_id = ANY($1::bigint[]) GROUP BY 1',
        [bank],
      ),
    ]);
    const txs = rows
      .filter((t) => !t.personal)
      .map(
        (t) =>
          ({
            id: t.id,
            accountId: t.accountId,
            date: t.date,
            amount: t.amount,
            text: normalizeText(`${t.description} ${t.counterparty}`),
          }) as Tx,
      );
    const charges = assign(bills, txs);
    const endOf = new Map(ends.map((e) => [e.id, e.end]));
    const stopped = bills.flatMap((b) => {
      const mine = charges.get(b.id)!;
      const last = mine.at(-1)?.date;
      const end = b.accountId ? endOf.get(b.accountId) : null;
      if (mine.length < 3 || !last || !end || !ended(last, b.cycle, end)) return [];
      return [billState(b, mine, end, addDays(end, 1), end).missed ?? end];
    });

    const span = imports.map((i) => i.from).sort()[0];
    if (!span) return { quiet: [], stopped };
    const regular = new Set([...charges.values()].flat().map((t) => t.id));
    const loans = await this.loans.installments(scope, span, day, txs);
    for (const l of loans) if (l.txId !== null) regular.add(l.txId);
    const spent = new Set(txs.filter((t) => !regular.has(t.id)).map((t) => t.date));
    // A purchase hidden from someone is known only by its month.
    const unsure = new Set(rows.filter((t) => t.personal).map((t) => monthOf(t.date)));
    const files = [...Map.groupBy(imports, (i) => i.accountId).values()];
    const quiet: string[] = [];
    for (let d = span; d < day; d = addDays(d, 1)) {
      if (spent.has(d) || unsure.has(monthOf(d))) continue;
      if (files.every((all) => all.some((i) => i.from <= d && d <= i.to))) quiet.push(d);
    }
    return { quiet, stopped };
  }

  /** Finished months in which every installment known to be due was paid at most three days late. */
  private async onTime(scope: Scope, day: string): Promise<string[]> {
    const due = await this.loans.installments(scope, '2000-01-01', addDays(`${monthOf(day)}-01`, -1));
    if (!due.length) return [];
    const paid = new Map(
      (
        await this.db.query<{ id: number; date: string }>(
          'SELECT id, date FROM bank_tx WHERE id = ANY($1::bigint[])',
          [due.flatMap((d) => d.txId ?? [])],
        )
      ).map((t) => [t.id, t.date]),
    );
    const good = (d: (typeof due)[number]) => {
      const on = d.txId === null ? undefined : paid.get(d.txId);
      return on !== undefined && on <= addDays(d.date, 3);
    };
    const months = Map.groupBy(due, (d) => monthOf(d.date));
    return [...months].filter(([, all]) => all.every(good)).map(([m]) => m);
  }

  /** Jars of the home with every move of money. The monthly amounts come on the first day, from nobody in person. */
  private async jars(householdId: number) {
    const day = today();
    const [jars, moves, plans, [home]] = await Promise.all([
      this.db.query<
        Omit<Jar, 'moves' | 'target'> & {
          id: number;
          target: number | null;
          due: string | null;
          start: string;
          userId: number | null;
          by: number | null;
        }
      >(
        `SELECT id, created_at::date::text AS made, target, initial, due, to_char(start, 'YYYY-MM') AS start,
                user_id AS "userId", created_by AS by FROM jars WHERE household_id = $1`,
        [householdId],
      ),
      this.db.query<{ jarId: number; date: string; amount: number; by: number | null }>(
        `SELECT d.jar_id AS "jarId", d.date, d.amount, d.user_id AS by FROM jar_deposits d
         JOIN jars j ON j.id = d.jar_id WHERE j.household_id = $1
         UNION ALL
         SELECT to_jar, created_at::date, amount, user_id FROM envelope_moves
         WHERE household_id = $1 AND to_jar IS NOT NULL
         UNION ALL
         SELECT from_jar, created_at::date, -amount, user_id FROM envelope_moves
         WHERE household_id = $1 AND from_jar IS NOT NULL ORDER BY 2`,
        [householdId],
      ),
      this.db.query<{ jarId: number; month: string; amount: number }>(
        `SELECT p.jar_id AS "jarId", to_char(p.month, 'YYYY-MM') AS month, p.amount FROM jar_plans p
         JOIN jars j ON j.id = p.jar_id WHERE j.household_id = $1`,
        [householdId],
      ),
      this.db.query<{ start: string | null }>(
        `SELECT to_char(plan_from, 'YYYY-MM') AS start FROM households WHERE id = $1`,
        [householdId],
      ),
    ]);
    return jars.map((j) => {
      const own: Moved[] = moves.filter((m) => m.jarId === j.id);
      const set = plans.filter((p) => p.jarId === j.id);
      const first = home?.start && home.start > j.start ? home.start : j.start;
      for (let m = first; m <= monthOf(day); m = shiftMonth(m, 1)) {
        const amount = amountAt(set, m);
        if (amount > 0) own.push({ date: `${m}-01`, amount, by: null });
      }
      return { ...j, moves: own.toSorted((a, b) => a.date.localeCompare(b.date)) };
    });
  }

  /** One person: money only from accounts they own. `earning`: months in which more came in than went out. */
  async person(m: Member): Promise<{ facts: PersonFacts; saved: string[] }> {
    const scope = await this.access.scope({ ...m, whose: null });
    const day = today();
    const bank = scope.own('bank').filter((id) => !scope.isBusiness(id));
    const broker = scope.own('broker');
    const [me, file, invited, review, jars, rates, months, moves, incomes, balances] = await Promise.all([
      this.db.first<{ since: string; second: boolean }>(
        'SELECT created_at::date::text AS since, totp_secret IS NOT NULL AS second FROM users WHERE id = $1',
        [m.id],
      ),
      this.db.first<{ on: string | null }>(
        `SELECT min(created_at)::date::text AS on FROM imports
         WHERE bank_account_id = ANY($1::bigint[]) OR broker_account_id = ANY($2::bigint[])`,
        [scope.own('bank'), broker],
      ),
      this.db.query<{ on: string }>(
        `SELECT min(i.created_at)::date::text AS on
         FROM (SELECT used_by, created_by FROM invites UNION ALL SELECT used_by, created_by FROM app_invites) v
         JOIN imports i ON i.user_id = v.used_by WHERE v.created_by = $1 GROUP BY v.used_by`,
        [m.id],
      ),
      this.db.first<{ on: string | null }>(
        `SELECT min(done_at)::date::text AS on FROM badge_deeds WHERE user_id = $1 AND deed = 'year'`,
        [m.id],
      ),
      this.jars(m.householdId),
      this.rates.load(['EUR'], true),
      this.months(bank, m.id, day),
      this.db.query<{ date: string; amount: number }>(
        `SELECT t.date, -${inPln('t', '$2')} AS amount FROM ${seenTx('$2')} t
         WHERE t.account_id = ANY($1::bigint[]) AND t.transfer AND t.amount < 0 AND ${inPln('t', '$2')} IS NOT NULL ORDER BY 1`,
        [bank, m.id],
      ),
      this.db.query<{ date: string; amount: number }>(
        `SELECT t.date, ${inPln('t', '$2')} AS amount FROM ${countedTx('$2')} t
         WHERE t.account_id = ANY($1::bigint[]) AND NOT t.transfer AND t.amount > 0 AND ${inPln('t', '$2')} IS NOT NULL`,
        [bank, m.id],
      ),
      this.db.query<{ bank: string; balance: number | null; on: string }>(
        `SELECT coalesce(nullif(bank, ''), name) AS bank, balance * fx_rate(currency, $2::date) AS balance,
                coalesce(balance_date, $2::date)::text AS on
         FROM bank_accounts WHERE id = ANY($1::bigint[]) AND NOT cash`,
        [bank, day],
      ),
    ]);
    const deposits = await this.deposits(broker);
    const inJars = jars.flatMap((j) => j.moves.filter((d) => d.by === m.id && d.amount > 0));
    const setAside = [...inJars, ...deposits].map(({ date, amount }) => ({ date, amount }));
    const euro = rates('EUR', day);
    return {
      facts: {
        today: day,
        child: m.role === 'child',
        since: me.since,
        firstFile: file.on,
        invited: invited.map((i) => i.on),
        secondStep: me.second ? day : null,
        yearReview: review.on,
        jars: jars
          .filter((j) => j.by === m.id || j.userId === m.id)
          .map((j) => ({
            made: j.made,
            mine: j.userId === m.id,
            dated: j.due !== null,
            firstDeposit: j.initial > 0 ? j.made : (j.moves.find((d) => d.amount > 0)?.date ?? null),
          })),
        setAside,
        transfers: moves,
        incomes,
        balances,
        guarantee: euro === null ? null : LIMITS.guaranteeEur * euro,
      },
      saved: [
        ...new Set([
          ...setAside.map((s) => monthOf(s.date)),
          ...months.filter((x) => x.income > x.expenses).map((x) => x.month),
        ]),
      ],
    };
  }

  /** Own money paid to a broker from outside, in zloty; not from the employer or the state. */
  private async deposits(broker: number[]) {
    const ops = await this.db.query<{
      accountId: number;
      type: string;
      date: string;
      amount: number;
      currency: string;
      wrapper: string;
      payer: string | null;
    }>(
      `SELECT o.account_id AS "accountId", o.type, o.time::date::text AS date, o.amount, a.currency, a.wrapper, o.payer
       FROM broker_ops o JOIN broker_accounts a ON a.id = o.account_id
       WHERE o.account_id = ANY($1::bigint[]) AND o.type IN ('deposit', 'withdrawal') ORDER BY o.time, o.id`,
      [broker],
    );
    const rate = await this.rates.load(
      ops.map((o) => o.currency),
      true,
    );
    const moved = ownTransfers(ops, (c, d) => rate(c, d) ?? 0);
    return ops.flatMap((o) => {
      const r = rate(o.currency, o.date);
      if (o.type !== 'deposit' || o.amount <= 0 || moved.has(o) || r === null) return [];
      if (o.payer === 'employer' || o.payer === 'state') return [];
      return [{ date: o.date, amount: o.amount * r, wrapper: o.wrapper }];
    });
  }

  /** `waiting`: prices are still on their way, so results are not known yet. */
  async investing(
    m: Member,
    months: HomeFacts['months'],
  ): Promise<{ facts: InvestingFacts; offPlan: number | null; waiting: boolean } | null> {
    const scope = await this.access.scope({ ...m, whose: m.id });
    const ids = scope.own('broker');
    if (!ids.length) return null;
    const day = today();
    const [data, accounts, notes, plan, prices, deposits, back] = await Promise.all([
      this.investments.load(ids, {}),
      this.db.query<{ id: number; wrapper: string; broker: string; since: string }>(
        `SELECT a.id, a.wrapper, a.broker || ':' || coalesce(a.broker_name, '') AS broker,
                least(a.created_at::date, (SELECT min(o.time)::date FROM broker_ops o WHERE o.account_id = a.id))::text AS since
         FROM broker_accounts a WHERE a.id = ANY($1::bigint[])`,
        [ids],
      ),
      this.db.query<{ id: number; assetClass: AssetClass | null; region: Region | null }>(
        'SELECT instrument_id AS id, asset_class AS "assetClass", region FROM instrument_notes WHERE household_id = $1',
        [m.householdId],
      ),
      this.db.one<Record<AssetClass, number>>(
        'SELECT stock, fund, bond, cash FROM portfolio_plans WHERE household_id = $1 AND stock IS NOT NULL',
        [m.householdId],
      ),
      this.db.query<{ year: number; value: number }>(
        `SELECT left(month, 4)::int AS year, value FROM price_index WHERE month LIKE '%-12'`,
      ),
      this.deposits(ids),
      this.db.one<{ on: string }>(
        `SELECT done_at::date::text AS on FROM badge_deeds WHERE user_id = $1 AND deed = 'onPlan'`,
        [m.id],
      ),
    ]);
    const { result, instruments, ops, fx } = data;
    const noted = new Map(notes.map((n) => [n.id, n]));
    const assets = new Map<number, Asset & { value: number }>();
    const byInstrument = Map.groupBy(
      ops.filter((o) => o.instrumentId !== null),
      (o) => o.instrumentId!,
    );
    for (const [id, own] of byInstrument) {
      const i = instruments.get(id)!;
      const note = noted.get(id);
      const assetClass = classOf(i.kind, note?.assetClass ?? null, i.name);
      const line = valuate(own, new Map([[id, i]]), fx, day);
      const ends = new Map<string, { month: string; value: number; cost: number }>();
      for (const p of line.points)
        ends.set(monthOf(p.date), {
          month: monthOf(p.date),
          value: p.value - p.stated,
          cost: p.cost - p.stated,
        });
      const now = line.points.at(-1);
      assets.set(id, {
        assetClass,
        region: regionOf(i.symbol, assetClass, note?.region ?? null),
        currency: quoteOf(i) ?? 'PLN',
        metal: isMetal(assetClass, i.name),
        months: [...ends.values()].filter((e) => e.value > 0.005),
        lots: line.holdings.flatMap((h) => h.lots.map((l) => ({ date: l.date }))),
        held: (now?.value ?? 0) > 0.005,
        value: now ? now.value - now.stated : 0,
      });
    }
    const cash = ids.reduce<number | null>((sum, id) => {
      const own = ops.filter((o) => o.accountId === id);
      const free = cashOf(
        own,
        own.some((o) => o.instrumentId !== null && result.oversold.includes(o.instrumentId)),
      );
      return free === null ? sum : (sum ?? 0) + free * fx(own[0]?.currency ?? 'PLN', day);
    }, null);
    const redeemed = new Set(ops.filter((o) => o.redemption).map((o) => o.id));
    const waiting = [...instruments.values()].some((i) => i.priceStatus === 'pending');
    return {
      waiting,
      offPlan: plan ? farthest([...assets.values()], cash ?? 0, plan) : null,
      facts: {
        today: day,
        accounts,
        whole: !waiting && !result.oversold.length,
        days: result.points.map((p) => ({
          date: p.date,
          value: p.value,
          pnl: pnlOf(p, 'total'),
          stated: p.stated,
        })),
        trades: result.trades.map((t) => ({
          date: t.date,
          type: t.type,
          amount: Math.abs(t.amount),
          assetClass: assets.get(t.instrumentId)?.assetClass ?? 'stock',
          redemption: redeemed.has(t.id),
        })),
        assets: [...assets.values()],
        cash,
        dividend: ops.find((o) => o.type === 'dividend' && o.amount > 0)?.date ?? null,
        deposits,
        limits: await this.limits(m, day),
        spending: usualSpending(months, monthOf(day)),
        prices: Object.fromEntries(prices.map((p) => [p.year, p.value])),
        backOnPlan: back?.on ?? null,
      },
    };
  }

  private async limits(m: Member, day: string): Promise<InvestingFacts['limits']> {
    const out: InvestingFacts['limits'] = [];
    for (const year of this.relief.years().filter((y) => y <= Number(day.slice(0, 4)))) {
      const me = (await this.relief.year({ ...m, whose: m.id }, year, day)).people.find((p) => p.id === m.id);
      for (const kind of ['ike', 'ikze'] as const) {
        const state = me?.[kind];
        if (state?.accounts.length) out.push({ year, kind, paid: state.paid, limit: state.limit });
      }
    }
    return out;
  }
}

const order = (r: Role) => ['owner', 'importer', 'viewer', 'child'].indexOf(r);

/** The largest distance of a class from the plan, in points of percent; null without anything held. */
function farthest(
  assets: { assetClass: AssetClass; value: number }[],
  cash: number,
  plan: Record<AssetClass, number>,
): number | null {
  const whole = assets.reduce((s, a) => s + a.value, 0) + cash;
  if (whole <= 0.005) return null;
  const share = (c: AssetClass) =>
    (c === 'cash' ? cash : assets.filter((a) => a.assetClass === c).reduce((s, a) => s + a.value, 0)) / whole;
  return Math.max(
    ...(['stock', 'fund', 'bond', 'cash'] as const).map((c) => Math.abs(deviation(share(c), plan[c])!)),
  );
}
