import { badge } from './badge';
import { type BadgeArtName, BADGES } from './badges';
import { crest } from './crest';
import { iconPath } from './icon-path';
import { type IconName, ICONS } from './icons';
import { type Drawing, drawingOf, NEON, paint } from './ink';
import { box, coin } from './shapes';
import { clearOf, disc, distance, hatch, lengthOf, line, random } from './pen';
import { draw, type PictureOf } from './pictures';
import { envelope, scene } from './scene';
import { scenePaths } from './scene-paths';
import { type SceneName, SCENES } from './scenes';
import { signPaths } from './sign';
import { streak, STREAKS } from './streaks';

const names = <T extends string>(o: Record<T, unknown>) => Object.keys(o) as T[];
const numbers = (d: Drawing) => d.lines.flatMap((l) => [...l.line.flat(), ...l.far, l.total, l.width]);
const sound = (d: Drawing) => d.lines.length > 0 && numbers(d).every(Number.isFinite);
/** Farthest any line goes beyond the sheet of 200 x 200. */
const beyond = (d: Drawing) =>
  Math.max(...d.lines.flatMap((l) => l.line.flatMap(([x, y]) => [-x, -y, x - 200, y - 200])));

describe('drawings', () => {
  it('gives every icon a path inside 24 x 24', () => {
    for (const name of names<IconName>(ICONS)) {
      const path = iconPath(name);
      expect(path, name).toMatch(/^M[\d.]+ [\d.]+L/);
      const all = path.match(/[\d.]+/g)!.map(Number);
      expect(Math.max(...all), name).toBeLessThanOrEqual(24);
    }
  });

  it('draws every scene, badge at each level and size, crest and streak on its sheet', () => {
    const all: [string, Drawing][] = [
      ...names<SceneName>(SCENES).map((n): [string, Drawing] => [n, scene(n)]),
      ...names<BadgeArtName>(BADGES).flatMap((n) =>
        BADGES[n].levels.flatMap((_, i): [string, Drawing][] => [
          [`${n} ${i + 1}`, badge(n, i + 1)],
          [`${n} ${i + 1} small`, badge(n, i + 1, true)],
        ]),
      ),
      ...[1, 2, 3, 4, 5, 6].flatMap((l): [string, Drawing][] => [
        [`crest ${l}`, crest(l)],
        [`crest ${l} small`, crest(l, true)],
      ]),
      ...STREAKS.flatMap((s) =>
        [0, 1, 12, 13, 40, 120].map((n): [string, Drawing] => [`${s} ${n}`, streak(s, n, [3])]),
      ),
    ];
    for (const [name, d] of all) {
      expect(sound(d), name).toBe(true);
      expect(beyond(d), name).toBeLessThan(name.startsWith('crest') ? 25 : 8);
    }
  });

  it('is the same every time', () => {
    const of: PictureOf[] = [
      { kind: 'badge', name: 'cushion', level: 2 },
      { kind: 'crest', level: 5 },
      { kind: 'streak', name: 'city', months: 20, missed: [4] },
      { kind: 'scene', name: 'jars', white: true },
      { kind: 'pillars' },
    ];
    for (const p of of) expect(draw(p)).toEqual(draw(p));
    expect(scenePaths('jars')).toEqual(scenePaths('jars'));
  });

  it('keeps hatching clear of the lines inside it', () => {
    const area = box(40, 40, 120, 120);
    const inside = coin(100, 100, 25);
    const pieces = clearOf(hatch(area, 8, -0.7, random('x'), 2), area, inside, 6);
    expect(pieces.length).toBeGreaterThan(3);
    const touching = pieces.flat().filter((p) => inside.flat().some((q) => distance(p, q) < 5));
    expect(touching).toEqual([]);
  });

  it('leaves small hatching whole rather than in shreds, or drops it when told', () => {
    const area = disc(100, 100, 20);
    const inside = [disc(100, 100, 10), line('88,100 112,100')];
    const whole = hatch(area, 8, -0.7, random('x'), 1);
    expect(clearOf(whole, area, inside, 7)).toEqual([whole]);
    expect(clearOf(whole, area, inside, 7, [])).toEqual([]);
  });

  it('hatches an envelope by what is left', () => {
    const hatched = (left: number) =>
      envelope(left)
        .lines.filter((l) => l.group === 'fill')
        .reduce((sum, l) => sum + lengthOf(l.line), 0);
    expect(hatched(0)).toBe(0);
    expect(hatched(0.3)).toBeGreaterThan(0);
    expect(hatched(1)).toBeGreaterThan(2 * hatched(0.3));
  });

  it('marks a missed month apart from one with the habit', () => {
    const pale = (missed: number[]) => streak('city', 12, missed).lines.filter((l) => l.pale).length;
    expect(pale([])).toBe(0);
    expect(pale([2, 7])).toBe(2);
  });

  it('draws a streak before its first month as one object, all twelve pale', () => {
    for (const name of STREAKS) {
      const pale = streak(name, 0).lines.filter((l) => l.pale).length;
      expect(pale, name).toBeGreaterThanOrEqual(12);
    }
  });

  it('draws the signs inside 32 x 32, in a circle only when asked', () => {
    for (const name of ['house', 'lock'] as const)
      for (const circled of [false, true]) {
        const s = signPaths(name, circled);
        const all = `${s.lines}${s.circle ?? ''}${s.fill ?? ''}`.match(/-?[\d.]+/g)!.map(Number);
        expect(Math.min(...all), name).toBeGreaterThan(0);
        expect(Math.max(...all), name).toBeLessThan(32);
        expect(!!s.circle).toBe(circled);
      }
  });

  it('paints only the first part of a drawing until it is done', () => {
    const strokes = { n: 0 };
    const x = {
      createLinearGradient: () => ({ addColorStop: () => undefined }),
      beginPath: () => undefined,
      lineTo: () => undefined,
      moveTo: () => undefined,
      fill: () => undefined,
      stroke: () => strokes.n++,
    } as unknown as CanvasRenderingContext2D;
    const d = drawingOf([
      { line: line('0,0 100,0'), width: 5, colors: NEON, group: 'a' },
      { line: line('0,10 100,10'), width: 5, colors: NEON, group: 'a', pale: 0.5 },
    ]);
    const at = (share: number) => {
      strokes.n = 0;
      paint(x, d, share);
      return strokes.n;
    };
    const all = d.lines.reduce((sum, l) => sum + l.line.length - 1, 0);
    expect(at(0)).toBe(0);
    expect(at(0.5)).toBeGreaterThan(all * 0.4);
    expect(at(0.5)).toBeLessThan(all * 0.6);
    expect(at(1)).toBe(all);
  });
});
