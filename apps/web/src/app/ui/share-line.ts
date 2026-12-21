import { shortMonth } from './format';
import type { CardPen } from './share-card';

/** One line of a card chart; `main` gets the thick line, the fill and the dot at its end. */
export interface CardLine {
  values: number[];
  main?: boolean;
  /** Legend text; the legend shows when some line has one. */
  label?: string;
}

/** A line chart on a card, in the panel of `drawCard`. */
export interface CardChart {
  dates: string[];
  lines: CardLine[];
  /** Label of a level on the axis at the right. */
  axis: (x: number) => string;
  /** Up to this index the main line is pale: the time before a purchase. */
  before?: number;
  /** A marked point of the main line, with its label above. */
  mark?: { index: number; label: string };
}

/** About four levels from `lo` to `hi` at a round step: 1, 2 or 5 times a power of ten. */
export function levels(lo: number, hi: number): number[] {
  const span = hi - lo || Math.abs(hi) || 1;
  const raw = span / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * power).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let q = Math.floor(lo / step) * step; q <= hi + step * 1e-9; q += step)
    out.push(Number(q.toPrecision(12)));
  if (out[0]! > lo) out.unshift(out[0]! - step);
  if (out.at(-1)! < hi || out.length < 2) out.push(Number((out.at(-1)! + step).toPrecision(12)));
  return out;
}

/** Where every value of the chart goes in the panel; pure, so it can be checked without a canvas. */
export function layout(chart: CardChart, box: { left: number; top: number; width: number; height: number }) {
  const all = chart.lines.flatMap((l) => l.values).filter((v) => Number.isFinite(v));
  const marks = levels(Math.min(0, ...all), Math.max(0, ...all));
  const lo = marks[0]!;
  const hi = marks.at(-1)!;
  const legend = chart.lines.some((l) => l.label);
  const n = chart.dates.length;
  const left = box.left + 40;
  const right = box.left + box.width - 186;
  const top = box.top + (legend ? 104 : 54) + (chart.mark ? 30 : 0);
  const bottom = box.top + box.height - 84;
  return {
    marks,
    left,
    right,
    top,
    bottom,
    x: (i: number) => (n > 1 ? left + ((right - left) * i) / (n - 1) : (left + right) / 2),
    y: (v: number) => bottom - ((bottom - top) * (v - lo)) / (hi - lo || 1),
  };
}

/** Months under the chart: the first and the last day and two between, without repeating one. */
export function ticks(dates: string[]): number[] {
  if (!dates.length) return [];
  const picked = [0, 1, 2, 3].map((k) => Math.round(((dates.length - 1) * k) / 3));
  return picked.filter((i, k) => k === 0 || dates[i]!.slice(0, 7) !== dates[picked[k - 1]!]!.slice(0, 7));
}

/** The value at a fractional index, on the straight line between its two points. */
export function valueAt(values: number[], index: number): number {
  const i = Math.floor(index);
  const a = values[i]!;
  return i + 1 < values.length ? a + (values[i + 1]! - a) * (index - i) : a;
}

/** Draws `chart` inside the panel of the card, as far as `pen.progress`. */
export function drawLines(pen: CardPen, chart: CardChart): void {
  const { x: c, ink, box } = pen;
  const at = layout(chart, box);
  pen.font(28);
  for (const q of at.marks) {
    c.beginPath();
    c.moveTo(at.left, at.y(q));
    c.lineTo(at.right + 14, at.y(q));
    c.lineWidth = 2;
    c.strokeStyle = q === 0 ? ink.zero : ink.track;
    c.setLineDash(q === 0 && chart.mark ? [8, 8] : []);
    c.stroke();
    c.setLineDash([]);
    pen.text(chart.axis(q), box.left + box.width - 32, at.y(q) + 10, ink.text2, 'right');
  }
  const shown = ticks(chart.dates);
  shown.forEach((i, k) => {
    const d = chart.dates[i]!;
    const align =
      shown.length === 1 ? 'center' : k === 0 ? 'left' : k === shown.length - 1 ? 'right' : 'center';
    pen.text(`${shortMonth(d)} ${d.slice(0, 4)}`, at.x(i), at.bottom + 54, ink.text2, align);
  });

  const path = (values: number[], from: number, to: number) => {
    c.beginPath();
    const whole = Math.floor(to);
    for (let i = from; i <= whole; i++) c.lineTo(at.x(i), at.y(values[i]!));
    if (to > whole) c.lineTo(at.x(to), at.y(valueAt(values, to)));
  };
  const stroke = (color: string, width: number) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.stroke();
  };
  const last = chart.dates.length - 1;
  const from = Math.max(0, Math.min(chart.before ?? 0, last));
  const end = from + (last - from) * pen.progress;
  for (const line of chart.lines.filter((l) => !l.main)) {
    path(line.values, 0, end);
    stroke(ink.other, 5);
  }
  const lead = chart.lines.find((l) => l.main);
  if (lead && last >= 0) {
    if (from > 0) {
      path(lead.values, 0, from);
      stroke(ink.pale, 5);
    }
    c.globalAlpha = pen.fade;
    path(lead.values, from, end);
    stroke(ink.line, 7);
    const base = chart.mark ? at.y(0) : at.bottom;
    c.lineTo(at.x(end), base);
    c.lineTo(at.x(from), base);
    c.closePath();
    const g = c.createLinearGradient(0, at.top, 0, at.bottom);
    g.addColorStop(0, ink.fill);
    g.addColorStop(1, 'rgb(255 255 255 / 0)');
    c.fillStyle = g;
    c.fill();
    ring(pen, at.x(end), at.y(valueAt(lead.values, end)), ink.line, ink.ring);
    c.globalAlpha = 1;
  }
  if (chart.mark && lead) {
    const { index, label } = chart.mark;
    const mx = at.x(index);
    const my = at.y(lead.values[index] ?? 0);
    ring(pen, mx, my, ink.mark, ink.markRing);
    pen.font(32, 500);
    const half = pen.width(label) / 2;
    pen.text(label, Math.min(Math.max(mx, at.left + half), at.right - half), my - 38, ink.text, 'center');
  }
  if (chart.lines.some((l) => l.label)) {
    pen.font(30);
    let left = box.left + 40;
    for (const line of chart.lines.filter((l) => l.label)) {
      pen.dot(left + 9, box.top + 48, 9, line.main ? ink.line : ink.other);
      const text = pen.fit(line.label!, box.width / 2 - 60);
      pen.text(text, left + 30, box.top + 58, ink.text);
      left += 30 + pen.width(text) + 40;
    }
  }
}

function ring(pen: CardPen, cx: number, cy: number, fill: string, edge: string) {
  pen.dot(cx, cy, 19, edge);
  pen.dot(cx, cy, 13, fill);
}
