import { type Bar, longMonth, money, type Option, percent } from '../../ui';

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
  business: Business;
  day: string;
  month: string;
  balance: number | null;
  balanceDate: string | null;
  payout: number;
  full: FullView | null;
}

export const TAX_FORMS: Option<TaxForm>[] = [
  { value: 'scale', label: 'Skala podatkowa (12% i 32%)' },
  { value: 'linear', label: 'Podatek liniowy (19%)' },
  { value: 'lump', label: 'Ryczałt od przychodu' },
];
export const ZUS_KINDS: Option<ZusKind>[] = [
  { value: 'start', label: 'Ulga na start' },
  { value: 'preferential', label: 'Preferencyjny ZUS' },
  { value: 'small_plus', label: 'Mały ZUS Plus' },
  { value: 'full', label: 'Pełny ZUS' },
];
export const VAT_KINDS: Option<VatKind>[] = [
  { value: 'exempt', label: 'Zwolniony z VAT' },
  { value: 'monthly', label: 'Czynny, co miesiąc' },
  { value: 'quarterly', label: 'Czynny, co kwartał' },
];

const MONTHS = [
  'styczeń',
  'luty',
  'marzec',
  'kwiecień',
  'maj',
  'czerwiec',
  'lipiec',
  'sierpień',
  'wrzesień',
  'październik',
  'listopad',
  'grudzień',
];
const MONTHS_OF = [
  'stycznia',
  'lutego',
  'marca',
  'kwietnia',
  'maja',
  'czerwca',
  'lipca',
  'sierpnia',
  'września',
  'października',
  'listopada',
  'grudnia',
];
const MONTHS_IN = [
  'styczniu',
  'lutym',
  'marcu',
  'kwietniu',
  'maju',
  'czerwcu',
  'lipcu',
  'sierpniu',
  'wrześniu',
  'październiku',
  'listopadzie',
  'grudniu',
];
const MONTHS_SHORT = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
const QUARTERS = ['I', 'II', 'III', 'IV'];

const monthIndex = (iso: string) => Number(iso.slice(5, 7)) - 1;

/** `8,5%` */
export const rate = (x: number) => `${String(x).replace('.', ',')}%`;

/** `skala podatkowa`, `podatek liniowy 19%`, `ryczałt 8,5%` */
export function taxLabel(b: Pick<Business, 'tax' | 'lumpRate'>): string {
  if (b.tax === 'lump') return b.lumpRate === null ? 'ryczałt' : `ryczałt ${rate(b.lumpRate)}`;
  return b.tax === 'linear' ? 'podatek liniowy 19%' : 'skala podatkowa';
}

export const zusLabel = (z: ZusKind) => ZUS_KINDS.find((o) => o.value === z)?.label ?? '';
export const vatLabel = (v: VatKind) => VAT_KINDS.find((o) => o.value === v)?.label ?? '';
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** `25 stycznia` */
export const dayOf = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS_OF[monthIndex(iso)]}`;
/** `sty`, for the box with the day. */
export const shortMonth = (iso: string) => MONTHS_SHORT[monthIndex(iso)];
/** `w grudniu` from `2026-12`. */
export const inMonth = (iso: string) => `w ${MONTHS_IN[monthIndex(iso)]}`;
/** `do maja 2028` */
export const until = (iso: string) => `do ${MONTHS_OF[monthIndex(iso)]} ${iso.slice(0, 4)}`;

/** The line of the breakdown: `VAT do 25 stycznia`. */
export function dueName(p: Pick<Payment, 'kind' | 'date' | 'name'>): string {
  const what = {
    vat: 'VAT',
    pit: 'Zaliczka na podatek dochodowy',
    zus: 'Składki ZUS',
    lease: p.name,
  }[p.kind];
  return `${what} do ${dayOf(p.date)}`;
}

/** Short name in the list of payments: `ZUS`, `Zaliczka PIT`, `VAT` or the lease. */
export function paymentName(p: Pick<Payment, 'kind' | 'name'>): string {
  return { zus: 'ZUS', pit: 'Zaliczka PIT', vat: 'VAT', lease: p.name }[p.kind];
}

/** `grudzień 2026` from `2026-12`, `IV kwartał 2026` from `2026-Q4`. */
export function periodLabel(period: string): string {
  const q = /^(\d{4})-Q([1-4])$/.exec(period);
  if (q) return `${QUARTERS[Number(q[2]) - 1]} kwartał ${q[1]}`;
  return `${MONTHS[monthIndex(period)]} ${period.slice(0, 4)}`;
}

/** What the payment is for: `Składki za grudzień 2026`, `Podatek za IV kwartał 2026`, `Rata leasingu`. */
export function paymentNote(p: Pick<Payment, 'kind' | 'period'>): string {
  if (p.kind === 'lease') return 'Rata leasingu';
  if (!p.period) return p.kind === 'zus' ? 'Składki' : 'Podatek';
  return `${p.kind === 'zus' ? 'Składki' : 'Podatek'} za ${periodLabel(p.period)}`;
}

/** Whether this month's payout to home leaves enough for taxes, ZUS and the reserve. */
export function payoutText(payout: number, safe: number, month: string): string {
  const when = inMonth(month);
  if (payout > 0 && safe >= 0) return `Wypłata do domu ${when}, ${money(payout)}, mieści się.`;
  if (payout > 0)
    return `Wypłata do domu ${when}, ${money(payout)}, jest za duża o ${money(Math.min(payout, -safe))}.`;
  if (safe >= 0) return `${capital(when)} nic jeszcze nie trafiło do domu.`;
  return `Na koncie brakuje ${money(-safe)} do podatków, ZUS i rezerwy. Lepiej nic nie wypłacać.`;
}

/** `19 z 36 rat spłaconych` */
export const leasePaid = (l: Pick<Lease, 'paid' | 'months'>) =>
  `${l.paid} z ${l.months} ${l.months === 1 ? 'raty' : 'rat'} spłaconych`;

/** `zostało 17 rat`, `zostały 2 raty`, `została 1 rata`, `spłacony` */
export function leaseLeft(left: number): string {
  if (left === 0) return 'spłacony';
  if (left === 1) return 'została 1 rata';
  const t = left % 10;
  const h = left % 100;
  return t >= 2 && t <= 4 && (h < 12 || h > 14) ? `zostały ${left} raty` : `zostało ${left} rat`;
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
    ? 'Przychód i wypłaty do domu'
    : `Do domu trafia ${percent(h.share, { digits: 0 })} przychodu`;
}
