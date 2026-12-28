import { TestBed } from '@angular/core/testing';
import { LOGO_TIME, logoPieces } from './drawing/logo';
import { WORDMARK_CIRCLE_TIME, WORDMARK_SHEET, WORDMARK_TIME, wordmark } from './drawing/wordmark';
import { Logo, LOGO_WIDTH } from './logo';

const show = (height = 40) => {
  const f = TestBed.createComponent(Logo);
  f.componentRef.setInput('height', height);
  f.detectChanges();
  return f;
};
const element = (f: ReturnType<typeof show>) => f.nativeElement as HTMLElement;
const paths = (f: ReturnType<typeof show>, svg = 'word') => [
  ...element(f).querySelectorAll(`svg.${svg} path`),
];
const numbers = (d: string) => d.match(/-?[\d.]+/g)!.map(Number);

describe('the circle of the logo', () => {
  it('is drawn from the first piece to the last within its time, on its sheet', () => {
    for (const large of [false, true]) {
      const all = logoPieces(large);
      expect(all[0]!.delay).toBe(0);
      expect(all.every((p, i) => !i || p.delay >= all[i - 1]!.delay)).toBe(true);
      expect(all.at(-1)!.delay).toBeLessThan(LOGO_TIME);
      const at = all.flatMap((p) => numbers(p.d));
      expect(Math.min(...at)).toBeGreaterThan(8);
      expect(Math.max(...at)).toBeLessThan(192);
      expect(logoPieces(large)).toEqual(all);
    }
  });
});

describe('the logo with the name', () => {
  it('has the same shape on every draw, in every ink', () => {
    for (const thick of [true, false]) {
      const dark = wordmark(thick, 'dark');
      expect(wordmark(thick, 'dark')).toEqual(dark);
      const shape = (ink: 'dark' | 'white' | 'mono') =>
        wordmark(thick, ink).pieces.map((p) => [p.d, p.width]);
      expect(shape('white')).toEqual(shape('dark'));
      expect(shape('mono')).toEqual(shape('dark'));
      expect(dark.sheet).toEqual(WORDMARK_SHEET);
    }
  });

  it('draws the circle by 0.45 s, then the letters by 1.2 s, in the order of the pen', () => {
    expect([WORDMARK_CIRCLE_TIME, WORDMARK_TIME]).toEqual([450, 1200]);
    for (const thick of [true, false]) {
      const { pieces } = wordmark(thick, 'dark');
      const firstLetter = pieces.findIndex((p) => !p.circle);
      expect(firstLetter).toBeGreaterThan(20);
      expect(pieces.slice(firstLetter).every((p) => !p.circle)).toBe(true);
      expect(pieces[0]!.delay).toBe(0);
      expect(pieces.every((p, i) => !i || p.delay >= pieces[i - 1]!.delay)).toBe(true);
      expect(pieces[firstLetter - 1]!.delay).toBeLessThan(450);
      expect(pieces[firstLetter]!.delay).toBeGreaterThanOrEqual(450);
      expect(pieces.at(-1)!.delay).toBeLessThan(1200);
      expect(pieces.at(-1)!.delay).toBeGreaterThan(1150);
    }
  });

  it('has letters in their ink and the circle in its colours; all white has one colour', () => {
    const colours = (ink: 'dark' | 'white' | 'mono') => wordmark(true, ink).pieces.map((p) => p.color);
    expect(new Set(colours('mono'))).toEqual(new Set(['#ffffff']));
    for (const [ink, hex] of [
      ['dark', '#061b31'],
      ['white', '#ffffff'],
    ] as const) {
      const all = colours(ink);
      expect(all.at(-1)).toBe(hex);
      expect(all[0]).toBe('rgb(3 181 241)');
      expect(new Set(all).size).toBeGreaterThan(30);
    }
  });

  it('knows the middle of its capital letters, the O and the F, without the tail of the "p"', () => {
    for (const thick of [true, false]) {
      const { pieces, capitals } = wordmark(thick, 'dark');
      const heights = (all: typeof pieces) =>
        all.flatMap((p) =>
          p.d
            .slice(1)
            .split('L')
            .map((q) => numbers(q)[1]!),
        );
      const caps = heights(pieces.filter((p) => p.capital));
      expect(capitals).toBeCloseTo((Math.min(...caps) + Math.max(...caps)) / 2, 0);
      expect(pieces.filter((p) => p.capital && !p.circle).length).toBeGreaterThan(5);
      expect(Math.max(...heights(pieces))).toBeGreaterThan(Math.max(...caps) + 50);
    }
  });

  it('stays on its sheet, with a thinner line above 100 pixels', () => {
    const { x, y, width, height } = WORDMARK_SHEET;
    for (const thick of [true, false]) {
      const at = wordmark(thick, 'dark').pieces.flatMap((p) => p.d.slice(1).split('L').map(numbers));
      expect(Math.min(...at.map((p) => p[0]!))).toBeGreaterThan(x - 4);
      expect(Math.max(...at.map((p) => p[0]!))).toBeLessThan(x + width - 8);
      expect(Math.min(...at.map((p) => p[1]!))).toBeGreaterThan(y + 8);
      expect(Math.max(...at.map((p) => p[1]!))).toBeLessThan(y + height);
    }
    const widest = (h: number) =>
      Math.max(...paths(show(h)).map((p) => Number(p.getAttribute('stroke-width'))));
    expect(widest(100)).toBeGreaterThan(widest(101) * 1.3);
  });

  it('is named once, sized by its height, and keeps the circle alone for a narrow place', () => {
    const f = show(48);
    expect(element(f).getAttribute('role')).toBe('img');
    expect(element(f).getAttribute('aria-label')).toBe('OpenFiorino');
    expect(
      [...element(f).querySelectorAll('svg')].every((s) => s.getAttribute('aria-hidden') === 'true'),
    ).toBe(true);
    expect(element(f).style.fontSize).toBe('48px');
    expect(paths(f, 'mark')).toHaveLength(
      paths(f).filter((_, i) => wordmark(true, 'dark').pieces[i]!.circle).length,
    );
    // The container query of the component switches to the circle just under this width.
    expect(LOGO_WIDTH).toBeGreaterThan(4.03);
    expect(LOGO_WIDTH).toBeLessThan(4.05);
  });

  it('draws itself once: the first one, until its last piece is there', () => {
    const [first, second] = [show(), show()];
    expect(element(first).classList).toContain('drawing');
    expect((paths(first)[5] as SVGElement).style.animationDelay).not.toBe('');
    expect(element(second).classList).not.toContain('drawing');
    expect((paths(second)[5] as SVGElement).style.animationDelay).toBe('');
    paths(first)[3]!.dispatchEvent(new Event('animationend'));
    first.detectChanges();
    expect(element(first).classList).toContain('drawing');
    paths(first).at(-1)!.dispatchEvent(new Event('animationend'));
    first.detectChanges();
    expect(element(first).classList).not.toContain('drawing');
    expect((paths(first)[5] as SVGElement).style.animationDelay).toBe('');
  });
});
