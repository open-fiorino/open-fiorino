import { type Drawing, drawingOf, type Ink, NEON } from './ink';
import { clearOf, curve, hatch, line, random, shaken, type Shape } from './pen';
import { type SceneName, SCENES } from './scenes';

const WIDTH = 6;

function inksOf(shape: Shape, seed: string, colors: string[]): Ink[] {
  const next = random(`${seed}scene`);
  const white = colors[0] === '#ffffff';
  return [
    ...shape.fill
      .flatMap((area) => {
        const under = area.map(([x, y]): [number, number] => [x + 2, y + 2]);
        const whole = shaken(hatch(under, 8, -0.75, next, 2.5), 0.5, next);
        // On neon white hatching would cover the lines inside, so little of it is none.
        return clearOf(whole, area, shape.lines, WIDTH / 2 + 5.5, white ? [] : undefined);
      })
      .map((l): Ink => ({
        line: l,
        width: 2.4,
        colors,
        group: 'fill',
        pale: colors[0] === colors[1] ? 0.4 : 0.5,
      })),
    ...shape.lines.map((l): Ink => ({ line: shaken(l, 1, next), width: WIDTH, colors, group: 'lines' })),
  ];
}

/** A picture of an empty place or of the welcome page; in one colour unless told otherwise. */
export const scene = (name: SceneName, colors = NEON): Drawing =>
  drawingOf(inksOf(SCENES[name](), name, colors));

/** The three pillars side by side on one ground, 500 wide. */
export function pillars(colors = NEON): Drawing {
  const all = (['jars', 'investments', 'loans'] as const).map((name, i) => {
    const { fill, lines } = SCENES[name]();
    const aside = (l: Shape['lines'][number]) => l.map(([x, y]): [number, number] => [x + i * 152, y]);
    return { fill: fill.map(aside), lines: lines.map(aside) };
  });
  const shape: Shape = {
    fill: all.flatMap((s) => s.fill),
    lines: [...all.flatMap((s) => s.lines), curve('14,184 120,181 250,186 380,181 490,184')],
  };
  return drawingOf(inksOf(shape, 'pillars', colors));
}

/** An envelope hatched up to the share that is left, 0 to 1. */
export function envelope(left: number, colors = NEON): Drawing {
  const share = Math.max(0, Math.min(1, left));
  const top = 166 - share * 108;
  const flap = line('30,58 100,112 170,58');
  const next = random('envelope');
  const inks: Ink[] = [];
  if (share > 0.03) {
    const whole = shaken(
      hatch(line(`30,${top} 170,${top} 170,164 30,164 30,${top}`), 8, -0.75, next, 2.5),
      0.5,
      next,
    );
    for (const l of clearOf(whole, line('28,56 172,56 172,166 28,166 28,56'), [flap], 7))
      inks.push({ line: l, width: 2.4, colors, group: 'fill', pale: 0.5 });
  }
  for (const l of [line('28,56 172,56 172,166 28,166 28,55'), flap])
    inks.push({ line: shaken(l, 1, next), width: WIDTH, colors, group: 'lines' });
  return drawingOf(inks);
}
