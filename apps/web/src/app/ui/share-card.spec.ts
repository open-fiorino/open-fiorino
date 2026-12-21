import { CARD_WIDTH, cardHeight, drawCard, footOf, SITE_ADDRESS } from './share-card';

describe('share card', () => {
  let texts: string[];
  let strokes: number;
  let shift: number[];
  beforeEach(() => {
    texts = [];
    strokes = 0;
    shift = [];
    const context = new Proxy(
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
        set: () => true,
      },
    );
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

  it('has no site address yet, so the logo stands alone at the right edge', () => {
    expect(SITE_ADDRESS).toBe('');
    expect(footOf('', 0)).toEqual({ logo: CARD_WIDTH - 72 - 48, address: null });
    draw('post', 'w planie 70%');
    expect(texts).toEqual(['Skład', 'Udział akcji', '71%', 'w planie 70%', 'Inwestuję', '2 lata']);
    expect(strokes).toBeGreaterThan(20);
  });

  it('puts the logo before an address once there is one', () => {
    const foot = footOf('example.com', 200);
    expect(foot.address).toBe(CARD_WIDTH - 72 - 200);
    expect(foot.logo).toBeLessThan(foot.address!);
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
});
