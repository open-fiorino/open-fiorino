/**
 * Yearly deposit limits of IKE and IKZE, PPK state payments and OKI, each with the official page it was read
 * from (checked 22 December 2026). A year missing here shows no limit.
 */
import type { Source } from './rules.js';
import { tr } from '../i18n/texts.js';

export interface ReliefYear {
  year: number;
  ike: { limit: number; url: string };
  /** `business`: the higher IKZE limit of someone running a business; none before 2021. */
  ikze: { limit: number; business: number | null; url: string };
  sources: Source[];
}

const IKE_PAGE = 'https://www.gov.pl/web/rodzina/ike-limit-wplat';
const IKZE_PAGE = 'https://www.gov.pl/web/rodzina/ikze-limit-wplat';
const IKE_2027 = 'https://api.sejm.gov.pl/eli/acts/MP/2026/1081/text.pdf';
const IKZE_2027 = 'https://api.sejm.gov.pl/eli/acts/MP/2026/1062/text.pdf';
const ACT = 'https://api.sejm.gov.pl/eli/acts/DU/2026/91/text.pdf';
const PIT = 'https://api.sejm.gov.pl/eli/acts/DU/2026/592/text.pdf';
const PPK_ACT = 'https://api.sejm.gov.pl/eli/acts/DU/2026/192/text.pdf';
const OKI_ACT = 'https://isap.sejm.gov.pl/isap.nsf/download.xsp/WDU20260001098/T/D20261098L.pdf';
const PIT_8C = 'https://podatki.gov.pl/podatki-osobiste/pit/platnik';
const LUMP_ACT = 'https://eli.gov.pl/api/acts/DU/2025/843/text/U/D20250843Lj.pdf';
const IKZE_RELIEF = 'https://podatki.gov.pl/ulgi-i-odliczenia/ulga-na-ikze-pit';

const year = (
  y: number,
  ike: number,
  ikze: number,
  business: number | null,
  ikeUrl = IKE_PAGE,
  ikzeUrl = IKZE_PAGE,
): ReliefYear => ({
  year: y,
  ike: { limit: ike, url: ikeUrl },
  ikze: { limit: ikze, business, url: ikzeUrl },
  sources: [
    { rule: tr('tax.ruleIkeLimit', { year: y, limit: pl(ike) }), url: ikeUrl },
    {
      rule: tr('tax.ruleIkzeLimit', {
        year: y,
        limit: pl(ikze),
        more: business === null ? '' : tr('tax.ruleIkzeBusiness', { limit: pl(business) }),
      }),
      url: ikzeUrl,
    },
  ],
});

const pl = (x: number) =>
  x.toLocaleString('pl-PL', { minimumFractionDigits: x % 1 ? 2 : 0, maximumFractionDigits: 2 });

export const RELIEF: Record<number, ReliefYear> = Object.fromEntries(
  [
    year(2020, 15_681, 6_272.4, null),
    year(2021, 15_777, 6_310.8, 9_466.2),
    year(2022, 17_766, 7_106.4, 10_659.6),
    year(2023, 20_805, 8_322, 12_483),
    year(2024, 23_472, 9_388.8, 14_083.2),
    year(2025, 26_019, 10_407.6, 15_611.4),
    year(2026, 28_260, 11_304, 16_956),
    year(2027, 30_099, 12_039.6, 18_059.4, IKE_2027, IKZE_2027),
  ].map((r) => [r.year, r]),
);

export const reliefFor = (y: number): ReliefYear | undefined => RELIEF[y];

/** Rules that hold every year, shown under the limits. */
export const RELIEF_SOURCES: Source[] = [
  {
    rule: tr('tax.ruleCalendarYear'),
    url: ACT,
  },
  {
    rule: tr('tax.ruleIkzeDeduction'),
    url: PIT,
  },
  { rule: tr('tax.ruleIkzeForms'), url: IKZE_RELIEF },
  { rule: tr('tax.ruleIkzeLump'), url: LUMP_ACT },
  {
    rule: tr('tax.ruleReturnDue'),
    url: PIT,
  },
  { rule: tr('tax.rulePit8cDue'), url: PIT_8C },
  {
    rule: tr('tax.rulePpk'),
    url: PPK_ACT,
  },
];

/** PPK payments of the state (art. 31 and 32 of the PPK act). */
export const PPK = { welcome: 250, annual: 240, url: PPK_ACT };

export interface OkiRules {
  /** The day the act takes effect. */
  start: string;
  /** Value of investments free of the tax on the account's value… */
  investments: number;
  /** …of which savings (deposits, bonds, cash) at most this. */
  savings: number;
  /** Tax on the value above the threshold, per year it is known for. */
  rate: Record<number, number>;
  url: string;
}

/**
 * OKI (act of 3 July 2026, Dz.U. 2026 poz. 1098, in force from 1 January 2027). Thresholds: art. 26,
 * rate for 2027: art. 43. Set this to null if the act stops being in force: OKI then disappears.
 */
export const OKI: OkiRules | null = {
  start: '2027-01-01',
  investments: 100_000,
  savings: 25_000,
  rate: { 2027: 0.0085 },
  url: OKI_ACT,
};
