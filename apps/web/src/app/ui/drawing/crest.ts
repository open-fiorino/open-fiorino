import { type Drawing, drawingOf, flat, type Ink, NEON } from './ink';
import { curve, hatch, line, type Point, random, ring, type Stroke, through } from './pen';
import { leaf } from './shapes';

const SHIELD: Point[] = [
  [46, 50],
  [72, 54],
  [100, 46],
  [128, 54],
  [154, 50],
  [156, 84],
  [148, 120],
  [128, 148],
  [100, 166],
  [72, 148],
  [52, 120],
  [44, 84],
  [45, 49],
];
const SAVING = ['#00a5e6', '#3f6bff'];
const INVESTING = ['#533afd', '#9a5bff'];
const DEBTS = ['#c21bb0', '#ff2e9a'];
/** Fields of the shield, one for each pillar. */
const FIELDS: [area: Stroke, colors: string[]][] = [
  [
    [
      [46, 50],
      [72, 54],
      [100, 46],
      [128, 54],
      [154, 50],
      [155, 92],
      [45, 92],
    ],
    SAVING,
  ],
  [
    [
      [46, 94],
      [98, 94],
      [98, 164],
      [72, 148],
      [52, 120],
    ],
    INVESTING,
  ],
  [
    [
      [102, 94],
      [154, 94],
      [148, 120],
      [128, 148],
      [102, 164],
    ],
    DEBTS,
  ],
];
const LEANS = [-0.7, 0.7, -0.7];

/**
 * The crest of a person, 1 to 6. Every level adds one thing: a shield, its colours, the signs of the pillars,
 * a wreath, a crown, stars and a second outline. `small` leaves out the details.
 */
export function crest(level: number, small = false): Drawing {
  const next = random('crest');
  const size = level >= 4 ? 0.86 : 1;
  const middle = level >= 5 ? 112 : 104;
  const placed = (l: Stroke): Stroke =>
    l.map(([x, y]) => [100 + (x - 100) * size, middle + (y - 104) * size]);
  const inks: Ink[] = [];
  const add = (l: Stroke, width: number, colors: string[], pale?: number) =>
    inks.push({
      line: placed(l),
      width: width * (small ? 1.75 : 1),
      colors,
      group: `part${inks.length}`,
      ...(pale === undefined ? {} : { pale }),
    });
  const outline = through(SHIELD);
  const colors =
    level === 1 ? ['#50617a', '#8a97b8'] : level === 2 ? ['#007ab3', '#533afd', '#c21bb0'] : NEON;

  if (level >= 4)
    for (const side of [-1, 1]) {
      const branch = through(
        [
          [4, 182],
          [36, 174],
          [62, 146],
          [74, 108],
          [72, 70],
        ].map(([x, y]): Point => [100 + side * x!, y!]),
      );
      add(branch, 3.4, NEON.slice(1, 4));
      const leaves = small ? 5 : 8;
      for (let i = 1; i <= leaves; i++) {
        const at = Math.round((branch.length * i) / (leaves + 0.2));
        const p = branch[Math.min(branch.length - 1, at)]!;
        const q = branch[Math.max(0, at - 3)] ?? p;
        const angle = Math.atan2(p[1] - q[1], p[0] - q[0]);
        for (const lean of small ? [-side * 0.8] : [-0.75, 0.75])
          add(
            leaf(p[0], p[1], small ? 22 : 17, ((angle + lean) * 180) / Math.PI, 0.36)[0],
            2.7,
            flat(i / leaves),
          );
      }
    }
  if (level >= 2) {
    FIELDS.forEach(([area, ink], i) => {
      if (!small)
        add(hatch(area, level >= 3 ? 9 : 7.5, LEANS[i]!, next, 2), 2.4, ink, level >= 3 ? 0.3 : 0.6);
      else if (level < 3) add(hatch(area, 13, LEANS[i]!, next, 2), 4, ink, 0.55);
    });
    add(curve('46,93 74,94 100,92 128,94 154,93'), 3.6, colors);
    add(curve('100,93 101,124 100,164'), 3.6, colors);
  }
  if (level >= 3) {
    add(line('84,86 84,66 100,56 116,66 116,86 84,86'), 3.8, SAVING);
    if (!small) add(line('100,86 100,74'), 6, SAVING);
    add(ring(74, 112, 12, -60, 1.08), 3.8, INVESTING);
    add(line('74,124 74,138'), 3.8, INVESTING);
    add(curve('106,128 113,112 121,107 129,112 136,128'), 3.8, DEBTS);
    add(line('104,129 138,129'), 3.8, DEBTS);
    if (!small) {
      add(line('115,111 115,128'), 2.6, DEBTS);
      add(line('127,111 127,128'), 2.6, DEBTS);
    }
  }
  add(outline, 5.4, colors);
  if (level >= 6)
    add(
      outline.map(([x, y]) => [100 + (x - 100) * 1.1, 104 + (y - 104) * 1.09]),
      3,
      NEON.toReversed(),
    );
  if (level >= 5) {
    const crown = line('68,36 60,2 82,18 100,-8 118,18 140,2 132,36 68,36');
    add(hatch(crown, 8, -0.7, next, 2), 2.2, NEON, 0.55);
    add(crown, 4.8, NEON);
    if (level >= 6 && !small)
      for (const [x, y] of [
        [60, -6],
        [100, -17],
        [140, -6],
      ] as const)
        add(ring(x, y, 4.5, -90, 1.1), 3.2, ['#ff2e9a', '#ff2e9a']);
  }
  if (level >= 6 && !small)
    for (const [x, y, z] of [
      [22, 34, 9],
      [178, 34, 9],
      [8, 72, 6],
      [192, 72, 6],
      [34, 8, 6],
      [166, 8, 6],
    ] as const) {
      add(line(`${x},${y - z} ${x},${y + z}`), 3, NEON);
      add(line(`${x - z},${y} ${x + z},${y}`), 3, NEON);
    }
  return drawingOf(inks, [placed(outline)]);
}
