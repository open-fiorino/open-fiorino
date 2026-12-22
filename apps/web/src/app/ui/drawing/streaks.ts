import { type Drawing, drawingOf, flat, type Ink, NEON } from './ink';
import { line, type Point, ring, type Stroke, through } from './pen';

export const STREAKS = ['city', 'orchard', 'bridge'] as const;
export type StreakArt = (typeof STREAKS)[number];

const SAVING = ['#00b8f0', '#4a5bff'];
const INVESTING = ['#4a5bff', '#b04bff'];
const DEBTS = ['#8a3bff', '#ff2e9a'];
const PINK = ['#ff2e9a', '#e332bc'];

/** Months counted, oldest first; `missed` are the gaps. Twelve make one object, the rest of it waits, pale: also before the first month. */
interface Months {
  count: number;
  years: number;
  has: (month: number) => boolean;
}
type Draw = (months: Months, add: Add) => void;
type Add = (line: Stroke, width: number, colors: string[], pale?: number, group?: string) => void;

const TWELVE = Array.from({ length: 12 }, (_, i) => i);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Two inks of a pillar, a little further along it each year. */
const ofYear = (year: number, colors: string[]) =>
  [0, 1].map((j) => flat(Math.min(1, (year % 5) / 5 + j * 0.35), colors)[0]);

/** Places of objects that stand on the ground, at most three in a row; `tall` is their height for a width of 1. */
function onGround({ years }: Months, wide: number, taller: number, tallRow: number, tall = 1) {
  const columns = Math.min(3, years);
  const rows = Math.ceil(years / 3);
  const cell = 184 / columns;
  const most = Math.min(wide, cell * taller, rows > 1 ? tallRow : Infinity);
  const size = Math.min(most / (rows > 2 ? 1.5 * (rows / 3) : 1), (200 / rows - 12) / tall);
  const ground = (row: number, only: number) => (rows === 1 ? only : (200 / rows) * (row + 1) - 8);
  const all = range(years).map((year) => ({
    year,
    row: Math.trunc(year / 3),
    left: 8 + cell * (year % 3),
  }));
  return { cell, size, rows, ground, all, pen: Math.max(2.6, Math.min(4.4, size / 15)) };
}
const groundLine = (y: number) =>
  through([
    [4, y + 1],
    [60, y - 1],
    [120, y + 2],
    [196, y],
  ]);

/** A house for a year, a window for a month. */
const city: Draw = (months, add) => {
  const g = onGround(months, 80, 0.84, 42, 2.2);
  range(g.rows).forEach((r) => add(groundLine(g.ground(r, 180)), 3.4, SAVING, undefined, `ground${r}`));
  for (const { year, row, left } of g.all) {
    const [b, d] = [g.size, g.ground(row, 180)];
    const x = left + (g.cell - b) / 2;
    const h = b * [1.5, 1.9, 1.35, 1.75, 1.6][year % 5]!;
    const y = d - h;
    const colors = ofYear(year, SAVING);
    add(line(`${x},${d} ${x},${y} ${x + b},${y} ${x + b},${d}`), g.pen, colors);
    const roof =
      year % 5 === 1
        ? `${x + b / 2},${y} ${x + b / 2},${y - b * 0.25}`
        : year % 5 === 3
          ? `${x + b * 0.62},${y} ${x + b * 0.62},${y - b * 0.2} ${x + b * 0.84},${y - b * 0.2} ${x + b * 0.84},${y}`
          : `${x - b * 0.08},${y} ${x + b / 2},${y - b * 0.3} ${x + b * 1.08},${y}`;
    add(line(roof), g.pen, colors);
    for (const m of TWELVE) {
      const z = b * 0.16;
      const u = x + b * (0.24 + 0.26 * (m % 3));
      const v = d - h * (0.14 + 0.235 * Math.trunc(m / 3)) - z * 0.2;
      if (months.has(year * 12 + m)) {
        const [p, q] = [z * 0.28, z * 0.3];
        add(
          line(`${u - p},${v - q} ${u + p},${v - q} ${u - p},${v + q} ${u + p},${v + q}`),
          z * 0.62,
          colors,
        );
      } else {
        const p = z / 2;
        const window = `${u - p},${v - p} ${u + p},${v - p} ${u + p},${v + p} ${u - p},${v + p} ${u - p},${v - p}`;
        add(line(window), g.pen * 0.45, colors, 0.4);
      }
    }
  }
};

/** A tree for a year, a fruit for a month. */
const orchard: Draw = (months, add) => {
  const g = onGround(months, 88, 0.84, 56, 1.8);
  range(g.rows).forEach((r) => add(groundLine(g.ground(r, 180)), 3.4, INVESTING, undefined, `ground${r}`));
  const fruit: Point[] = [
    [-0.36, 0.6],
    [0.04, 0.66],
    [0.44, 0.56],
    [-0.64, 0.2],
    [-0.22, 0.24],
    [0.2, 0.22],
    [0.62, 0.16],
    [-0.52, -0.22],
    [-0.08, -0.18],
    [0.4, -0.22],
    [-0.24, -0.6],
    [0.22, -0.62],
  ];
  for (const { year, row, left } of g.all) {
    const [b, d] = [g.size, g.ground(row, 180)];
    const r = b * 0.5;
    const x = left + (g.cell - b) / 2 + r;
    const y = d - b * [1.05, 1.2, 1, 1.15, 1.1][year % 5]! - r * 0.1;
    const colors = ofYear(year, INVESTING);
    for (const [far, near, top] of [
      [-0.24, -0.12, -0.13],
      [0.26, 0.13, 0.12],
    ] as const)
      add(
        through([
          [x + r * far, d],
          [x + r * near, d - b * 0.16],
          [x + r * top, y + r * 0.96],
        ]),
        g.pen,
        colors,
      );
    const crown = range(81).map((i): Point => {
      const t = (i / 76) * 2 * Math.PI;
      const wave = 1 + 0.07 * Math.cos(7 * t + year);
      return [x + r * 1.04 * wave * Math.cos(t), y + r * 0.98 * wave * Math.sin(t)];
    });
    add(crown, g.pen, colors);
    fruit.forEach(([u, v], m) => {
      const z = r * 0.115;
      const on = months.has(year * 12 + m);
      const round = ring(x + u * r, y + v * r, on ? z * 0.55 : z, -90, 1.1);
      if (on) add(round, z * 1.5, PINK);
      else add(round, g.pen * 0.45, colors, 0.4);
    });
  }
};

/** A span of a bridge for a year, a plank with its rope for a month. */
const bridge: Draw = (months, add) => {
  const cell = 184 / Math.min(3, months.years);
  const g = onGround(months, cell, 1, cell);
  range(g.rows).forEach((r) => {
    const water = range(97).map((i): Point => [
      4 + i * 2,
      g.ground(r, 158) + 3 * Math.sin((4 + i * 2) / 6.5 + r),
    ]);
    add(water, 2.8, NEON.slice(0, 2), 0.6, `water${r}`);
  });
  for (const { year, row, left: a } of g.all) {
    const d = g.ground(row, 158);
    const b = a + cell;
    const deck = d - cell * 0.26;
    const rope = (t: number) => deck - cell * 0.42 * 4 * t * (1 - t);
    const done = (year + 1) * 12 <= months.count;
    const colors = ofYear(year, DEBTS);
    add(line(`${a},${d + 4} ${a},${deck - 4}`), g.pen * 1.1, colors);
    if (done) add(line(`${b},${d + 4} ${b},${deck - 4}`), g.pen * 1.1, colors);
    add(
      range(31).map((i): Point => [a + (cell * i) / 30, rope(i / 30)]),
      g.pen,
      colors,
      done ? undefined : 0.4,
    );
    for (const m of TWELVE) {
      const x = a + (cell * m) / 12;
      const mid = x + cell / 24;
      const on = months.has(year * 12 + m);
      const pale = on ? undefined : 0.3;
      add(
        line(`${x + cell * 0.008},${deck} ${x + cell * 0.075},${deck}`),
        g.pen * (on ? 1.7 : 0.6),
        colors,
        pale,
      );
      add(line(`${mid},${deck} ${mid},${rope((m + 0.5) / 12)}`), g.pen * (on ? 0.62 : 0.35), colors, pale);
    }
  }
};

const DRAW: Record<StreakArt, Draw> = { city, orchard, bridge };

/** A streak of `count` finished months; `missed` are the numbers of those without the habit, from 0. */
export function streak(art: StreakArt, count: number, missed: readonly number[] = []): Drawing {
  const inks: Ink[] = [];
  const gaps = new Set(missed);
  DRAW[art](
    { count, years: Math.max(1, Math.ceil(count / 12)), has: (m) => m < count && !gaps.has(m) },
    (line, width, colors, pale, group = `part${inks.length}`) =>
      inks.push({ line, width, colors, group, ...(pale === undefined ? {} : { pale }) }),
  );
  return drawingOf(inks);
}
