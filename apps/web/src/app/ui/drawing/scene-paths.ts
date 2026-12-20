import { type Drawing, pathOf } from './ink';
import { envelope, scene } from './scene';
import type { SceneName } from './scenes';

const ONE = ['#000000', '#000000'];
const pathsOf = ({ lines }: Drawing) => {
  const of = (group: string) => lines.filter((l) => l.group === group).map((l) => pathOf(l.line, 1, 3));
  return { fill: of('fill'), lines: of('lines') };
};

/** Drawings in one colour as SVG paths on 200 x 200: hatching and lines. */
export const scenePaths = (name: SceneName) => pathsOf(scene(name, ONE));
export const envelopePaths = (left: number) => pathsOf(envelope(left, ONE));
