import { blend, NEON } from './ink';
import { distance, type Point, through } from './pen';

/** One piece of the logo's line: SVG has no colour that runs along a line, so it is made of short ones. */
export interface LogoPiece {
  d: string;
  color: string;
  width: number;
  /** When the pen gets there, in milliseconds. */
  delay: number;
}
/** Time to draw the logo. */
export const LOGO_TIME = 1100;
/** Below this many pixels the circle has fewer turns and a thicker line. */
export const LOGO_LARGE = 64;

/** A circle drawn round and round by one hand. */
function loops(turns: number, radius: number, sway: number) {
  const steps = turns * 22;
  const points = Array.from({ length: Math.floor(steps) + 1 }, (_, i): Point => {
    const t = i / steps;
    const angle = ((-115 + 360 * turns * t) * Math.PI) / 180;
    const r = radius * (1 + sway * Math.sin(t * turns * 2.1 + 0.6));
    const flat = 1 + 0.07 * Math.sin(t * turns * 3.1);
    return [
      100 + r * flat * Math.cos(angle) + 6 * Math.sin(t * 5),
      100 + r * (2 - flat) * Math.sin(angle) + 5 * Math.cos(t * 4),
    ];
  });
  return through(points);
}

/** The logo on a sheet of 200 x 200, as pieces in the order they are drawn. */
export function logoPieces(large: boolean): LogoPiece[] {
  const line = large ? loops(3.12, 68, 0.13) : loops(2.08, 64, 0.17);
  const width = large ? 9.5 : 17;
  const count = large ? 140 : 56;
  let long = 0;
  const far = line.map((p, i) => (i ? (long += distance(line[i - 1]!, p)) : 0));
  return Array.from({ length: count }, (_, i) => {
    const [a, b] = [i, i + 1].map((n) => Math.round(((line.length - 1) * n) / count)) as [number, number];
    const points = [0, 1, 2, 3].map((j) => line[Math.round(a + ((b - a) * j) / 3)]!);
    const middle = far[Math.round((a + b) / 2)]!;
    const press =
      Math.min(1, 0.55 + Math.min(middle, long - middle) / 16) *
      (0.93 + 0.13 * Math.sin(middle / 23 + width));
    // The hand is slower at the start and at the end.
    const share = i / count;
    const time = share < 0.5 ? Math.sqrt(share / 2) : 1 - Math.sqrt((1 - share) / 2);
    return {
      d: `M${points.map((p) => p.map((v) => +v.toFixed(1)).join(' ')).join('L')}`,
      color: `rgb(${blend(NEON, middle / long).join(' ')})`,
      width: +(width * press).toFixed(2),
      delay: Math.round(time * LOGO_TIME),
    };
  });
}
