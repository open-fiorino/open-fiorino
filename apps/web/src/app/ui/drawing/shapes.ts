import { curve, disc, line, type Point, ring, type Shape, type Stroke, through } from './pen';

/** Pieces that repeat in the drawings. */

export const box = (x: number, y: number, w: number, h: number): Stroke =>
  line(`${x},${y} ${x + w},${y} ${x + w},${y + h} ${x},${y + h} ${x},${y - 1}`);
/** Outline of a page with a cut corner, for `line`. */
export const page = (x: number, y: number, w: number, h: number, corner = 18): string =>
  `${x},${y} ${x + w - corner},${y} ${x + w},${y + corner} ${x + w},${y + h} ${x},${y + h} ${x},${y - 1}`;
export const tick = (x: number, y: number, size = 9): Stroke =>
  line(`${x - size},${y} ${x - size * 0.2},${y + size * 0.8} ${x + size * 1.1},${y - size * 0.9}`);
export const plus = (x: number, y: number, size = 14): Stroke[] => [
  line(`${x},${y - size} ${x},${y + size}`),
  line(`${x - size},${y} ${x + size},${y}`),
];
export const coin = (x: number, y: number, r: number): Stroke[] => [
  ring(x, y, r, -70, 1.07),
  line(`${x},${y - r * 0.45} ${x + 0.5},${y + r * 0.45}`),
];
export function arrow(x1: number, y1: number, x2: number, y2: number, head = 11): Stroke[] {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const end = (t: number) => `${x2 - head * Math.cos(angle + t)},${y2 - head * Math.sin(angle + t)}`;
  return [line(`${x1},${y1} ${x2},${y2}`), line(`${end(0.6)} ${x2},${y2} ${end(-0.6)}`)];
}
export const star = (x: number, y: number, size: number): Stroke =>
  line(
    Array.from({ length: 11 }, (_, i) => {
      const angle = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 ? size * 0.45 : size;
      return `${x + r * Math.cos(angle)},${y + r * Math.sin(angle)}`;
    }).join(' '),
  );
export const heart = (x: number, y: number, z: number): Stroke =>
  through([
    [x, y + z],
    [x - z * 0.7, y + z * 0.3],
    [x - z, y - z * 0.35],
    [x - z * 0.5, y - z * 0.75],
    [x, y - z * 0.25],
    [x + z * 0.5, y - z * 0.75],
    [x + z, y - z * 0.35],
    [x + z * 0.7, y + z * 0.3],
    [x, y + z],
  ]);
/** The outline of a leaf and its vein; `angle` in degrees. */
export function leaf(x: number, y: number, long: number, angle: number, wide = 0.42): [Stroke, Stroke] {
  const r = (angle * Math.PI) / 180;
  const at = (u: number, v: number): Point => [
    x + long * (u * Math.cos(r) - v * Math.sin(r)),
    y + long * (u * Math.sin(r) + v * Math.cos(r)),
  ];
  return [
    through([
      at(0, 0),
      at(0.3, -wide * 0.8),
      at(0.7, -wide * 0.75),
      at(1, 0),
      at(0.72, wide * 0.62),
      at(0.32, wide * 0.6),
      at(0, 0),
    ]),
    through([at(0.05, 0), at(0.35, -0.04), at(0.66, 0.02)]),
  ];
}
export const person = (x: number, y: number, z: number): Shape => ({
  fill: [
    disc(x, y, z * 0.42),
    through([
      [x - z * 0.72, y + z * 1.5],
      [x - z * 0.6, y + z * 0.8],
      [x, y + z * 0.56],
      [x + z * 0.6, y + z * 0.8],
      [x + z * 0.72, y + z * 1.5],
      [x - z * 0.72, y + z * 1.5],
    ]),
  ],
  lines: [
    ring(x, y, z * 0.42, -60, 1.07),
    curve(
      `${x - z * 0.74},${y + z * 1.5} ${x - z * 0.6},${y + z * 0.8} ${x},${y + z * 0.56} ${x + z * 0.6},${y + z * 0.8} ${x + z * 0.74},${y + z * 1.5}`,
    ),
  ],
});
export const together = (...all: Shape[]): Shape => ({
  fill: all.flatMap((s) => s.fill),
  lines: all.flatMap((s) => s.lines),
});

/** Letters and digits as strokes in a box of 1 x 1; `o` is an oval, `~` starts a curve. */
const LETTERS: Record<string, string[]> = {
  T: ['0,0 1,0', '.5,0 .5,1'],
  0: ['o'],
  1: ['0,.25 .5,0 .5,1'],
  2: ['~0,.25 .4,0 .85,.2 .7,.55 0,1', '0,1 1,1'],
  3: ['~0,.1 .6,0 .8,.25 .35,.47', '~.35,.47 .95,.6 .75,.95 0,.92'],
  5: ['.9,0 .1,0 .05,.45', '~.05,.45 .7,.38 .95,.7 .6,1 0,.93'],
  7: ['0,0 1,0 .35,1'],
  I: ['.5,0 .5,1'],
  K: ['.05,0 .05,1', '.95,0 .1,.55', '.3,.45 1,1'],
  E: ['.95,0 .05,0 .05,1 .95,1', '.05,.5 .75,.5'],
  O: ['o'],
  P: ['.05,1 .05,0', '~.05,0 .8,.02 .9,.3 .7,.52 .05,.52'],
  x: ['0,.35 .9,1', '.9,.35 0,1'],
  Z: ['0,0 1,0 0,1 1,1'],
  '+': ['.5,.15 .5,.85', '.1,.5 .9,.5'],
};
/** A word centred at `x`, its top at `y`. */
export function letters(
  word: string,
  x: number,
  y: number,
  h: number,
  w = h * 0.62,
  gap = h * 0.3,
): Stroke[] {
  const wide = (c: string) => (c === 'I' || c === '1' ? w * 0.6 : w);
  let left = x - ([...word].reduce((sum, c) => sum + wide(c) + gap, 0) - gap) / 2;
  return [...word].flatMap((c) => {
    const [own, at] = [wide(c), left];
    left += own + gap;
    return LETTERS[c]!.map((part) => {
      if (part === 'o') return ring(at + own / 2, y + h / 2, own / 2, -70, 1.08, h / 2);
      const smooth = part[0] === '~';
      const text = (smooth ? part.slice(1) : part)
        .split(' ')
        .map((p) => p.split(',').map(Number))
        .map(([a, b]) => `${at + a! * own},${y + b! * h}`)
        .join(' ');
      return smooth ? curve(text) : line(text);
    });
  });
}
