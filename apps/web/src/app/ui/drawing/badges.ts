import { curve, disc, hatch, line, random, ring, through, type Point, type Shape, type Stroke } from './pen';
import { arrow, box, coin, heart, leaf, letters, page, person, star, tick, together } from './shapes';

export type Pillar = 'saving' | 'investing' | 'debts';
export interface BadgeArt {
  /** Sets the frame: a wavy circle, a hexagon, a rounded square; a plain circle for badges earned once. */
  pillar: Pillar | null;
  /** One drawing for each level. */
  levels: (() => Shape)[];
  /** Simpler ones for a small size. Others leave out lines shorter than `shortest` there, 36 by default. */
  small?: (() => Shape)[];
  shortest?: number;
}

const drawing = (fill: Stroke[], lines: Stroke[]): Shape => ({ fill, lines });
const once = (draw: () => Shape): BadgeArt => ({ pillar: null, levels: [draw] });

/** A house: what of it is filled, and what stands beside. */
const loanHouse = (filled: string, more: Stroke[]): Shape => ({
  fill: [line(filled)],
  lines: [
    line('58,94 58,170 142,170 142,94'),
    line('42,100 100,42 158,100'),
    line('90,169 90,132 112,132 112,169'),
    ...more,
  ],
});
/** A calendar with rows of days ticked. */
const calendar = (rows: number): Shape => ({
  fill: [line(`46,${166 - rows * 28} 154,${166 - rows * 28} 154,166 46,166 46,${166 - rows * 28}`)],
  lines: [
    line('46,48 154,48 154,166 46,166 46,47'),
    line('46,76 154,76'),
    line('74,36 74,58'),
    line('126,36 126,58'),
    ...Array.from({ length: rows * 3 }, (_, i) =>
      tick(
        72 + 28 * (i % 3),
        (rows === 1 ? 122 : rows === 2 ? 106 : 96) + ((i / 3) | 0) * (rows === 2 ? 32 : 26),
        rows === 1 ? 11 : 9,
      ),
    ),
  ],
});
/** A percent sign crossed out. */
const percent = (crossed: Stroke[]): Shape => ({
  fill: [],
  lines: [ring(66, 70, 20, -70, 1.08), ring(134, 132, 20, -70, 1.08), line('136,48 64,154'), ...crossed],
});
/** Balloons as [x, y, width, height] on strings from one point. */
const balloons = (all: [number, number, number, number][], [X, Y]: Point): Shape => ({
  fill: all.map(([x, y, a, b]) => ring(x, y, a, 0, 1, b, 0)),
  lines: all.flatMap(([x, y, a, b]) => [
    ring(x, y, a, 70, 1.05, b),
    curve(`${x - a * 0.55},${y - b * 0.1} ${x - a * 0.48},${y - b * 0.42} ${x - a * 0.2},${y - b * 0.62}`),
    line(`${x - 1},${y + b + 2} ${x - 6},${y + b + 10} ${x + 6},${y + b + 10} ${x + 2},${y + b + 2}`),
    curve(
      `${x},${y + b + 10} ${x + (X - x) * 0.3 + 5},${y + b + 10 + (Y - y - b - 10) * 0.33} ${x + (X - x) * 0.7 - 5},${y + b + 10 + (Y - y - b - 10) * 0.67} ${X},${Y}`,
    ),
  ]),
});
/** Scales leaning by `p`. */
const scales = (p: number): Shape => ({
  fill: [],
  lines: [
    line('100,40 100,162'),
    curve('70,166 100,160 130,166'),
    line(`48,${66 + p} 152,${66 - p}`),
    ...[48, 152].flatMap((x) => {
      const y = x < 100 ? 66 + p : 66 - p;
      return [
        line(`${x - 20},${y + 42} ${x},${y} ${x + 20},${y + 42}`),
        curve(
          `${x - 23},${y + 42} ${x - 14},${y + 56} ${x},${y + 60} ${x + 14},${y + 56} ${x + 23},${y + 42} ${x - 22},${y + 42}`,
        ),
      ];
    }),
  ],
});
const target = (x: number, y: number, r: number): Stroke[] => [
  ring(x, y, r, -60, 1.05),
  ring(x, y, r * 0.62, -60, 1.06),
  ring(x, y, r * 0.24, -60, 1.1),
];
const chainLink = (x: number, y: number, angle: number, long: number, w = 9): Stroke => {
  const A = (angle * Math.PI) / 180;
  return ring(x, y, long, angle - 170, 1.06, w).map(([X, Y]) => {
    const [dx, dy] = [X - x, Y - y];
    return [x + dx * Math.cos(A) - dy * Math.sin(A), y + dx * Math.sin(A) + dy * Math.cos(A)];
  });
};

export const BADGES = {
  withinPlan: {
    pillar: 'saving',
    shortest: 10,
    small: (
      [
        [[100, 122]],
        [
          [74, 122],
          [126, 122],
        ],
        [
          [72, 104],
          [128, 104],
          [100, 142],
        ],
      ] as Point[][]
    ).map((t) => () => ({
      fill: [],
      lines: [
        line('40,44 160,44 160,172 40,172 40,43'),
        line('40,74 160,74'),
        ...t.map(([x, y]) => tick(x, y, 17)),
      ],
    })),
    levels: [() => calendar(1), () => calendar(2), () => calendar(3)],
  },
  savedInterest: {
    pillar: 'debts',
    levels: [
      () => percent([line('44,112 156,94')]),
      () => percent([line('44,100 156,82'), line('44,122 156,104')]),
      () => percent([line('44,88 156,72'), line('42,112 158,94'), line('46,134 156,116')]),
    ],
  },
  paidOffLoan: {
    pillar: 'debts',
    levels: [
      () => loanHouse('58,170 58,148 142,148 142,170 58,170', [curve('60,149 78,145 88,150')]),
      () =>
        loanHouse('58,170 58,112 142,112 142,170 58,170', [curve('60,113 80,108 100,115 120,108 140,113')]),
      () =>
        loanHouse('58,170 58,94 44,98 100,44 156,98 142,94 142,170 58,170', [
          curve('150,58 144,44 128,34 136,20 150,28 162,16 174,28 166,46 150,58'),
        ]),
    ],
  },
  firstPurchase: {
    pillar: null,
    levels: [
      () => ({
        fill: [line('100,34 160,54 100,82 100,34')],
        lines: [
          curve('22,174 56,146 100,132 142,146 180,174'),
          line('100,132 100,32'),
          line('100,34 160,54 100,82'),
          line('66,162 76,156'),
          line('112,152 124,156'),
        ],
      }),
    ],
  },
  investingYears: {
    pillar: 'investing',
    levels: [
      () => {
        const a = leaf(100, 112, 52, -150),
          b = leaf(100, 104, 60, -38);
        return {
          fill: [a[0], b[0]],
          lines: [
            curve('36,160 60,154 84,159 108,155 134,160 164,155'),
            curve('98,156 102,138 98,122 100,104'),
            ...a,
            ...b,
          ],
        };
      },
      () => {
        const a = leaf(100, 112, 42, -165),
          b = leaf(101, 100, 46, -18),
          d = leaf(99, 74, 42, -140),
          e = leaf(100, 68, 46, -58);
        const P = line('64,130 138,129 128,178 74,179 64,130');
        return {
          fill: [P, a[0], b[0], d[0], e[0]],
          lines: [
            P,
            curve('58,130 80,126 110,130 144,127'),
            curve('101,127 98,108 102,90 100,68'),
            ...a,
            ...b,
            ...d,
            ...e,
          ],
        };
      },
      () => {
        const K = curve(
          '78,122 58,130 38,118 40,98 24,84 34,60 54,58 60,34 86,24 104,36 126,20 150,34 150,54 174,64 174,90 158,100 156,120 134,128 116,118 100,130 80,120',
        );
        return {
          fill: [K],
          lines: [
            curve('70,182 86,178 90,160 90,140 88,126'),
            curve('134,182 116,177 111,160 112,142 114,124'),
            curve('46,184 80,180 120,185 160,181'),
            K,
            ring(72, 82, 10, -60, 1.15),
            ring(112, 66, 10, -90, 1.15),
            ring(136, 94, 10, -120, 1.15),
          ],
        };
      },
    ],
  },
  shorterLoan: {
    pillar: 'debts',
    levels: [
      () => balloons([[100, 76, 40, 48]], [100, 182]),
      () =>
        balloons(
          [
            [66, 84, 33, 40],
            [134, 68, 34, 41],
          ],
          [100, 184],
        ),
      () =>
        balloons(
          [
            [52, 96, 29, 35],
            [148, 92, 29, 35],
            [100, 56, 34, 41],
          ],
          [100, 186],
        ),
    ],
  },
  million: {
    pillar: null,
    small: [
      () => ({
        fill: [],
        lines: [
          line('58,92 48,36 78,62 100,24 122,62 152,36 142,92 58,93'),
          line('46,132 62,118 61,170'),
          line('88,170 92,120 116,150 140,118 146,170'),
        ],
      }),
    ],
    levels: [
      () => ({
        fill: [line('66,84 58,40 82,60 100,30 118,60 143,39 134,84 66,84')],
        lines: [
          line('66,84 58,40 82,60 100,30 118,60 143,39 134,84 66,85'),
          line('16,112 28,100 27,146'),
          ...[0, 1, 2, 3, 4, 5].map((i) =>
            ring(50 + i * 25.5 + (i > 2 ? 3 : 0), 123 + (i % 2 ? 1.5 : -1), 9.5, -70 - i * 9, 1.1, 18),
          ),
          curve('24,166 70,160 120,163 178,157 140,170 96,172 72,180'),
        ],
      }),
    ],
  },
  firstDividend: once(() =>
    drawing(
      [disc(100, 122, 28)],
      [
        curve('34,58 70,46 116,48 162,38'),
        ...leaf(66, 48, 30, -60),
        ...leaf(130, 46, 30, -50),
        curve('100,48 103,70 100,92'),
        ...coin(100, 122, 28),
        line('62,150 54,160'),
        line('138,150 146,160'),
      ],
    ),
  ),
  firstBond: once(() =>
    drawing(
      [box(40, 52, 120, 80)],
      [
        box(40, 52, 120, 80),
        line('58,74 122,74'),
        line('58,92 104,92'),
        ring(130, 120, 17, -60, 1.08),
        line('121,134 114,164 130,152 144,164 139,134'),
      ],
    ),
  ),
  firstEtf: once(() =>
    drawing(
      [line('44,100 156,100 146,162 54,162 44,100')],
      [
        line('44,100 156,100 146,162 54,162 44,99'),
        line('44,100 26,82'),
        line('156,100 174,82'),
        ring(70, 72, 14, -60, 1.08),
        line('88,84 100,54 114,84 87,84'),
        box(122, 56, 26, 26),
        line('88,130 112,130'),
      ],
    ),
  ),
  betterTogether: once(() => together(person(66, 76, 48), person(136, 76, 48))),
  sharedGoal: once(() =>
    drawing(
      [disc(100, 112, 20)],
      [...target(100, 112, 52), ...arrow(36, 40, 88, 100, 14), ...arrow(164, 40, 112, 100, 14)],
    ),
  ),
  childsJar: once(() =>
    drawing(
      [box(48, 92, 104, 72)],
      [
        box(48, 92, 104, 72),
        line('82,92 118,92'),
        ring(100, 60, 20, -60, 1.08),
        line('100,52 100,68'),
        heart(100, 128, 17),
      ],
    ),
  ),
  fullIke: once(() =>
    drawing(
      [box(44, 56, 104, 50)],
      [
        box(44, 56, 104, 50),
        line('150,70 160,70 160,92 150,92'),
        line('62,70 62,92'),
        line('84,70 84,92'),
        line('106,70 106,92'),
        line('128,70 128,92'),
        ...letters('IKE', 100, 126, 36),
      ],
    ),
  ),
  fullIkze: once(() =>
    drawing(
      [line('70,44 130,44 122,112 78,112 70,44')],
      [
        line('66,34 78,112 122,112 134,34'),
        curve('70,46 86,40 100,47 116,41 131,45'),
        ring(100, 22, 6, -60, 1.1),
        line('150,48 160,40'),
        line('50,48 40,40'),
        ...letters('IKZE', 100, 130, 36),
      ],
    ),
  ),
  planKept: once(() =>
    drawing(
      [line('62,44 152,44 152,104 62,104 62,44')],
      [
        line('60,38 60,170'),
        line('62,44 152,44 152,104 62,104'),
        line('92,44 92,104'),
        line('122,44 122,104'),
        line('62,74 152,74'),
        hatch(box(64, 46, 26, 26), 7, -0.7, random('a'), 1),
        hatch(box(94, 76, 26, 26), 7, -0.7, random('b'), 1),
        hatch(box(124, 46, 26, 26), 7, -0.7, random('c'), 1),
      ],
    ),
  ),
  greenYear: once(() => {
    const a = [0, 1, 2, 3].map((i) => {
      const q = (i * Math.PI) / 2 + Math.PI / 4;
      const [C, S] = [Math.cos(q), Math.sin(q)];
      return heart(0, -29, 25).map(([x, y]): Point => [100 + x * C - y * S, 86 + x * S + y * C]);
    });
    return drawing(a, [...a, curve('102,92 108,130 128,168')]);
  }),
  doubled: once(() => drawing([], [...letters('x2', 100, 66, 76, 48, 20), curve('46,164 100,158 156,164')])),
  tenTimes: once(() =>
    drawing(
      [],
      [
        ...letters('x10', 100, 70, 66, 38, 16),
        curve('40,158 100,152 160,158'),
        line('100,36 100,54'),
        line('70,42 76,56'),
        line('130,42 124,56'),
      ],
    ),
  ),
  backFromBottom: once(() =>
    drawing(
      [line('30,112 170,112 160,160 40,160 30,112')],
      [
        curve('26,84 48,78 70,85 92,79'),
        curve('128,79 148,85 174,79'),
        ...arrow(100, 146, 152, 40, 16),
        line('48,46 100,146'),
        curve('40,164 100,158 160,164'),
      ],
    ),
  ),
  beatInflation: once(() =>
    drawing(
      [],
      [
        ...arrow(36, 130, 152, 44, 18),
        ring(108, 124, 13, -60, 1.08),
        ring(150, 158, 13, -60, 1.08),
        line('152,116 106,166'),
      ],
    ),
  ),
  steelNerves: once(() =>
    drawing(
      [
        through([
          [50, 92],
          [38, 76],
          [52, 58],
          [70, 58],
          [86, 38],
          [116, 42],
          [126, 58],
          [148, 60],
          [160, 78],
          [148, 94],
          [50, 93],
        ]),
      ],
      [
        through([
          [50, 92],
          [38, 76],
          [52, 58],
          [70, 58],
          [86, 38],
          [116, 42],
          [126, 58],
          [148, 60],
          [160, 78],
          [148, 94],
          [50, 93],
        ]),
        line('106,98 88,126 108,126 94,152'),
        line('62,108 54,124'),
        line('140,108 132,124'),
        line('32,166 168,166'),
      ],
    ),
  ),
  tenThousand: once(() =>
    drawing(
      [box(38, 48, 124, 56)],
      [
        box(38, 48, 124, 56),
        ring(100, 76, 16, -60, 1.08),
        line('52,62 62,62'),
        line('138,90 148,90'),
        curve('46,112 100,115 156,111'),
        ...letters('10K', 100, 128, 36),
      ],
    ),
  ),
  hundredThousand: once(() =>
    drawing(
      [line('46,72 154,72 154,114 46,114 46,72')],
      [
        line('46,72 154,72 154,114 46,114 46,71'),
        curve('46,72 52,48 72,40 128,40 148,48 154,72'),
        box(90, 64, 20, 20),
        ...letters('100K', 100, 132, 34),
      ],
    ),
  ),
  aboveDebts: once(() => scales(-17)),
  yearOfFreedom: once(() =>
    drawing(
      [line('110,30 156,66 116,122 74,72 110,30')],
      [
        line('110,30 156,66 116,122 74,72 111,29'),
        line('110,32 116,120'),
        line('76,72 154,66'),
        curve('116,122 104,140 84,138 74,154 54,158 44,174'),
        line('90,130 94,148'),
        line('62,148 68,164'),
        curve('30,66 40,58 46,68 54,58 62,64'),
      ],
    ),
  ),
  halfSaved: once(() =>
    drawing(
      [
        through([
          [100, 46],
          [62, 60],
          [46, 100],
          [62, 140],
          [100, 154],
          [100, 46],
        ]),
      ],
      [ring(100, 100, 55, -60, 1.05), line('100,46 100,154'), ...letters('+', 129, 84, 34)],
    ),
  ),
  goalMet: once(() =>
    drawing(
      [star(100, 96, 58)],
      [star(100, 96, 58), tick(98, 98, 17), line('38,150 30,160'), line('162,150 170,160')],
    ),
  ),
  calmDecember: once(() =>
    drawing(
      [],
      [0, 1, 2, 3, 4, 5].flatMap((i) => {
        const a = (i * Math.PI) / 3 - Math.PI / 2;
        const q = (r: number, t: number) => `${100 + r * Math.cos(a + t)},${100 + r * Math.sin(a + t)}`;
        return [line(`100,100 ${q(62, 0)}`), line(`${q(54, 0.32)} ${q(36, 0)} ${q(54, -0.32)}`)];
      }),
    ),
  ),
  firstOverpayment: once(() =>
    drawing(
      [disc(100, 100, 48)],
      [
        ring(100, 100, 48, -60, 1.05),
        line('100,74 100,126'),
        line('74,100 126,100'),
        line('150,48 158,40'),
        line('160,64 170,60'),
        line('136,38 140,28'),
      ],
    ),
  ),
  bigOverpayment: once(() =>
    drawing(
      [
        through([
          [82, 66],
          [56, 100],
          [48, 140],
          [70, 164],
          [130, 164],
          [152, 140],
          [144, 100],
          [118, 66],
          [82, 66],
        ]),
      ],
      [
        through([
          [82, 66],
          [56, 100],
          [48, 140],
          [70, 164],
          [130, 164],
          [152, 140],
          [144, 100],
          [118, 66],
        ]),
        line('78,66 122,66'),
        curve('84,62 72,40 92,46 100,36 108,46 128,40 116,62'),
        line('100,98 100,142'),
        line('78,120 122,120'),
      ],
    ),
  ),
  turningPoint: once(() =>
    drawing(
      [],
      [
        line('40,36 40,162 168,162'),
        curve('48,60 90,76 124,108 160,146'),
        curve('48,146 88,128 122,92 160,52'),
        ring(106, 108, 13, -60, 1.1),
      ],
    ),
  ),
  betterTerms: once(() =>
    drawing(
      [line(page(48, 38, 92, 124))],
      [
        line(page(48, 38, 92, 124)),
        ring(74, 74, 10, -60, 1.08),
        ring(106, 104, 10, -60, 1.08),
        line('108,66 72,112'),
        line('66,136 100,136'),
        ...arrow(158, 64, 158, 136, 15),
      ],
    ),
  ),
  debtFree: once(() =>
    drawing(
      [],
      [
        chainLink(54, 128, -45, 30, 18),
        chainLink(146, 72, -45, 30, 18),
        curve('80,106 88,98 92,102'),
        curve('120,94 112,102 108,98'),
        line('84,66 78,48'),
        line('102,68 104,48'),
        line('116,134 122,152'),
        line('98,132 96,152'),
      ],
    ),
  ),
  anniversary: once(() =>
    drawing(
      [line('46,108 154,108 154,160 46,160 46,108')],
      [
        line('46,108 154,108 154,160 46,160 46,107'),
        curve('46,126 60,136 74,126 88,136 102,126 116,136 130,126 144,136 154,126'),
        line('100,106 100,72'),
        through([
          [100, 64],
          [92, 52],
          [100, 34],
          [108, 52],
          [100, 65],
        ]),
        line('34,164 166,164'),
      ],
    ),
  ),
  christmasGift: once(() =>
    drawing(
      [line('100,50 134,92 118,92 148,140 52,140 82,92 66,92 100,50')],
      [
        line('100,50 134,92 118,92 148,140 52,140 82,92 66,92 100,49'),
        line('92,142 92,164 108,164 108,142'),
        star(100, 34, 13),
        ring(94, 82, 5, -60, 1.1),
        ring(112, 112, 5, -60, 1.1),
        ring(84, 124, 5, -60, 1.1),
      ],
    ),
  ),
} satisfies Record<string, BadgeArt>;

export type BadgeArtName = keyof typeof BADGES;
