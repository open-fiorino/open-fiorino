import { TestBed } from '@angular/core/testing';
import { LOGO_TIME, logoPieces } from './drawing/logo';
import { Logo } from './logo';

const show = (size = 32) => {
  const f = TestBed.createComponent(Logo);
  f.componentRef.setInput('size', size);
  f.detectChanges();
  return f;
};
const paths = (f: ReturnType<typeof show>) => [...(f.nativeElement as HTMLElement).querySelectorAll('path')];

describe('the logo', () => {
  it('has a simpler drawing below 64 pixels', () => {
    expect(paths(show(32))).toHaveLength(56);
    expect(paths(show(63))).toHaveLength(56);
    expect(paths(show(64))).toHaveLength(140);
  });

  it('is drawn from the first piece to the last within its time, on its sheet', () => {
    for (const large of [false, true]) {
      const all = logoPieces(large);
      expect(all[0]!.delay).toBe(0);
      expect(all.every((p, i) => !i || p.delay >= all[i - 1]!.delay)).toBe(true);
      expect(all.at(-1)!.delay).toBeLessThan(LOGO_TIME);
      const at = all.flatMap((p) => p.d.match(/[\d.]+/g)!.map(Number));
      expect(Math.min(...at)).toBeGreaterThan(8);
      expect(Math.max(...at)).toBeLessThan(192);
      expect(logoPieces(large)).toEqual(all);
    }
  });

  it('draws itself once: the first one, until its last piece is there', () => {
    const [first, second] = [show(), show()];
    expect(first.nativeElement.classList).toContain('drawing');
    expect(paths(first)[5]!.style.animationDelay).not.toBe('');
    expect(second.nativeElement.classList).not.toContain('drawing');
    expect(paths(second)[5]!.style.animationDelay).toBe('');
    paths(first)[3]!.dispatchEvent(new Event('animationend'));
    first.detectChanges();
    expect(first.nativeElement.classList).toContain('drawing');
    paths(first).at(-1)!.dispatchEvent(new Event('animationend'));
    first.detectChanges();
    expect(first.nativeElement.classList).not.toContain('drawing');
    expect(paths(first)[5]!.style.animationDelay).toBe('');
  });
});
