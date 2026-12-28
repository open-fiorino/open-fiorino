import { blend, NEON } from './ink';
import { loops } from './logo';
import { distance, type Point, type Stroke, through } from './pen';

/** Colours of the letters: dark on light backgrounds, white on dark ones; `mono` is all white, circle too. */
export type WordmarkInk = 'dark' | 'white' | 'mono';
const INK: Record<WordmarkInk, string> = { dark: '#061b31', white: '#ffffff', mono: '#ffffff' };

/** Time to write the whole name; the circle takes the first `WORDMARK_CIRCLE_TIME` of it. */
export const WORDMARK_TIME = 1200;
export const WORDMARK_CIRCLE_TIME = 450;
/** Up to this many pixels high the line is thicker, so the letters stay readable. */
export const WORDMARK_THIN = 101;

/** The sheet in units of the drawing: the baseline is at y 100, the top of small letters at y 0. */
export interface WordmarkSheet {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Wordmark {
  sheet: WordmarkSheet;
  /** Middle of the capital letters, the O and the F, from top to bottom; the tail of the "p" does not count. */
  capitals: number;
  /** In the order the pen draws them: the circle first, then the letters. */
  pieces: { d: string; color: string; width: number; delay: number; circle: boolean; capital: boolean }[];
}

const points = (text: string): Point[] =>
  text
    .trim()
    .split(/\s+/)
    .map((p) => p.split(',').map(Number) as Point);
const lengths = (line: Stroke) => {
  let sum = 0;
  return line.map((p, i) => (i ? (sum += distance(line[i - 1]!, p)) : 0));
};
const slant = ([x, y]: Point): Point => [x - (y - 100) * 0.13, y];

/** Joined letters: how far the pen moves on, and the points it goes through. */
const JOINED: Record<string, [number, string]> = {
  p: [
    100,
    '10,22 20,0 21,8 19,70 13,164 14,160 20,90 28,34 46,5 68,8 79,38 72,76 50,98 30,90 32,88 56,97 82,92 100,74',
  ],
  e: [78, '26,62 50,38 50,10 32,1 14,20 8,56 20,90 42,99 62,90 78,72'],
  I: [50, '8,3 14,8 14,50 17,86 28,98 40,91 50,72'],
  o: [98, '12,46 26,14 47,2 47,2 23,10 9,46 16,84 40,99 65,86 76,52 68,18 49,3 56,8 76,14 98,6'],
  r: [62, '8,2 13,12 13,56 11,99 12,92 17,44 32,12 48,4 62,3'],
  n: [104, '12,26 20,0 21,8 19,50 18,99 19,92 25,44 44,9 62,5 70,26 68,70 75,95 88,93 104,72'],
  N: [92, '12,26 20,0 21,8 19,50 18,99 19,92 25,44 44,9 62,5 70,26 68,70 74,95 92,90'],
};
function joined(text: string, from: number) {
  const line: Point[] = [];
  const dots: Point[] = [];
  let x = from;
  for (const c of text) {
    const [advance, at] = JOINED[c]!;
    for (const [u, v] of points(at)) line.push([u * 1.06 + x, v]);
    if (c === 'I') dots.push([x + 20, -38]);
    x += advance * 1.06;
  }
  return { line, dots, end: x };
}

interface Line {
  line: Stroke;
  width: number;
  /** Length of the line drawn in the colours of the circle; the rest is in the ink of the letters. */
  circle?: number;
  capital?: boolean;
}

/** The circle of the logo, standing on the baseline as the O, its line running on into "penFiorino". */
function lines(thick: boolean): { all: Line[]; sheet: WordmarkSheet; capitals: number } {
  const width = thick ? 16.5 : 11.5;
  const ring = (thick ? loops(2.08, 64, 0.17) : loops(3.12, 68, 0.13)).map(([a, b]): Point => [
    -24 + a * 1.02,
    b * 1.02,
  ]);
  const drop = 102 - Math.max(...ring.map((p) => p[1]));
  const circle = ring.map(([x, y]): Point => [x, y + drop]).slice(0, thick ? -14 : -10);
  const pen = joined('peN', 180);
  pen.line.splice(0, 3);
  const h = circle.length;
  const bridge: Point[] = thick
    ? [
        [112, -50],
        [150, -43],
        [178, -17],
        [193, 22],
      ]
    : [
        [118, -55],
        [153, -45],
        [179, -17],
        [193, 22],
      ];
  const on = through([...[24, 16, 8, 1].map((i) => circle[h - i]!), ...bridge, ...pen.line.map(slant)]);
  const last = circle[h - 1]!;
  const nearest = on.reduce((best, p, i) => (distance(p, last) < distance(on[best]!, last) ? i : best), 0);
  const f = pen.end + 15;
  const part = (text: string) => through(points(text).map(([u, v]) => slant([u + f, v])));
  const rest = joined('IorIno', f + 76);
  const f1 = part('14,-64 12,20 10,99');
  const f2 = part('-6,-58 14,-68 50,-70 96,-77');
  const heights = [...circle, ...f1, ...f2].map((p) => p[1]);
  const all: Line[] = [
    { line: [...circle, ...on.slice(nearest + 1)], width, circle: lengths(circle).at(-1)! },
    { line: f1, width, capital: true },
    { line: f2, width, capital: true },
    {
      line: through([[f + 13, 12] as Point, [f + 46, 8] as Point, ...rest.line].map(slant)),
      width,
    },
    ...rest.dots.map((p) => {
      const [x, y] = slant(p);
      return {
        line: [
          [x, y],
          [x + 1, y + 3],
        ] as Stroke,
        width: width * 1.3,
      };
    }),
  ];
  return {
    all,
    sheet: { x: -6, y: -86, width: rest.end + 28, height: 266 },
    capitals: (Math.min(...heights) + Math.max(...heights)) / 2,
  };
}

/** The colour at `far` along a line: the colours of the circle, then a short pink and violet way into the ink. */
function colorOf(line: Line, far: number, long: number, ink: WordmarkInk) {
  if (ink === 'mono') return INK.mono;
  if (line.circle === undefined) return INK[ink];
  const circle = Math.min(line.circle, long);
  const rgb =
    far <= circle
      ? blend(NEON, far / circle)
      : blend(['#ff2e9a', '#8a3bff', INK[ink]], Math.min(1, (far - circle) / 150));
  return `rgb(${rgb.join(' ')})`;
}

/** Pieces are about this long in units of the drawing: shorter where the colour flows. */
const PIECE = { flowing: 14, ink: 24 };

/**
 * The name of the app written with the line of the logo, as pieces of SVG paths with their colour, thickness and the
 * moment the pen gets there. The same input always gives the same drawing.
 */
export function wordmark(thick: boolean, ink: WordmarkInk): Wordmark {
  const { all, sheet, capitals } = lines(thick);
  const measured = all.map((l) => ({ ...l, far: lengths(l.line) }));
  const circleLength = measured[0]!.circle!;
  const total = measured.reduce((sum, l) => sum + l.far.at(-1)!, 0);
  const letters = total - circleLength;
  const pieces: Wordmark['pieces'] = [];
  let before = 0;
  for (const l of measured) {
    const long = l.far.at(-1)!;
    let a = 0;
    while (a < l.line.length - 1) {
      const flowing = l.circle !== undefined && l.far[a]! < l.circle + 150;
      let b = a + 1;
      while (b < l.line.length - 1 && l.far[b]! - l.far[a]! < PIECE[flowing ? 'flowing' : 'ink']) b++;
      const middle = (l.far[a]! + l.far[b]!) / 2;
      const end = long < 8 ? 1 : Math.min(1, 0.68 + Math.min(middle, long - middle) / 34);
      const at = before + l.far[a]!;
      const circle = at < circleLength;
      pieces.push({
        d: `M${l.line
          .slice(a, b + 1)
          .map((p) => p.map((v) => +v.toFixed(1)).join(' '))
          .join('L')}`,
        color: colorOf(l, middle, long, ink),
        width: +(l.width * end * (0.95 + 0.09 * Math.sin(middle / 29 + l.width))).toFixed(2),
        delay: Math.round(
          circle
            ? (at / circleLength) * WORDMARK_CIRCLE_TIME
            : WORDMARK_CIRCLE_TIME +
                ((at - circleLength) / letters) * (WORDMARK_TIME - WORDMARK_CIRCLE_TIME - 20),
        ),
        circle,
        capital: circle || !!l.capital,
      });
      a = b;
    }
    before += long;
  }
  return { sheet, capitals, pieces };
}

/** The sheet of the drawing, the same for both thicknesses. */
export const WORDMARK_SHEET: Readonly<WordmarkSheet> = lines(true).sheet;
