import {
  type Bar,
  capital,
  dayOfMonth,
  inMonthNamed,
  longMonth,
  money,
  monthsOf,
  type Option,
  percent,
  shortMonth,
} from '../../ui';
import { locale, tr } from '../../core/i18n';

export type TaxForm = 'scale' | 'linear' | 'lump';
export type ZusKind = 'start' | 'preferential' | 'small_plus' | 'full';
export type VatKind = 'exempt' | 'monthly' | 'quarterly';
export type PaymentKind = 'zus' | 'pit' | 'vat' | 'lease';

export interface Business {
  id: number;
  name: string;
  ownerId: number;
  owner: string;
  accountId: number | null;
  account: string | null;
  tax: TaxForm;
  lumpRate: number | null;
  zus: ZusKind;
  zusBase: number | null;
  sickness: boolean;
  vat: VatKind;
  level: 'full' | 'balance';
  canChange: boolean;
}

export interface BusinessAccount {
  id: number;
  name: string;
  businessId: number | null;
}

export interface BusinessList {
  businesses: Business[];
  accounts: BusinessAccount[];
  lumpRates: number[];
  canAdd: boolean;
}

export interface Payment {
  kind: PaymentKind;
  date: string;
  amount: number;
  name: string;
  period: string | null;
  covered: boolean;
  missing: number;
}

export interface Lease {
  id: number;
  name: string;
  lessor: string;
  firstDue: string;
  months: number;
  installment: number;
  buyout: number;
  paid: number;
  left: number;
  rest: number;
  next: string | null;
  end: string;
}

export interface PayoutMonth {
  month: string;
  revenue: number | null;
  payouts: number | null;
}

export interface PayoutHistory {
  months: PayoutMonth[];
  revenue: number;
  payouts: number;
  share: number | null;
}

export interface FullView {
  rules: { year: number; sources: { rule: string; url: string }[] } | null;
  disclaimer: string;
  reserve: number;
  costs: number;
  buffer: number | null;
  safe: number | null;
  payments: Payment[];
  leases: Lease[];
  history: PayoutHistory;
}

export interface BusinessDetails {
  /** The name of its account comes only with the list. */
  business: Omit<Business, 'account'>;
  day: string;
  month: string;
  balance: number | null;
  balanceDate: string | null;
  payout: number;
  full: FullView | null;
}

export const TAX_FORMS: Option<TaxForm>[] = [
  { value: 'scale', label: tr('business.taxScale') },
  { value: 'linear', label: tr('business.taxLinear') },
  { value: 'lump', label: tr('business.taxLump') },
];
export const ZUS_KINDS: Option<ZusKind>[] = [
  { value: 'start', label: tr('business.zusStart') },
  { value: 'preferential', label: tr('business.zusPreferential') },
  { value: 'small_plus', label: tr('business.zusSmallPlus') },
  { value: 'full', label: tr('business.zusFull') },
];
export const VAT_KINDS: Option<VatKind>[] = [
  { value: 'exempt', label: tr('business.vatExempt') },
  { value: 'monthly', label: tr('business.vatMonthly') },
  { value: 'quarterly', label: tr('business.vatQuarterly') },
];

const QUARTERS = ['I', 'II', 'III', 'IV'];

const monthIndex = (iso: string) => Number(iso.slice(5, 7)) - 1;

/** `8,5%` */
export const rate = (x: number) => `${x.toLocaleString(locale(), { maximumFractionDigits: 10 })}%`;

/** `skala podatkowa`, `podatek liniowy 19%`, `ryczałt 8,5%` */
export function taxLabel(b: Pick<Business, 'tax' | 'lumpRate'>): string {
  if (b.tax === 'lump')
    return b.lumpRate === null
      ? tr('business.lumpInline')
      : tr('business.lumpAtRate', { lumpRate: rate(b.lumpRate) });
  return b.tax === 'linear' ? tr('business.linearInline') : tr('business.scaleInline');
}

export const zusLabel = (z: ZusKind) => ZUS_KINDS.find((o) => o.value === z)?.label ?? '';
export const vatLabel = (v: VatKind) => VAT_KINDS.find((o) => o.value === v)?.label ?? '';

/** `w grudniu` from `2026-12`. */
export const inMonth = (iso: string) => inMonthNamed(monthIndex(iso));
/** `do maja 2028` */
export const until = (iso: string) =>
  tr('business.untilMonth', { name: monthsOf()[monthIndex(iso)], iso: iso.slice(0, 4) });

/** The line of the breakdown: `VAT do 25 stycznia`. */
export function dueName(p: Pick<Payment, 'kind' | 'date' | 'name'>): string {
  const what = {
    vat: 'VAT',
    pit: tr('business.taxAdvance'),
    zus: tr('business.zus'),
    lease: p.name,
  }[p.kind];
  return tr('business.dueBy', { what, date: dayOfMonth(p.date) });
}

/** Short name in the list of payments: `ZUS`, `Zaliczka PIT`, `VAT` or the lease. */
export function paymentName(p: Pick<Payment, 'kind' | 'name'>): string {
  return { zus: 'ZUS', pit: tr('business.pitAdvance'), vat: 'VAT', lease: p.name }[p.kind];
}

/** `grudzień 2026` from `2026-12`, `IV kwartał 2026` from `2026-Q4`. */
export function periodLabel(period: string): string {
  const q = /^(\d{4})-Q([1-4])$/.exec(period);
  if (q) return tr('business.quarterOf', { quarter: QUARTERS[Number(q[2]) - 1], year: q[1] });
  return longMonth(period);
}

/** What the payment is for: `Składki za grudzień 2026`, `Podatek za IV kwartał 2026`, `Rata leasingu`. */
export function paymentNote(p: Pick<Payment, 'kind' | 'period'>): string {
  if (p.kind === 'lease') return tr('business.leaseInstallment');
  if (!p.period) return p.kind === 'zus' ? tr('business.contributions') : tr('business.tax');
  return tr('business.paymentFor', {
    word: p.kind === 'zus' ? tr('business.contributions') : tr('business.tax'),
    period: periodLabel(p.period),
  });
}

/** Whether this month's payout to home leaves enough for taxes, ZUS and the reserve. */
export function payoutText(payout: number, safe: number, month: string): string {
  const when = inMonth(month);
  if (payout > 0 && safe >= 0) return tr('business.payoutFits', { when, payout: money(payout) });
  if (payout > 0)
    return tr('business.payoutTooLarge', {
      when,
      payout: money(payout),
      excess: money(Math.min(payout, -safe)),
    });
  if (safe >= 0) return tr('business.nothingPaidOut', { when: capital(when) });
  return tr('business.doNotPayOut', { safe: money(-safe) });
}

/** `19 z 36 rat spłaconych` */
export const leasePaid = (l: Pick<Lease, 'paid' | 'months'>) =>
  tr(l.months === 1 ? 'business.leaseProgressOne' : 'business.leaseProgress', {
    paid: l.paid,
    months: l.months,
  });

/** `zostało 17 rat`, `zostały 2 raty`, `została 1 rata`, `spłacony` */
export function leaseLeft(left: number): string {
  if (left === 0) return tr('business.paidOff');
  if (left === 1) return tr('business.oneLeft');
  const t = left % 10;
  const h = left % 100;
  return t >= 2 && t <= 4 && (h < 12 || h > 14)
    ? tr('business.fewLeft', { left })
    : tr('business.manyLeft', { left });
}

/** Net revenue as the outline, payouts to home inside; the month on screen still goes on. */
export function payoutBars(h: PayoutHistory, current: string): Bar[] {
  return h.months.map((m) => ({
    label: shortMonth(m.month),
    name: longMonth(m.month),
    value: m.revenue,
    part: m.revenue === null ? null : m.payouts,
    pending: m.month === current,
  }));
}

export function shareHeading(h: PayoutHistory): string {
  return h.share === null
    ? tr('business.incomeAndPayouts')
    : tr('business.homeShare', { share: percent(h.share, { digits: 0 }) });
}
