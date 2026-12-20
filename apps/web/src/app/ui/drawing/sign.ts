import { curve, line, random, ring, shaken, type Stroke } from './pen';

/** Whose something is: of the home, or private. */
export type SignName = 'house' | 'lock';

const HOUSE = [line('22,104 100,30 178,104'), line('46,88 46,170 154,170 154,88'), line('100,168 100,126')];
const LOCK = [
  line('38,92 164,88 160,172 42,174 39,88'),
  curve('62,88 60,58 78,32 102,27 126,34 139,58 137,86'),
  line('100,122 101,140'),
];

/** A sign as SVG paths on 32 x 32: its lines and, beside a badge, the hand-drawn circle it stands in. */
export function signPaths(name: SignName, circled: boolean) {
  const next = random('klodeczka3');
  const path = (l: Stroke, size: number) =>
    `M${shaken(l, 3.4, next)
      .filter((_, i, all) => i % 2 === 0 || i === all.length - 1)
      .map(([x, y]) => `${(16 + (x - 100) * size).toFixed(2)} ${(16 + (y - 100) * size).toFixed(2)}`)
      .join('L')}`;
  // So small in the circle, a keyhole would only be a spot.
  const lines = name === 'house' ? HOUSE : circled ? LOCK.slice(0, 2) : LOCK;
  return {
    lines: lines.map((l) => path(l, circled ? 0.1 : 0.145)).join(''),
    ...(circled && {
      fill: `${path(ring(100, 100, 96, 0, 1), 0.142)}Z`,
      circle: path(ring(100, 100, 96, -70, 1.1), 0.142),
    }),
  };
}
