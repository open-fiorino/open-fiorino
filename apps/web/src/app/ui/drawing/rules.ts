import type { BadgeArt } from './badges';
import { curve, line, type Point, ring, type Shape, type Stroke, through } from './pen';
import { letters, together } from './shapes';

const pillow = (x: number, y: number, w: number, h: number): Stroke => {
  const q = (a: number, b: number): Point => [x + a * w, y + b * h];
  return through([
    q(-0.98, -0.93),
    q(-0.5, -0.8),
    q(0, -0.86),
    q(0.5, -0.78),
    q(1, -1),
    q(1.02, -0.96),
    q(0.9, -0.4),
    q(0.9, 0.3),
    q(1.02, 0.94),
    q(0.98, 0.98),
    q(0.45, 0.82),
    q(-0.1, 0.9),
    q(-0.55, 0.8),
    q(-1, 1),
    q(-1.03, 0.95),
    q(-0.89, 0.35),
    q(-0.9, -0.35),
    q(-1.02, -0.98),
    q(-0.8, -0.86),
  ]);
};

/** A stack of `n` coins standing at `x`. */
const coins = (x: number, n: number): Shape => {
  const [y, d] = [158, 15];
  const o: Stroke[] = [];
  for (let i = 0; i < n; i++)
    o.push(
      curve(
        `${x - 19},${y - i * d - 9} ${x - 19},${y - i * d} ${x},${y - i * d + 9} ${x + 19},${y - i * d} ${x + 19},${y - i * d - 9}`,
      ),
    );
  o.push(ring(x, y - n * d + 4, 19, -60, 1.05, 8));
  return {
    fill: [
      line(
        `${x - 19},${y - n * d + 6} ${x + 19},${y - n * d + 6} ${x + 19},${y + 4} ${x - 19},${y + 4} ${x - 19},${y - n * d + 6}`,
      ),
    ],
    lines: o,
  };
};

const umbrella = (x: number, y: number, z: number): Shape => ({
  fill: [
    through([
      [x - z, y],
      [x - z * 0.7, y - z * 0.6],
      [x, y - z * 0.86],
      [x + z * 0.7, y - z * 0.6],
      [x + z, y],
      [x, y + 2],
      [x - z, y],
    ]),
  ],
  lines: [
    curve(
      `${x - z},${y} ${x - z * 0.7},${y - z * 0.6} ${x},${y - z * 0.86} ${x + z * 0.7},${y - z * 0.6} ${x + z},${y}`,
    ),
    curve(`${x - z},${y} ${x - z * 0.66},${y - z * 0.2} ${x - z * 0.34},${y}`),
    curve(`${x - z * 0.34},${y} ${x},${y - z * 0.2} ${x + z * 0.34},${y}`),
    curve(`${x + z * 0.34},${y} ${x + z * 0.66},${y - z * 0.2} ${x + z},${y}`),
    line(`${x},${y - z * 0.1} ${x + 3},172`),
  ],
});

/** A basket with eggs at these shares of its width. */
const basket = (x: number, y: number, w: number, eggs: number[]): Shape => {
  const edge = `${x - w},${y} ${x + w},${y} ${x + w * 0.72},${y + w * 0.9} ${x - w * 0.72},${y + w * 0.9} ${x - w},${y}`;
  return {
    fill: [line(edge)],
    lines: [
      line(edge),
      curve(
        `${x - w * 0.86},${y - 3} ${x - w * 0.6},${y - w * 0.85} ${x},${y - w * 1.25} ${x + w * 0.6},${y - w * 0.85} ${x + w * 0.86},${y - 3}`,
      ),
      ...eggs.map((q) => {
        const r = Math.max(9, w * 0.27);
        return curve(
          `${x + q * w - r},${y - 3} ${x + q * w - r * 0.75},${y - r * 1.1} ${x + q * w},${y - r * 1.75} ${x + q * w + r * 0.75},${y - r * 1.1} ${x + q * w + r},${y - 3}`,
        );
      }),
    ],
  };
};

/** The five rules of a good investor, each with the frame of the pillar it is about. */
export const RULE_ART = {
  safetyCushion: {
    pillar: 'saving',
    levels: [
      () => ({
        fill: [pillow(100, 104, 70, 46)],
        lines: [
          pillow(100, 104, 70, 46),
          curve('46,72 54,80 57,90'),
          curve('153,136 145,129 142,119'),
          curve('86,100 94,106 104,105 112,98'),
        ],
      }),
    ],
  },
  regularity: {
    pillar: 'investing',
    levels: [() => together(coins(50, 3), coins(100, 5), coins(150, 7))],
  },
  futureAccount: {
    pillar: 'investing',
    levels: [
      () => {
        const a = umbrella(100, 88, 52);
        a.lines.push(curve('46,172 80,168 120,174 156,170'));
        return a;
      },
    ],
  },
  spreadRisk: {
    pillar: 'investing',
    levels: [() => basket(100, 112, 54, [-0.4, 0.4])],
  },
  patience: {
    pillar: 'investing',
    levels: [
      () => ({
        fill: [],
        lines: [
          curve('38,170 52,136 92,120 100,100 88,84 92,66 106,52'),
          curve('116,170 124,146 142,124 138,98 122,82 124,66 130,52'),
          line('82,158 88,146'),
          line('110,122 116,112'),
          line('107,84 109,72'),
          ring(118, 34, 12, -60, 1.08),
          ...letters('3', 160, 64, 30),
        ],
      }),
    ],
  },
} satisfies Record<string, BadgeArt>;

export type RuleArtName = keyof typeof RULE_ART;
