import { distance, type Stroke } from './pen';

export const NEON = ['#00b8f0', '#4a5bff', '#8a3bff', '#e332bc', '#ff2e9a'];

type Rgb = [r: number, g: number, b: number];
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** The colour at `t`, 0 to 1, of a row of colours that flow into each other. */
export function blend(colors: string[], t: number): Rgb {
  const at = Math.max(0, Math.min(0.9999, t)) * (colors.length - 1);
  const i = Math.trunc(at);
  const [a, b] = [rgb(colors[i]!), rgb(colors[i + 1]!)];
  return a.map((x, j) => Math.round(x + (b[j]! - x) * (at - i))) as Rgb;
}
/** One colour of a row, twice, as ink of one colour. */
export function flat(t: number, colors = NEON): [string, string] {
  const hex = `#${blend(colors, t)
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
  return [hex, hex];
}

/** A line to draw. The colours flow along all lines of one `group`. */
export interface Ink {
  line: Stroke;
  width: number;
  colors: string[];
  group: string;
  /** Share of the colour left on white, for hatching and what is still to come. */
  pale?: number;
}
export interface Drawing {
  /** White shapes under the lines. */
  paper: Stroke[];
  lines: (Ink & { far: number[]; before: number; total: number })[];
}

/** Lengths the painter needs, found once. */
export function drawingOf(inks: Ink[], paper: Stroke[] = []): Drawing {
  const totals = new Map<string, number>();
  const lines = inks
    .filter((i) => i.line.length > 1)
    .map((ink) => {
      let sum = 0;
      const far = ink.line.map((p, i) => (i ? (sum += distance(ink.line[i - 1]!, p)) : 0));
      const key = `${ink.group}|${ink.pale ?? ''}`;
      const before = totals.get(key) ?? 0;
      totals.set(key, before + sum);
      return { ...ink, key, far, before };
    });
  return { paper, lines: lines.map(({ key, ...l }) => ({ ...l, total: totals.get(key)! })) };
}

/** Paints the first `share` of a drawing, 0 to 1, on a sheet of 200 x 200. */
export function paint(x: CanvasRenderingContext2D, { paper, lines }: Drawing, share = 1): void {
  if (paper.length) {
    const sheet = x.createLinearGradient(40, 10, 160, 190);
    sheet.addColorStop(0, '#fff');
    sheet.addColorStop(1, '#e9ebff');
    x.fillStyle = sheet;
    x.globalAlpha = Math.min(1, share * 5);
    for (const p of paper) {
      x.beginPath();
      p.forEach(([a, b]) => x.lineTo(a, b));
      x.fill();
    }
    x.globalAlpha = 1;
  }
  x.lineCap = x.lineJoin = 'round';
  const pause = 8;
  let left = lines.reduce((sum, l) => sum + l.far.at(-1)! + pause, 0) * share;
  for (const { line, far, width, colors, pale, before, total } of lines) {
    if (left <= 0) return;
    const long = far.at(-1)!;
    for (let i = 1; i < line.length && far[i]! <= left; i++) {
      const at = far[i]!;
      // A pen starts and ends thinner, and presses a little unevenly.
      const press =
        Math.min(1, 0.55 + Math.min(at, long - at) / 16) * (0.93 + 0.13 * Math.sin(at / 23 + width));
      const color = blend(colors, (before + at) / total);
      x.strokeStyle = `rgb(${pale ? color.map((v) => Math.round(255 - (255 - v) * pale)) : color})`;
      x.lineWidth = width * press;
      x.beginPath();
      x.moveTo(...line[i - 1]!);
      x.lineTo(...line[i]!);
      x.stroke();
    }
    left -= long + pause;
  }
}

/** A line as the `d` of an SVG path, with points at least `apart` from each other. */
export function pathOf(line: Stroke, scale = 1, apart = 5): string {
  let last = line[0]!;
  let out = '';
  line.forEach((p, i) => {
    if (i && i < line.length - 1 && distance(last, p) <= apart) return;
    out += `${i ? 'L' : 'M'}${+(p[0] * scale).toFixed(2)} ${+(p[1] * scale).toFixed(2)}`;
    last = p;
  });
  return out;
}
