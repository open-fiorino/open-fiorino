import type { CardPen, PanelBox } from './share-card';
import { valueAt } from './share-line';

/** The way to a goal on a card: what was saved so far and, at a steady pace, the dotted rest of the way. */
export interface CardGoal {
  /** At the start and at the end of every month since. */
  values: number[];
  /** The level of the goal, in the units of `values`. */
  goal: number;
  /** Under the first and the last point. */
  start: string;
  now: string;
  /** Months from the last point to the goal at this pace, and the label under that month; none without a pace. */
  ahead?: { months: number; label: string };
  /** Label of a level on the axis at the right. */
  axis: (x: number) => string;
}

/** Where every point goes in the panel; pure, so it can be checked without a canvas. */
export function goalLayout(chart: CardGoal, box: PanelBox) {
  const last = chart.values.length - 1;
  const end = last + (chart.ahead?.months ?? 0);
  const left = box.left + 40;
  const right = box.left + box.width - 152;
  const top = box.top + 70;
  const bottom = box.top + 520;
  const high = Math.max(chart.goal, ...chart.values) || 1;
  return {
    last,
    end,
    left,
    right,
    bottom,
    x: (i: number) => (end > 0 ? left + ((right - left) * i) / end : left),
    y: (v: number) => bottom - ((bottom - top) * v) / high,
  };
}

/**
 * Draws the way to a goal inside the panel of the card: levels of nothing, half and the goal, the line, the
 * dots. A film draws the line as far as `pen.progress`; the dotted rest comes with the finished card.
 */
export function drawGoal(pen: CardPen, chart: CardGoal): void {
  const { x: c, ink, box } = pen;
  const at = goalLayout(chart, box);
  pen.font(28);
  for (const q of [0, chart.goal / 2, chart.goal]) {
    pen.bar(at.left, at.y(q) - 1, at.right - at.left + 14, 2, q === chart.goal / 2 ? ink.track : ink.zero, 0);
    pen.text(chart.axis(q), box.left + box.width - 32, at.y(q) + 10, ink.text2, 'right');
  }
  const end = at.last * pen.progress;
  const whole = Math.floor(end);
  c.globalAlpha = pen.fade;
  c.beginPath();
  chart.values.slice(0, whole + 1).forEach((v, i) => c.lineTo(at.x(i), at.y(v)));
  if (end > whole) c.lineTo(at.x(end), at.y(valueAt(chart.values, end)));
  c.strokeStyle = ink.line;
  c.lineWidth = 7;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.stroke();
  c.lineTo(at.x(end), at.bottom);
  c.lineTo(at.x(0), at.bottom);
  c.closePath();
  const g = c.createLinearGradient(0, at.y(Math.max(...chart.values)), 0, at.bottom);
  g.addColorStop(0, ink.fill);
  g.addColorStop(1, 'rgb(255 255 255 / 0)');
  c.fillStyle = g;
  c.fill();
  const now = chart.values[at.last] ?? 0;
  if (chart.ahead && pen.progress >= 1) {
    c.beginPath();
    c.moveTo(at.x(at.last), at.y(now));
    c.lineTo(at.x(at.end), at.y(chart.goal));
    c.setLineDash([4, 16]);
    c.lineWidth = 6;
    c.stroke();
    c.setLineDash([]);
  }
  pen.dot(at.x(end), at.y(valueAt(chart.values, end)), 14, ink.line);
  c.globalAlpha = 1;

  const y = at.bottom + 56;
  pen.text(chart.start, at.x(0), y, ink.text2, 'left');
  const room = (a: number, b: number) => Math.abs(at.x(a) - at.x(b)) > 170;
  if (chart.ahead) {
    if (at.last > 0 && room(at.last, 0) && room(at.last, at.end))
      pen.text(chart.now, at.x(at.last), y, ink.text2, 'center');
    pen.text(chart.ahead.label, at.x(at.end), y, ink.text2, 'right');
  } else if (at.last > 0) pen.text(chart.now, at.x(at.last), y, ink.text2, 'right');
}
