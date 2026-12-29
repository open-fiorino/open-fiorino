import { logoPieces } from './drawing/logo';
import { WORDMARK_SHEET, wordmark } from './drawing/wordmark';

/** The address of the app's site on every card; empty would end the card with the logo with the name instead. */
export const SITE_ADDRESS = 'open-fiorino.github.io';

export type CardLook = 'neon' | 'light';
export type CardShape = 'post' | 'story';

export const CARD_WIDTH = 1080;
/** The frame is drawn at this height and centred on a taller story. */
const FRAME = 1350;
export const cardHeight = (shape: CardShape) => (shape === 'story' ? 1920 : FRAME);

/** Colours of one background. `series` colour the parts of a chart in order. */
export interface CardInk {
  text: string;
  text2: string;
  label: string;
  panel: string;
  edge: string;
  track: string;
  pale: string;
  series: readonly string[];
  /** The main line of a chart, the ring around its dot, its fill at the top, and the zero level. */
  line: string;
  ring: string;
  fill: string;
  zero: string;
  /** A second line, the marked point and the ring around it. */
  other: string;
  mark: string;
  markRing: string;
}
const INKS: Record<CardLook, CardInk> = {
  neon: {
    text: '#fff',
    text2: '#d9d5f5',
    label: '#ece6fb',
    panel: 'rgb(16 14 54 / 0.5)',
    edge: 'rgb(255 255 255 / 0.22)',
    track: 'rgb(255 255 255 / 0.16)',
    pale: 'rgb(255 255 255 / 0.5)',
    series: ['#00d5ff', '#ff8fd0', '#ffc83d', '#b3abff'],
    line: '#fff',
    ring: '#4a2be0',
    fill: 'rgb(255 255 255 / 0.26)',
    zero: 'rgb(255 255 255 / 0.45)',
    other: '#00d5ff',
    mark: '#00d5ff',
    markRing: '#1c1650',
  },
  light: {
    text: '#061b31',
    text2: '#50617a',
    label: '#50617a',
    panel: '#fff',
    edge: '#dfe7f1',
    track: '#dfe7f1',
    pale: '#a9bbd2',
    series: ['#533afd', '#0d6b63', '#a07f2c', '#c21bb0'],
    line: '#533afd',
    ring: '#fff',
    fill: 'rgb(83 58 253 / 0.2)',
    zero: '#9aa9bc',
    other: '#c86a00',
    mark: '#061b31',
    markRing: '#fff',
  },
};
const NEON_STOPS = [
  '#100e36',
  '#16124c',
  '#1d1462',
  '#25187d',
  '#321fa5',
  '#432ae0',
  '#6238ff',
  '#943bf4',
  '#c332d8',
  '#e332bc',
  '#ff2e9a',
];
const FONT = '"Geist Variable", system-ui, sans-serif';

/** What every card says around its chart. */
export interface CardFrame {
  title: string;
  lead: string;
  number: string;
  /** Under the number; without it the number moves down, so no gap is left. */
  note?: string;
  /** At most two, label and value. */
  facts: [string, string][];
}

/** Box of the panel that holds the chart, in pixels of the card. */
export interface PanelBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Frames a second and length of a film, in seconds. */
export const FILM_FPS = 30;
export const FILM_SECONDS = 5.4;

const ease = (u: number) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);
const clamp = (u: number) => Math.max(0, Math.min(1, u));

/**
 * How far the chart is drawn and how much of its line shows at second `t` of a film; null is the still
 * picture. The film starts and ends on the finished card, as apps take its first frame for the thumbnail.
 */
export function phase(t: number | null): { progress: number; fade: number } {
  if (t === null || t < 0.35 || t >= 3.6) return { progress: 1, fade: 1 };
  if (t < 0.65) return { progress: 1, fade: 1 - (t - 0.35) / 0.3 };
  if (t < 0.75) return { progress: 0, fade: 0 };
  return { progress: ease((t - 0.75) / 2.85), fade: clamp((t - 0.75) / 0.3) };
}

/** Helpers for drawing the chart of a card inside its panel. */
export class CardPen {
  constructor(
    readonly x: CanvasRenderingContext2D,
    readonly ink: CardInk,
    readonly box: PanelBox,
    /** How much of the chart is drawn, 0 to 1, and how much its main line shows; both 1 on a picture. */
    readonly progress = 1,
    readonly fade = 1,
  ) {}

  font(size: number, weight = 400) {
    this.x.font = `${weight} ${size}px ${FONT}`;
  }

  width(s: string) {
    return this.x.measureText(s).width;
  }

  /** Cut with an ellipsis to fit `max` pixels. */
  fit(s: string, max: number) {
    if (this.width(s) <= max) return s;
    let n = s.length;
    while (n > 1 && this.width(`${s.slice(0, n).trimEnd()}…`) > max) n--;
    return `${s.slice(0, n).trimEnd()}…`;
  }

  text(s: string, left: number, y: number, color: string, align: CanvasTextAlign = 'left') {
    this.x.fillStyle = color;
    this.x.textAlign = align;
    this.x.fillText(s, left, y);
  }

  bar(left: number, top: number, w: number, h: number, color: string, round = 8) {
    if (w <= 0 || h <= 0) return;
    this.x.beginPath();
    this.x.roundRect(left, top, w, h, Math.min(round, w / 2, h / 2));
    this.x.fillStyle = color;
    this.x.fill();
  }

  dot(cx: number, cy: number, r: number, color: string) {
    this.x.beginPath();
    this.x.arc(cx, cy, r, 0, Math.PI * 2);
    this.x.fillStyle = color;
    this.x.fill();
  }
}

/** Where the circle and the address after it go: the address at the right edge, the circle before it. */
export function footOf(textWidth: number) {
  const right = CARD_WIDTH - 72;
  return { logo: right - textWidth - 48 - 12, text: right - textWidth };
}

/** What `drawCard` draws: a still picture, or the frame of a film at second `t`. */
export interface CardDrawing {
  look: CardLook;
  shape: CardShape;
  frame: CardFrame;
  body: (pen: CardPen) => void;
  /** The big number while the chart is drawn up to `progress`. */
  count?: (progress: number) => string;
  t?: number | null;
}

/**
 * Draws a whole card on a canvas of any width with the proportions of `shape`: the background, the title
 * and lead in one line, the big number, the note, the panel with `body`, two facts, and the circle with the address of the site.
 */
export function drawCard(
  canvas: HTMLCanvasElement,
  { look, shape, frame, body, count, t = null }: CardDrawing,
): void {
  const x = canvas.getContext('2d');
  if (!x) return;
  const { progress, fade } = phase(t);
  const height = cardHeight(shape);
  const ink = INKS[look];
  x.save();
  x.setTransform(canvas.width / CARD_WIDTH, 0, 0, canvas.width / CARD_WIDTH, 0, 0);
  background(x, look, height);
  x.translate(0, (height - FRAME) / 2);
  const box = { left: 48, top: 410, width: CARD_WIDTH - 96, height: 610 };
  const pen = new CardPen(x, ink, box, progress, fade);

  pen.font(46, 500);
  const title = pen.fit(frame.title, (CARD_WIDTH - 144) * 0.6);
  const leadRoom = CARD_WIDTH - 144 - pen.width(title) - 32;
  pen.text(title, 72, 112, ink.text);
  pen.font(36);
  pen.text(pen.fit(frame.lead, leadRoom), CARD_WIDTH - 72, 112, ink.text2, 'right');
  pen.font(168, 500);
  x.letterSpacing = '-5px';
  pen.text(count && progress < 1 ? count(progress) : frame.number, 62, frame.note ? 290 : 320, ink.text);
  x.letterSpacing = '0px';
  if (frame.note) {
    pen.font(36);
    pen.text(pen.fit(frame.note, CARD_WIDTH - 144), 72, 360, ink.text2);
  }

  x.beginPath();
  x.roundRect(box.left, box.top, box.width, box.height, 36);
  x.fillStyle = ink.panel;
  x.fill();
  x.lineWidth = 2;
  x.strokeStyle = ink.edge;
  x.stroke();
  x.save();
  body(pen);
  x.restore();

  frame.facts.slice(0, 2).forEach(([label, value], i) => {
    const left = 72 + i * 480;
    pen.font(32);
    pen.text(pen.fit(label, 440), left, 1090, ink.label);
    let size = 42;
    pen.font(size, 500);
    while (size > 28 && pen.width(value) > 440) pen.font(--size, 500);
    pen.text(pen.fit(value, 440), left, 1146, ink.text);
  });

  drawFoot(pen, look);
  x.restore();
}

/** Height of the logo with the name at the bottom right, its baseline on the one of the address. */
const WORDMARK_HEIGHT = 44;
const FOOT_LINE = 1274;

/** The bottom right of a card: the logo with the name, or with an address the circle and the address. */
export function drawFoot(pen: CardPen, look: CardLook, address = SITE_ADDRESS) {
  const x = pen.x;
  x.save();
  x.lineCap = 'round';
  x.lineJoin = 'round';
  if (address) {
    pen.font(28);
    const foot = footOf(pen.width(address));
    pen.text(address, foot.text, FOOT_LINE, look === 'neon' ? '#fff' : pen.ink.text2);
    x.translate(foot.logo, 1236);
    x.scale(0.24, 0.24);
    for (const p of logoPieces(false)) {
      x.strokeStyle = look === 'neon' ? '#fff' : p.color;
      x.lineWidth = p.width;
      x.stroke(new Path2D(p.d));
    }
  } else {
    const k = WORDMARK_HEIGHT / WORDMARK_SHEET.height;
    x.translate(CARD_WIDTH - 72 - (WORDMARK_SHEET.x + WORDMARK_SHEET.width) * k, FOOT_LINE - 100 * k);
    x.scale(k, k);
    for (const p of wordmark(true, look === 'neon' ? 'mono' : 'dark').pieces) {
      x.strokeStyle = p.color;
      x.lineWidth = p.width;
      x.stroke(new Path2D(p.d));
    }
  }
  x.restore();
}

function background(x: CanvasRenderingContext2D, look: CardLook, height: number) {
  if (look === 'light') {
    x.fillStyle = '#f8fafd';
    x.fillRect(0, 0, CARD_WIDTH, height);
    return;
  }
  const g = x.createLinearGradient(80, -60, 1000, height + 60);
  NEON_STOPS.forEach((c, i) => g.addColorStop(i / (NEON_STOPS.length - 1), c));
  x.fillStyle = g;
  x.fillRect(0, 0, CARD_WIDTH, height);
  const r = x.createRadialGradient(0, height + 70, 0, 0, height + 70, 820);
  for (const [at, a] of [
    [0, 0.6],
    [0.25, 0.5],
    [0.5, 0.28],
    [0.75, 0.08],
    [1, 0],
  ])
    r.addColorStop(at, `rgb(0 200 245 / ${a})`);
  x.fillStyle = r;
  x.fillRect(0, 0, CARD_WIDTH, height);
}

/** Letters with marks, so the font file that holds them loads too. */
const GLYPHS = 'a\u0105\u0107\u0119\u0142\u0144\u00f3\u015b\u017c\u017a\u2212+%';

/** Waits for the font of the app, so the first picture is not drawn in a fallback one. */
export async function cardFonts(): Promise<void> {
  const fonts = typeof document === 'undefined' ? undefined : document.fonts;
  if (!fonts) return;
  await Promise.all([400, 500].map((w) => fonts.load(`${w} 40px ${FONT}`, GLYPHS))).catch(() => undefined);
}

/** A canvas of the full size of a card. */
export function fullCanvas(shape: CardShape): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH;
  canvas.height = cardHeight(shape);
  return canvas;
}

/** The card as a PNG file of its full size. */
export async function cardFile(
  name: string,
  draw: (canvas: HTMLCanvasElement) => void,
  shape: CardShape,
): Promise<File | null> {
  const canvas = fullCanvas(shape);
  draw(canvas);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  return blob && new File([blob], `${name}.png`, { type: 'image/png' });
}
