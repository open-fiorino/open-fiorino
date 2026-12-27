import { type BadgeArt, type BadgeArtName, BADGES, type Pillar } from './badges';
import { type Drawing, drawingOf, type Ink, NEON } from './ink';
import { clearOf, hatch, lengthOf, LIVELY, type Point, random, shaken, type Stroke } from './pen';
import { RULE_ART, type RuleArtName } from './rules';

/** Colours of the first two levels; the third has all of them. */
const INKS: Record<Pillar, string[][]> = {
  saving: [
    ['#0093d6', '#12b5ee'],
    ['#00b8f0', '#4a5bff'],
  ],
  investing: [
    ['#533afd', '#7d6bff'],
    ['#4a5bff', '#b04bff'],
  ],
  debts: [
    ['#c21bb0', '#e04bcf'],
    ['#8a3bff', '#f03aa8'],
  ],
};

/** The frame at an angle: a wavy circle, a hexagon with soft corners, a rounded square, a circle. */
function frame(pillar: Pillar | null, r: number, t: number): Point {
  const sixth = Math.PI / 3;
  const near = {
    saving: () => 1 + 0.05 * Math.cos(9 * t),
    investing: () =>
      (1 / Math.max(Math.cos(((((t + sixth / 2) % sixth) + sixth) % sixth) - sixth / 2), 0.87)) ** 0.8 * 0.95,
    debts: () => (Math.abs(Math.cos(t)) ** 4 + Math.abs(Math.sin(t)) ** 4) ** -0.25 * 0.88,
    none: () => 1,
  }[pillar ?? 'none']();
  return [100 + r * near * Math.cos(t), 100 + r * near * Math.sin(t)];
}
/** How many loops of the frame a level has; a badge earned once has three. */
const loopsOf = (art: BadgeArt, level: number) => (art.levels.length === 1 ? 3 : level);

const isRule = (name: string): name is RuleArtName => Object.hasOwn(RULE_ART, name);

/** A badge of a moment or a rule: loops of the frame, hatching behind the lines, the lines. `small` leaves out the details. */
export function badge(name: BadgeArtName | RuleArtName, level = 1, small = false): Drawing {
  const art: BadgeArt = isRule(name) ? RULE_ART[name] : BADGES[name];
  const at = Math.min(level, art.levels.length) - 1;
  const next = random(name + level);
  const colors = art.pillar && level < 3 ? INKS[art.pillar][level - 1]! : NEON;
  const { fill, lines: all } = ((small && (art.small?.[at] ?? art.small?.[0])) || art.levels[at]!)();
  const lines = small ? all.filter((l) => lengthOf(l) > (art.shortest ?? 36)) : all;
  const size = small ? 0.74 : 0.66;
  const placed = (line: Stroke): Stroke =>
    line.map(([x, y]) => [100 + (x - 100) * size, 100 + (y - 100) * size]);

  const there = [...colors, ...colors.toReversed()];
  const loops = small ? 1 : loopsOf(art, level);
  const steps = 260;
  const loop: Stroke = Array.from({ length: steps * loops + 13 }, (_, i) => {
    const t = (i / steps) * 2 * Math.PI - 1.9;
    const n = i / steps;
    const wave = small ? 0 : 2.6 * Math.sin(t * (art.pillar === 'debts' ? 4 : 3) + n * 2.4);
    return frame(art.pillar, 91 - Math.min(loops - 1, n) * (small ? 8.6 : 6.6) + wave, t);
  });
  const inks: Ink[] = [
    {
      line: shaken(loop, small ? 0.6 : 1, next, LIVELY),
      width: small ? 8.4 : 4.8,
      colors: Array.from({ length: loops }, () => there).flat(),
      group: 'frame',
    },
  ];
  const placedLines = lines.map(placed);
  if (!small)
    for (const area of fill.map(placed)) {
      const under = area.map(([x, y]): Point => [x + 1.5, y + 1.5]);
      for (const line of clearOf(hatch(under, 7.5, -0.75, next, 2.5), area, placedLines, 6.5))
        inks.push({ line: shaken(line, 0.4, next, LIVELY), width: 2.1, colors, group: 'fill', pale: 0.62 });
    }
  for (const line of placedLines)
    inks.push({ line: shaken(line, 0.8, next, LIVELY), width: small ? 9.5 : 5.8, colors, group: 'lines' });
  const paper = Array.from({ length: 180 }, (_, i) => frame(art.pillar, 91, (i / 90) * Math.PI));
  return drawingOf(inks, [paper]);
}
