import { shortMonths } from './format';
import type { CardPen, PanelBox } from './share-card';

/** The months of one year as bars on a card: twelve values from January; null where the year has no such month. */
export interface CardBars {
  values: (number | null)[];
}

/** Where each bar goes in the panel; a gain stands on the zero line and a loss hangs below it. */
export function barLayout(values: (number | null)[], box: PanelBox) {
  const known = values.filter((v): v is number => v !== null && Number.isFinite(v));
  const up = Math.max(0, ...known);
  const down = Math.max(0, ...known.map((v) => -v));
  const left = box.left + 40;
  const slot = (box.width - 80) / 12;
  const top = box.top + 70;
  const bottom = box.top + 510;
  const scale = (bottom - top) / (up + down || 1);
  const zero = up + down ? top + up * scale : bottom;
  return {
    left,
    slot,
    zero,
    label: box.top + 566,
    bar: (i: number) => {
      const v = values[i] ?? 0;
      const h = Math.abs(v) * scale;
      return { x: left + i * slot + 10, y: v > 0 ? zero - h : zero, w: slot - 20, h };
    },
  };
}

/** Draws the bars of a year inside the panel of the card, with the short name under each month it has. */
export function drawBars(pen: CardPen, chart: CardBars): void {
  const { ink, box } = pen;
  const at = barLayout(chart.values, box);
  const names = shortMonths();
  pen.font(27);
  chart.values.forEach((v, i) => {
    if (v === null) return;
    const b = at.bar(i);
    pen.bar(b.x, b.y, b.w, b.h, v > 0 ? ink.line : ink.pale, 7);
    pen.text(names[i]!, at.left + (i + 0.5) * at.slot, at.label, ink.text2, 'center');
  });
  pen.bar(at.left, at.zero - 1, box.width - 80, 2, ink.zero, 0);
}
