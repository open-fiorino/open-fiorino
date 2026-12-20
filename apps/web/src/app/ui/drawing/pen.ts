/** Pen strokes on a sheet of 200 x 200, as if by one hand. The same input always gives the same line. */
export type Point = [x: number, y: number];
export type Stroke = Point[];
/** Outlines filled with hatching and the lines over them. */
export interface Shape {
  fill: Stroke[];
  lines: Stroke[];
}

/** Numbers from 0 to 1 that depend only on the seed. */
export function random(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** `12,34 56,78` as points. */
const points = (text: string): Point[] =>
  text
    .trim()
    .split(/\s+/)
    .map((p) => p.split(',').map(Number) as Point);

export const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const lengthOf = (line: Stroke) =>
  line.reduce((sum, p, i) => (i ? sum + distance(line[i - 1]!, p) : 0), 0);

/** A smooth curve through the points (Catmull-Rom), sampled evenly. */
export function through(p: Point[]): Stroke {
  const out: Stroke = [];
  for (let i = 0; i < p.length - 1; i++) {
    const b = p[i]!;
    const c = p[i + 1]!;
    const a = p[i - 1] ?? b;
    const d = p[i + 2] ?? c;
    const steps = Math.max(4, Math.trunc(distance(b, c) / 1.5));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const at = (j: 0 | 1) =>
        0.5 *
        (2 * b[j] +
          (c[j] - a[j]) * t +
          (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t +
          (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
      out.push([at(0), at(1)]);
    }
  }
  out.push(p[p.length - 1]!);
  return out;
}

/** A smooth curve: `curve('12,34 56,78 90,12')`. */
export const curve = (text: string): Stroke => through(points(text));

/** Straight pieces with corners, each bent a little, as by hand. */
export function line(text: string): Stroke {
  const p = points(text);
  const out: Stroke = [];
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b] = [p[i]!, p[i + 1]!];
    const long = distance(a, b);
    const steps = Math.max(3, Math.trunc(long / 1.5));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const bend = Math.sin(Math.PI * t) * long * 0.022;
      out.push([
        a[0] + (b[0] - a[0]) * t - ((b[1] - a[1]) / long) * bend,
        a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / long) * bend,
      ]);
    }
  }
  out.push(p[p.length - 1]!);
  return out;
}

/** An ellipse from the angle `from` in degrees, a bit more than one `turn`, its radius drifting by `drift`. */
export function ring(
  x: number,
  y: number,
  r: number,
  from = -100,
  turn = 1.08,
  ry = r,
  drift = 0.05,
): Stroke {
  const steps = Math.max(16, Math.trunc(r * turn * 4));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const angle = ((from + 360 * turn * t) * Math.PI) / 180;
    const more = 1 + drift * (t - 0.5) * 2;
    return [x + r * more * Math.cos(angle), y + ry * more * Math.sin(angle)];
  });
}

/** A closed ellipse, for hatching. */
export const disc = (x: number, y: number, r: number, ry = r): Stroke => ring(x, y, r, 0, 1, ry, 0);

export const dot = (x: number, y: number): Stroke => line(`${x},${y} ${x + 1},${y + 1}`);

const turned = (line: Stroke, angle: number): Stroke => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return line.map(([x, y]) => [x * c - y * s, x * s + y * c]);
};

/** Fills an outline with one zigzag line. */
export function hatch(area: Stroke, step: number, angle: number, next: () => number, shake: number): Stroke {
  const flat = turned(area, -angle);
  const ys = flat.map((p) => p[1]);
  const bottom = Math.max(...ys);
  const turns: Stroke = [];
  let back = false;
  for (let y = Math.min(...ys) + step * 0.55; y < bottom - step * 0.2; y += step / 2) {
    const xs: number[] = [];
    flat.forEach((a, i) => {
      const b = flat[(i + 1) % flat.length]!;
      if (a[1] <= y !== b[1] <= y) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    });
    if (xs.length < 2) continue;
    const x = back ? Math.max(...xs) : Math.min(...xs);
    turns.push([
      x + (next() - 0.5) * shake + (back ? -1 : 1) * step * 0.35,
      y + (next() - 0.5) * shake * 0.3,
    ]);
    back = !back;
  }
  if (turns.length < 2) return [];
  const full = turns.flatMap((a, i): Stroke => {
    const b = turns[i + 1];
    return b ? [a, [a[0] + (b[0] - a[0]) * 0.5, a[1] + (b[1] - a[1]) * 0.5 + (next() - 0.5) * 2]] : [a];
  });
  return through(turned(full, angle));
}

/** How a hand shakes: a slow wave, a quicker one, each for x and y, and the share of the quicker one. */
export interface Shake {
  slow: Point;
  quick: Point;
  share: number;
}
export const CALM: Shake = { slow: [26, 23], quick: [11, 12], share: 0.5 };
export const LIVELY: Shake = { slow: [17, 15], quick: [7.3, 8.1], share: 0.6 };

/** Moves a line a little off its place, slowly along its length. */
export function shaken(
  line: Stroke,
  by: number,
  next: () => number,
  { slow, quick, share }: Shake = CALM,
): Stroke {
  const [a, b] = [next() * 9, next() * 9];
  let far = 0;
  return line.map((p, i) => {
    if (i) far += distance(line[i - 1]!, p);
    return [
      p[0] + by * (Math.sin(far / slow[0] + a) + share * Math.sin(far / quick[0] + b)),
      p[1] + by * (Math.sin(far / slow[1] + b) + share * Math.sin(far / quick[1] + a)),
    ];
  });
}

function away([x, y]: Point, line: Stroke): number {
  let least = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = line[i - 1]!;
    const [u, v] = [line[i]![0] - a, line[i]![1] - b];
    const t = Math.max(0, Math.min(1, ((x - a) * u + (y - b) * v) / (u * u + v * v || 1)));
    least = Math.min(least, Math.hypot(x - a - t * u, y - b - t * v));
  }
  return least;
}
function inside([x, y]: Point, area: Stroke): boolean {
  let is = false;
  for (let i = 0, j = area.length - 1; i < area.length; j = i++) {
    const [a, b] = area[i]!;
    const [c, d] = area[j]!;
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) is = !is;
  }
  return is;
}

/**
 * Hatching with clear room around the lines drawn inside its outline. When little of it would be left, the answer
 * is `otherwise`: the whole hatching, or none.
 */
export function clearOf(
  hatching: Stroke,
  area: Stroke,
  lines: Stroke[],
  room: number,
  otherwise = [hatching],
): Stroke[] {
  const within = lines.filter(
    (l) => l.filter((p) => inside(p, area) && away(p, area) > 5).length > l.length * 0.6,
  );
  if (!within.length) return [hatching];
  const out: Stroke[] = [];
  let piece: Stroke = [];
  const cut = () => {
    if (lengthOf(piece) > 13) out.push(piece);
    piece = [];
  };
  for (let i = 1; i < hatching.length; i++) {
    const [a, b] = [hatching[i - 1]!, hatching[i]!];
    const steps = Math.max(1, Math.ceil(distance(a, b) / 2));
    for (let s = 0; s < steps; s++) {
      const p: Point = [a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps];
      if (within.some((l) => away(p, l) < room)) cut();
      else piece.push(p);
    }
  }
  cut();
  const left = out.reduce((sum, l) => sum + lengthOf(l), 0);
  return left < lengthOf(hatching) * 0.45 ? otherwise : out;
}
