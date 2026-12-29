import { wordmark } from './drawing/wordmark';
import {
  CARD_WIDTH,
  cardHeight,
  CardPen,
  drawCard,
  drawFoot,
  FILM_SECONDS,
  footOf,
  phase,
  SITE_ADDRESS,
} from './share-card';

describe('share card', () => {
  let texts: string[];
  let strokes: number;
  let shift: number[];
  let inks: string[];
  let context: CanvasRenderingContext2D;
  beforeEach(() => {
    texts = [];
    strokes = 0;
    shift = [];
    inks = [];
    context = new Proxy(
      { measureText: (s: string) => ({ width: s.length * 20 }) },
      {
        get: (target, name) => {
          if (name === 'measureText') return target.measureText;
          if (name === 'fillText') return (s: string) => texts.push(s);
          if (name === 'stroke') return () => strokes++;
          if (name === 'translate') return (_: number, y: number) => shift.push(y);
          if (name === 'createLinearGradient' || name === 'createRadialGradient')
            return () => ({ addColorStop: () => undefined });
          return () => undefined;
        },
        set: (_, name, value) => {
          if (name === 'strokeStyle') inks.push(value as string);
          return true;
        },
      },
    ) as never;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    vi.stubGlobal(
      'Path2D',
      class {
        constructor(readonly d: string) {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const draw = (shape: 'post' | 'story', note?: string) => {
    const canvas = document.createElement('canvas');
    let body = 0;
    drawCard(canvas, {
      look: shape === 'post' ? 'neon' : 'light',
      shape,
      frame: { title: 'Skład', lead: 'Udział akcji', number: '71%', note, facts: [['Inwestuję', '2 lata']] },
      body: () => body++,
    });
    return body;
  };

  it('ends every card with the circle and the address of the site, without the scheme', () => {
    expect(SITE_ADDRESS).toBe('open-fiorino.github.io');
    draw('post', 'w planie 70%');
    expect(texts).toEqual([
      'Skład',
      'Udział akcji',
      '71%',
      'w planie 70%',
      'Inwestuję',
      '2 lata',
      SITE_ADDRESS,
    ]);
    expect(inks.slice(-56)).toEqual(Array(56).fill('#fff'));
  });

  it('ends a light card with the address and the circle in its colours', () => {
    draw('story');
    expect(texts.at(-1)).toBe(SITE_ADDRESS);
    expect(new Set(inks.slice(-56)).size).toBeGreaterThan(1);
  });

  it('without an address ends with the logo with the name', () => {
    const pen = new CardPen(context, { text2: '#50617a' } as never, { left: 0, top: 0, width: 0, height: 0 });
    drawFoot(pen, 'light', 'example.com');
    expect(texts).toEqual(['example.com']);
    expect(strokes).toBe(56);
    drawFoot(pen, 'light', '');
    expect(texts).toEqual(['example.com']);
    const logo = wordmark(true, 'dark').pieces;
    expect(strokes).toBe(56 + logo.length);
    expect(inks.slice(-logo.length)).toEqual(logo.map((p) => p.color));
  });

  it('puts the circle before the address at the right edge', () => {
    const foot = footOf(200);
    expect(foot.text).toBe(CARD_WIDTH - 72 - 200);
    expect(foot.logo).toBe(foot.text - 12 - 48);
  });

  it('draws the body once and leaves an empty note out', () => {
    expect(draw('story')).toBe(1);
    expect(texts).not.toContain('');
    expect(shift).toContain((1920 - 1350) / 2);
    expect(cardHeight('post')).toBe(1350);
  });

  it('cuts a long text with an ellipsis', () => {
    const canvas = document.createElement('canvas');
    drawCard(canvas, {
      look: 'light',
      shape: 'post',
      frame: { title: 'Skład', lead: 'x'.repeat(80), number: '1%', facts: [] },
      body: () => undefined,
    });
    expect(texts[1]!.endsWith('…')).toBe(true);
  });

  it('starts and ends a film on the finished card, and draws the chart between', () => {
    expect(phase(null)).toEqual({ progress: 1, fade: 1 });
    expect(phase(0)).toEqual({ progress: 1, fade: 1 });
    expect(phase(FILM_SECONDS - 1 / 30)).toEqual({ progress: 1, fade: 1 });
    expect(phase(0.5)).toEqual({ progress: 1, fade: expect.closeTo(0.5, 5) });
    expect(phase(0.7)).toEqual({ progress: 0, fade: 0 });
    expect(phase(1)).toEqual({ progress: expect.closeTo(0.0027, 3), fade: expect.closeTo(0.833, 3) });
    expect(phase(2.175).progress).toBeCloseTo(0.5, 5);
    expect(phase(3).progress).toBeGreaterThan(0.9);
    expect(phase(3).fade).toBe(1);
  });

  it('counts the number up while the chart is drawn, and shows it whole on a picture', () => {
    const canvas = document.createElement('canvas');
    const at: number[] = [];
    const card = (t: number | null) =>
      drawCard(canvas, {
        look: 'neon',
        shape: 'post',
        frame: { title: 'Skład', lead: 'Udział', number: '71%', facts: [] },
        body: (pen) => at.push(pen.progress),
        count: (p) => `${Math.round(100 * p)}%`,
        t,
      });
    card(2.175);
    expect(texts[2]).toBe('50%');
    card(0);
    expect(texts.at(-2)).toBe('71%');
    expect(at).toEqual([expect.closeTo(0.5, 5), 1]);
  });
});
