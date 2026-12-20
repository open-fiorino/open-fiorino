import { shortMonths } from '../format';

export interface Sample {
  x: number;
  a: number;
  b: number;
}

/** Areas between line `a` and line `b`, split into where `a` is above and where it is below. */
export function between(points: Sample[]): {
  above: string;
  below: string;
  aboveLine: string;
  belowLine: string;
} {
  const out = { above: '', below: '', aboveLine: '', belowLine: '' };
  let run: Sample[] = [];
  let sign = 0;
  const f = (n: number) => n.toFixed(1);
  const flush = () => {
    if (run.length > 1 && sign) {
      const top = run.map((p) => `${f(p.x)} ${f(p.a)}`);
      const bottom = run.map((p) => `${f(p.x)} ${f(p.b)}`).reverse();
      const key = sign > 0 ? 'above' : 'below';
      out[key] += `M${top.join('L')}L${bottom.join('L')}Z`;
      out[`${key}Line`] += `M${top.join('L')}`;
    }
  };
  points.forEach((p, i) => {
    // Screen coordinates grow downwards.
    const s = Math.sign(p.b - p.a);
    const prev = points[i - 1];
    if (prev && s && sign && s !== sign) {
      const d0 = prev.b - prev.a;
      const t = d0 / (d0 - (p.b - p.a));
      const x = prev.x + (p.x - prev.x) * t;
      const y = prev.a + (p.a - prev.a) * t;
      const cross = { x, a: y, b: y };
      run.push(cross);
      flush();
      run = [cross];
      sign = s;
    }
    if (!sign) sign = s;
    run.push(p);
  });
  flush();
  return out;
}

export function ticks(min: number, max: number, count = 5): number[] {
  const span = max - min || Math.abs(max) || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-6; v += step)
    out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  return out;
}

export interface TimeTick {
  t: number;
  label: string;
}

/** Round dates: years, months or days, whichever gives at most `count` labels. */
export function timeTicks(from: number, to: number, count: number): TimeTick[] {
  const a = new Date(from);
  const b = new Date(to);
  const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  const out: TimeTick[] = [];
  if (months < 3) {
    const days = (to - from) / 86_400_000;
    const step = Math.max(1, Math.ceil(days / count));
    for (let t = from; t <= to; t += step * 86_400_000) {
      const d = new Date(t);
      out.push({ t, label: `${d.getUTCDate()} ${shortMonths()[d.getUTCMonth()]}` });
    }
    return out;
  }
  const step = [1, 2, 3, 6, 12, 24, 36, 60, 120].find((s) => months / s <= count) ?? 240;
  const first = step >= 12 ? 0 : a.getUTCMonth();
  for (let y = a.getUTCFullYear(), m = first; ; m += step) {
    const d = new Date(Date.UTC(y, step >= 12 ? m : m - (m % Math.min(step, 12)), 1));
    if (d.getTime() > to) break;
    if (d.getTime() >= from) {
      const label =
        d.getUTCMonth() === 0 || step >= 12 ? String(d.getUTCFullYear()) : shortMonths()[d.getUTCMonth()];
      out.push({ t: d.getTime(), label });
    }
  }
  return out;
}

/** Index of the item nearest to `t` in an ascending list. */
export function nearest(list: number[], t: number): number {
  let lo = 0;
  let hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && t - list[lo - 1] < list[lo] - t ? lo - 1 : lo;
}

/** Value range for bars: always holds zero and ends on round ticks. */
export function barDomain(values: number[], count = 4): { min: number; max: number; ticks: number[] } {
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  if (lo === hi) return { min: 0, max: 1, ticks: [0] };
  const rough = ticks(lo, hi, count);
  const step = rough.length > 1 ? rough[1] - rough[0] : Math.abs(hi - lo);
  const min = Math.floor(lo / step + 1e-9) * step;
  const max = Math.ceil(hi / step - 1e-9) * step;
  const out: number[] = [];
  for (let i = 0; i <= Math.round((max - min) / step); i++) {
    const v = min + i * step;
    out.push(Math.abs(v) < step * 1e-6 ? 0 : Number(v.toPrecision(12)));
  }
  return { min, max, ticks: out };
}

/** Arcs of a ring in percent of its length, with a small gap after each; parts without a share are left out. */
export function donutArcs(shares: number[], gap = 1.2): { index: number; start: number; length: number }[] {
  const total = shares.reduce((s, x) => s + Math.max(0, x), 0);
  if (!total) return [];
  const parts = shares
    .map((x, index) => ({ index, part: (Math.max(0, x) / total) * 100 }))
    .filter((p) => p.part > 0);
  let at = 0;
  return parts.map(({ index, part }) => {
    const start = at;
    at += part;
    return { index, start, length: parts.length > 1 ? Math.max(0.6, part - gap) : 100 };
  });
}

export interface Tile {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Squarified treemap: rectangles whose areas follow the values, as close to squares as they get. */
export function treemap(values: number[], width: number, height: number): Tile[] {
  const total = values.reduce((s, v) => s + Math.max(0, v), 0);
  if (!total || width <= 0 || height <= 0) return [];
  const scale = (width * height) / total;
  const rest = values
    .map((v, index) => ({ index, area: Math.max(0, v) * scale }))
    .filter((r) => r.area > 0)
    .sort((a, b) => b.area - a.area);
  const out: Tile[] = [];
  const box = { x: 0, y: 0, width, height };
  /** Longest side to shortest of the worst tile when `row` lies along the shorter side of the box. */
  const worst = (row: { area: number }[], side: number) => {
    const sum = row.reduce((s, r) => s + r.area, 0);
    return Math.max(
      ...row.map((r) => Math.max((side ** 2 * r.area) / sum ** 2, sum ** 2 / (side ** 2 * r.area))),
    );
  };
  while (rest.length) {
    const side = Math.min(box.width, box.height);
    const row = [rest.shift()!];
    while (rest.length && worst([...row, rest[0]!], side) <= worst(row, side)) row.push(rest.shift()!);
    const depth = row.reduce((s, r) => s + r.area, 0) / side;
    let at = 0;
    for (const r of row) {
      const length = r.area / depth;
      out.push(
        box.width >= box.height
          ? { index: r.index, x: box.x, y: box.y + at, width: depth, height: length }
          : { index: r.index, x: box.x + at, y: box.y, width: length, height: depth },
      );
      at += length;
    }
    if (box.width >= box.height) {
      box.x += depth;
      box.width -= depth;
    } else {
      box.y += depth;
      box.height -= depth;
    }
  }
  return out;
}

export interface Ribbon {
  index: number;
  /** Heights of the outer and the inner end, from the top. */
  outer: [number, number];
  inner: [number, number];
}

/**
 * One side of a flow diagram. Inside, the values meet without gaps and fill `height` when they make up `total`,
 * so both sides share one scale. Outside, each takes at least `slot`, so its label fits, with `gap` between.
 */
export function ribbons(
  values: number[],
  total: number,
  height: number,
  { slot = 0, gap = 0 } = {},
): { size: number; items: Ribbon[] } {
  let outer = 0;
  let inner = 0;
  const items: Ribbon[] = [];
  values.forEach((v, index) => {
    if (v <= 0 || total <= 0) return;
    const h = (v / total) * height;
    const room = Math.max(h, slot);
    const top = outer + (items.length ? gap : 0) + (room - h) / 2;
    items.push({ index, outer: [top, top + h], inner: [inner, inner + h] });
    outer = top - (room - h) / 2 + room;
    inner += h;
  });
  return { size: outer, items };
}

/**
 * Which labels under `count` columns of `column` pixels fit when the widest takes `label`: every one, or every
 * second, third, fifth, tenth… and always the first and the last. One too close to the last gives way to it.
 */
export function labelsThatFit(count: number, column: number, label: number, gap = 12): Set<number> {
  const need = label + gap;
  const step = [1, 2, 3, 5, 10, 20, 25, 50].find((n) => n * column >= need) ?? count;
  const last = count - 1;
  const out = new Set<number>();
  for (let i = 0; i < count; i += step) if (i === 0 || (last - i) * column >= need || i === last) out.add(i);
  if (count) out.add(last);
  return out;
}

/** Nothing to draw: every value is zero or not there. */
export const allZero = (values: (number | null | undefined)[]): boolean => values.every((v) => !v);
