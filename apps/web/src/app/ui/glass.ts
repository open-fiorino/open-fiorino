import { afterNextRender, afterRenderEffect, DestroyRef, Directive, ElementRef, inject } from '@angular/core';

/** How deep from the rim the light bends, how far it pulls the picture, and how much it blurs, in pixels. */
const KINDS = {
  /** Over the content of a screen: the bottom menu of a phone. */
  light: { depth: 22, pull: 58, blur: 3 },
  /** On the neon of a header. */
  dark: { depth: 12, pull: 26, blur: 1.5 },
};
type Kind = keyof typeof KINDS;

/**
 * Only Chromium draws an SVG displacement on what is behind an element. Others accept the value and draw nothing, not
 * even the blur (WebKit bug 245510), so asking `CSS.supports` is not enough. Chrome on iOS is WebKit and says CriOS.
 */
const bends = () =>
  /Chrome\/\d/.test(navigator.userAgent) &&
  !!CSS.supports?.('backdrop-filter', 'url(#a)') &&
  !matchMedia('(prefers-reduced-transparency: reduce)').matches;

/** Filters by kind and size, each shared by the elements that need it. */
const filters = new Map<string, { node: SVGFilterElement; users: number }>();
let defs: SVGSVGElement | undefined;

/** A map of a pill: grey keeps a pixel in place, colour near the rim pulls it from further inside. */
function mapOf(w: number, h: number, depth: number): string {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(w, h);
  const radius = Math.min(w, h) / 2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - Math.min(Math.max(x + 0.5, radius), w - radius);
      const dy = y + 0.5 - Math.min(Math.max(y + 0.5, radius), h - radius);
      const from = Math.hypot(dx, dy) || 1;
      const near = Math.max(0, 1 - Math.max(0, radius - from) / depth) ** 2;
      const at = (y * w + x) * 4;
      image.data[at] = 128 - (dx / from) * near * 127;
      image.data[at + 1] = 128 - (dy / from) * near * 127;
      image.data[at + 2] = 128;
      image.data[at + 3] = 255;
    }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

function svg<K extends keyof SVGElementTagNameMap>(name: K, attributes: Record<string, string | number>) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, String(v));
  return e;
}

function take(kind: Kind, w: number, h: number): string {
  const id = `glass-${kind}-${w}-${h}`;
  const known = filters.get(id);
  if (known) {
    known.users++;
    return id;
  }
  const { depth, pull } = KINDS[kind];
  const box = { x: 0, y: 0, width: w, height: h };
  const node = svg('filter', {
    id,
    ...box,
    filterUnits: 'userSpaceOnUse',
    primitiveUnits: 'userSpaceOnUse',
    'color-interpolation-filters': 'sRGB',
  });
  node.append(
    svg('feImage', { ...box, href: mapOf(w, h, depth), preserveAspectRatio: 'none', result: 'map' }),
    svg('feDisplacementMap', {
      in: 'SourceGraphic',
      in2: 'map',
      scale: pull,
      xChannelSelector: 'R',
      yChannelSelector: 'G',
    }),
  );
  if (!defs) {
    defs = svg('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position: absolute' });
    document.body.append(defs);
  }
  defs.append(node);
  filters.set(id, { node, users: 1 });
  return id;
}

function release(id: string) {
  const f = filters.get(id);
  if (!f || --f.users) return;
  f.node.remove();
  filters.delete(id);
}

/**
 * Glass for a control: `styles.css` gives it the blur, tint and lit edge everywhere, and where the browser can, its
 * edges bend what is under them. The map is made once for a size. Call it while the component is created; `active`
 * for a control that is glass only at times.
 */
export function glass(e: HTMLElement, kind: Kind, active: () => boolean = () => true) {
  const lens = typeof ResizeObserver !== 'undefined' && typeof matchMedia !== 'undefined' && bends();
  let id = '';
  const fit = (on: boolean) => {
    const [w, h] = on ? [Math.round(e.offsetWidth), Math.round(e.offsetHeight)] : [0, 0];
    const wanted = w && h ? `glass-${kind}-${w}-${h}` : '';
    if (wanted === id) return;
    const old = id;
    id = w && h ? take(kind, w, h) : '';
    e.style.backdropFilter = id ? `blur(${KINDS[kind].blur}px) url(#${id}) saturate(1.8)` : '';
    if (old) release(old);
  };
  const size = lens ? new ResizeObserver(() => fit(active())) : null;
  afterRenderEffect(() => {
    e.classList.toggle('glass', active());
    e.classList.toggle(kind, active());
    if (lens) fit(active());
  });
  afterNextRender(() => size?.observe(e));
  inject(DestroyRef).onDestroy(() => {
    size?.disconnect();
    if (id) release(id);
  });
}

/** `uiGlass="light"` over the content, `uiGlass="dark"` on the neon. For controls only, never glass on glass. */
@Directive({ selector: '[uiGlass=light], [uiGlass=dark]' })
export class Glass {
  constructor() {
    const e = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    glass(e, e.getAttribute('uiGlass') as Kind);
  }
}
