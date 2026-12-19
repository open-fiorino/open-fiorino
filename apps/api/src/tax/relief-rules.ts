/**
 * Yearly deposit limits of IKE and IKZE, PPK state payments and OKI, each with the official page it was read
 * from (checked 22 December 2026). A year missing here shows no limit.
 */
import type { Source } from './rules.js';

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
    { rule: `Limit wpłat na IKE w ${y}: ${pl(ike)} zł (obwieszczenie w Monitorze Polskim)`, url: ikeUrl },
    {
      rule: `Limit wpłat na IKZE w ${y}: ${pl(ikze)} zł${business === null ? '' : `, przy działalności gospodarczej ${pl(business)} zł`}`,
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
    rule: 'Wpłaty na IKE i IKZE liczą się w roku kalendarzowym, nadwyżkę ponad limit instytucja zwraca; przeniesienie z innego konta nie jest wpłatą (art. 13 i 13a ustawy o IKE i IKZE)',
    url: ACT,
  },
  {
    rule: 'Wpłaty na IKZE odlicza się od dochodu w zeznaniu rocznym: skala art. 26 ust. 1 pkt 2b, podatek liniowy art. 30c ust. 2 pkt 3 ustawy o PIT',
    url: PIT,
  },
  { rule: 'Odliczenie IKZE na ryczałcie i formularze', url: IKZE_RELIEF },
  {
    rule: 'Zeznanie roczne i zapłata podatku do 30 kwietnia następnego roku (art. 45 ust. 1, 1a i 4 ustawy o PIT)',
    url: PIT,
  },
  { rule: 'PIT-8C od maklera do końca lutego', url: PIT_8C },
  {
    rule: 'PPK: dopłata powitalna 250 zł i roczna 240 zł, wpłaty pracownika i pracodawcy (art. 26, 27, 31 i 32 ustawy o PPK)',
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
