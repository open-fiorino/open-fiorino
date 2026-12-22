import { shortMonths } from './format';
import type { CardPen, PanelBox } from './share-card';
import { levels } from './share-line';

/** The months of one year as bars on a card: twelve values from January; null where the year has no such month. */
export interface CardBars {
  values: (number | null)[];
  /** Label of a level on the axis at the right; without it the bars have no axis. */
  axis?: (x: number) => string;
}

/** Where each bar goes in the panel; a gain stands on the zero line and a loss hangs below it. */
export function barLayout(values: (number | null)[], box: PanelBox, axis = false) {
  const known = values.filter((v): v is number => v !== null && Number.isFinite(v));
  const marks = axis ? levels(Math.min(0, ...known), Math.max(0, ...known)) : [];
  const up = axis ? marks.at(-1)! : Math.max(0, ...known);
  const down = axis ? -marks[0]! : Math.max(0, ...known.map((v) => -v));
  const left = box.left + 40;
  const slot = (box.width - 80 - (axis ? 110 : 0)) / 12;
  const top = box.top + 70;
  const bottom = box.top + (axis ? 520 : 510);
  const scale = (bottom - top) / (up + down || 1);
  const zero = up + down ? top + up * scale : bottom;
  const gap = axis ? 8 : 10;
  return {
    left,
    slot,
    zero,
    marks,
    y: (v: number) => zero - v * scale,
    label: axis ? bottom + 54 : box.top + 566,
    bar: (i: number) => {
      const v = values[i] ?? 0;
      const h = Math.abs(v) * scale;
      return { x: left + i * slot + gap, y: v > 0 ? zero - h : zero, w: slot - 2 * gap, h };
    },
  };
}

/** How much of bar `i` stands at `progress` of a film: the bars rise one after another, January first. */
export const barRise = (i: number, progress: number) =>
  Math.max(0, Math.min(1, (progress - i * 0.04) / 0.56));

/** Draws the bars of a year inside the panel of the card, with the short name under each month it has. */
export function drawBars(pen: CardPen, chart: CardBars): void {
  const { ink, box } = pen;
  const at = barLayout(chart.values, box, !!chart.axis);
  const names = shortMonths();
  if (chart.axis) {
    pen.font(28);
    for (const q of at.marks) {
      if (q !== 0) pen.bar(at.left, at.y(q) - 1, at.slot * 12 + 30, 2, ink.track, 0);
      pen.text(chart.axis(q), box.left + box.width - 32, at.y(q) + 10, ink.text2, 'right');
    }
  }
  pen.font(27);
  chart.values.forEach((v, i) => {
    if (v === null) return;
    const b = at.bar(i);
    const h = b.h * barRise(i, pen.progress);
    pen.x.globalAlpha = pen.fade;
    if (h > 0) pen.bar(b.x, v > 0 ? b.y + b.h - h : b.y, b.w, h, v > 0 ? ink.line : ink.pale, 7);
    pen.x.globalAlpha = 1;
    pen.text(names[i]!, at.left + (i + 0.5) * at.slot, at.label, ink.text2, 'center');
  });
  pen.bar(at.left, at.zero - 1, chart.axis ? at.slot * 12 + 30 : box.width - 80, 2, ink.zero, 0);
}
