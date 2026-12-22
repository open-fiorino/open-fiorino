import { TestBed } from '@angular/core/testing';
import { Picture } from './picture';

describe('ui-picture', () => {
  let strokes = 0;
  const context = new Proxy(
    {},
    {
      get: (_, name) =>
        name === 'createLinearGradient'
          ? () => ({ addColorStop: () => undefined })
          : name === 'stroke'
            ? () => strokes++
            : () => undefined,
      set: () => true,
    },
  );
  let frames: FrameRequestCallback[] = [];
  beforeEach(() => {
    strokes = 0;
    frames = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
    vi.stubGlobal('IntersectionObserver', undefined);
  });
  afterEach(() => vi.unstubAllGlobals());
  const motion = (less: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: less }));

  async function shown(inputs: Record<string, unknown>) {
    const f = TestBed.createComponent(Picture);
    f.componentRef.setInput('of', { kind: 'badge', name: 'firstPurchase' });
    for (const [k, v] of Object.entries(inputs)) f.componentRef.setInput(k, v);
    f.detectChanges();
    await import('./drawing/pictures');
    await new Promise((r) => setTimeout(r, 20));
    return f.nativeElement as HTMLElement;
  }

  it('draws at once, and for a person who asks for less motion also a new badge', async () => {
    motion(false);
    await shown({});
    const all = strokes;
    expect(all).toBeGreaterThan(100);
    strokes = 0;
    motion(true);
    await shown({ drawn: true });
    expect(strokes).toBe(all);
  });

  it('draws a new badge line by line', async () => {
    motion(false);
    await shown({});
    const all = strokes;
    strokes = 0;
    frames = [];
    await shown({ drawn: true });
    expect(strokes).toBeLessThan(all / 10);
    strokes = 0;
    for (const frame of frames.splice(0)) frame(performance.now() + 5000);
    expect(strokes).toBe(all);
  });

  it('has a name for a screen reader, or none at all', async () => {
    motion(false);
    const named = await shown({ label: 'Pierwszy krok' });
    expect([named.getAttribute('role'), named.getAttribute('aria-label')]).toEqual(['img', 'Pierwszy krok']);
    const plain = await shown({});
    expect(plain.getAttribute('aria-hidden')).toBe('true');
  });
});
