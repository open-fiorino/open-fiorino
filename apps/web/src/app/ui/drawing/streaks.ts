import { type Drawing, drawingOf, flat, type Ink, NEON } from './ink';
import { curve, distance, hatch, line, type Point, random, ring, type Stroke, through } from './pen';

export const STREAKS = ['city', 'orchard', 'bridge', 'lights', 'shelf', 'sun', 'balloons', 'stars'] as const;
export type StreakArt = (typeof STREAKS)[number];

const SAVING = ['#00b8f0', '#4a5bff'];
const INVESTING = ['#4a5bff', '#b04bff'];
const DEBTS = ['#8a3bff', '#ff2e9a'];
const PINK = ['#ff2e9a', '#e332bc'];

/** Months counted, oldest first; `missed` are the gaps. Twelve make one object, the rest of it waits, pale. */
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
function onGround({ years, count }: Months, wide: number, taller: number, tallRow: number, tall = 1) {
  const columns = Math.min(3, years);
  const rows = Math.ceil(years / 3);
  const cell = 184 / columns;
  const most = Math.min(wide, cell * taller, rows > 1 ? tallRow : Infinity);
  const size = Math.min(most / (rows > 2 ? 1.5 * (rows / 3) : 1), (200 / rows - 12) / tall);
  const ground = (row: number, only: number) => (rows === 1 ? only : (200 / rows) * (row + 1) - 8);
  const all = range(Math.ceil(count / 12)).map((year) => ({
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

/** A string of lights for a year, a bulb for a month. */
const lights: Draw = (months, add) => {
  const h = Math.min(62, 176 / months.years);
  for (const year of range(months.years)) {
    const top = 100 - (h * months.years) / 2 + h * year + h * 0.12;
    const y = (t: number) => top + h * 0.28 * 4 * t * (1 - t) * 0.9;
    add(through(range(41).map((i): Point => [6 + (188 * i) / 40, y(i / 40)])), 2.6, ['#50617a', '#50617a']);
    for (const m of TWELVE) {
      const t = (m + 0.5) / 12;
      const [x, from] = [6 + 188 * t, y(t)];
      const z = Math.min(6.4, h * 0.15);
      const on = months.has(year * 12 + m);
      const colors = flat(((m * 5) % 12) / 11);
      const bulb = range(27).map((i): Point => {
        const u = (i / 24) * 2 * Math.PI - Math.PI / 2;
        return [
          x + z * (0.62 + 0.38 * Math.max(0, Math.sin(u) + 0.6)) * Math.cos(u),
          from + z * 1.9 + z * 1.45 * Math.sin(u),
        ];
      });
      add(through(bulb), on ? 2.4 : 1.6, colors, on ? undefined : 0.4);
      if (on)
        add(
          through([
            [x, from + z * 1.5],
            [x + 0.3, from + z * 2.4],
          ]),
          z * 1.25,
          colors,
        );
    }
  }
};

/** A shelf for a year, a book for a month. */
const shelf: Draw = (months, add) => {
  const h = Math.min(64, 184 / months.years);
  const next = random('shelf');
  for (const year of range(months.years)) {
    const y = 100 - (h * months.years) / 2 + h * (year + 1) - 3;
    add(curve(`5,${y} 70,${y + 1} 130,${y - 1} 195,${y}`), Math.min(4.4, h * 0.09), SAVING);
    for (const m of TWELVE) {
      const on = months.has(year * 12 + m);
      const tall = h * (0.5 + 0.3 * next());
      const [x, w, b] = [11 + 15 * m, 8 + next() * 3.5, y - 3];
      const colors = flat(((m * 7 + year * 3) % 12) / 16);
      const book = `${x},${b} ${x},${b - tall} ${x + w},${b - tall} ${x + w},${b} ${x},${b}`;
      add(line(book), on ? 2.4 : 1.5, colors, on ? undefined : 0.35);
      if (on) add(line(`${x + w / 2},${b - 3.5} ${x + w / 2},${b - tall + 3.5}`), w * 0.42, colors, 0.55);
    }
  }
};

/** Objects in a grid, at most three in a row; `draw` gets the middle of one, its size and its pen. */
const inGrid =
  (
    draw: (
      o: { x: number; y: number; size: number; pen: number; year: number; done: boolean; tight: number },
      has: (month: number) => boolean,
      add: Add,
    ) => void,
  ): Draw =>
  (months, add) => {
    const columns = Math.min(3, months.years);
    const rows = Math.ceil(months.years / 3);
    const w = 190 / columns;
    const h = Math.min(190 / rows, w * 1.35);
    for (const year of range(Math.ceil(months.count / 12)))
      draw(
        {
          x: 5 + w * (year % 3) + w / 2,
          y: 100 - (h * rows) / 2 + h * (Math.trunc(year / 3) + 0.5),
          size: Math.min(w * 0.94, h * 0.94, 150),
          pen: Math.max(2, Math.min(4.6, Math.min(w * 0.94, h * 0.94, 150) / 26)),
          year,
          done: (year + 1) * 12 <= months.count,
          tight: Math.min(w * (columns > 1 ? 0.8 : 0.94), h * 0.94, 150),
        },
        (m) => months.has(year * 12 + m),
        add,
      );
  };

/** A sun for a year, a ray for a month. */
const sun = inGrid(({ x, y, size: b, pen, year, done }, has, add) => {
  const colors = [INVESTING[0]!, '#e332bc'];
  add(ring(x, y, b * 0.2, -80, 1.08), pen, colors);
  if (done)
    add(hatch(ring(x, y, b * 0.17, 0, 1), b * 0.075, -0.7, random(`sun${year}`), 2), pen * 0.55, colors, 0.6);
  for (const m of TWELVE) {
    const a = (m * Math.PI) / 6 - Math.PI / 2;
    const on = has(m);
    const far = on ? (m % 2 ? 0.46 : 0.5) : 0.42;
    const ray = `${x + b * 0.28 * Math.cos(a)},${y + b * 0.28 * Math.sin(a)} ${x + b * far * Math.cos(a + 0.05)},${y + b * far * Math.sin(a + 0.05)}`;
    add(line(ray), pen * (on ? 1.35 : 0.5), flat(0.35 + 0.65 * (m / 11)), on ? undefined : 0.35);
  }
});

/** A bunch for a year, a balloon for a month. */
const balloons = inGrid(({ x: cx, y: cy, size: b, pen }, has, add) => {
  const places: Point[] = [
    [-0.13, -0.42],
    [0.13, -0.42],
    [-0.27, -0.24],
    [0, -0.25],
    [0.27, -0.24],
    [-0.38, -0.05],
    [-0.13, -0.06],
    [0.13, -0.06],
    [0.38, -0.05],
    [-0.25, 0.13],
    [0, 0.13],
    [0.25, 0.13],
  ];
  const hand: Point = [cx, cy + b * 0.5];
  const all = [10, 9, 11, 6, 7, 5, 8, 3, 2, 4, 0, 1].map((place, m) => ({
    x: cx + places[place]![0] * b,
    y: cy + places[place]![1] * b,
    on: has(m),
    colors: flat(((place * 5) % 12) / 11),
  }));
  for (const { x, y, on, colors } of all)
    if (on)
      add(
        through([[x, y + b * 0.095], [x + (cx - x) * 0.45 + 2, y + (hand[1] - y) * 0.55], hand]),
        pen * 0.42,
        colors,
        0.75,
      );
  for (const { x, y, on, colors } of all) {
    if (on) add(ring(x, y, b * 0.045, 0, 1.1, b * 0.055), b * 0.095, colors, 0.45);
    add(ring(x, y, b * 0.082, 60, 1.06, b * 0.098), pen * (on ? 0.85 : 0.4), colors, on ? undefined : 0.35);
  }
});

/** A constellation for a year, a star for a month. */
const stars = inGrid(({ x: cx, y: cy, tight: b, pen, year }, has, add) => {
  const places = (
    [
      [0.06, 0.55],
      [0.16, 0.3],
      [0.3, 0.15],
      [0.42, 0.36],
      [0.34, 0.6],
      [0.2, 0.82],
      [0.44, 0.9],
      [0.6, 0.7],
      [0.58, 0.42],
      [0.72, 0.2],
      [0.9, 0.3],
      [0.86, 0.6],
    ] as Point[]
  ).map(([u, v]): Point => [
    cx + b * ((year % 2 ? 1 - u : u) - 0.5),
    cy + b * ((year % 3 === 2 ? 1 - v : v) - 0.5) * 0.95,
  ]);
  for (let m = 1; m < 12; m++) {
    if (!has(m) || !has(m - 1)) continue;
    const [p, q] = [places[m - 1]!, places[m]!];
    const t = Math.min(0.35, (b * 0.075) / distance(p, q));
    const [u, v] = [(q[0] - p[0]) * t, (q[1] - p[1]) * t];
    add(line(`${p[0] + u},${p[1] + v} ${q[0] - u},${q[1] - v}`), pen * 0.55, flat((m - 1) / 11), 0.7);
  }
  places.forEach(([x, y], m) => {
    const colors = flat(m / 11);
    if (!has(m)) return add(ring(x, y, b * 0.022, 0, 1.1), pen * 0.45, colors, 0.45);
    const z = b * (m % 3 ? 0.05 : 0.066);
    const points = range(11).map((i) => {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 ? z * 0.48 : z;
      return `${x + r * Math.cos(a)},${y + r * Math.sin(a)}`;
    });
    add(line(points.join(' ')), pen * 0.8, colors);
  });
});

const DRAW: Record<StreakArt, Draw> = { city, orchard, bridge, lights, shelf, sun, balloons, stars };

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
