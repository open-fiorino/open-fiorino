"""Makes apps/web/public/fonts/hidden-amount-<weight>.woff2 and hidden-amount-colrv0-<weight>.woff2: fonts of one glyph that draw
`•` as blurred digits, in COLRv1 and, for Safari, in COLRv0.

Run: python3 scripts/hidden-amount-font.py (needs `pip install fonttools brotli numpy scikit-image`). See docs/design.md,
"Hidden amounts".
"""

import math
import pathlib

import numpy as np
from fontTools.colorLib.builder import buildCOLR, buildCPAL
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.basePen import BasePen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from skimage.measure import approximate_polygon, find_contours, points_in_poly

ROOT = pathlib.Path(__file__).resolve().parent.parent
SOURCE = ROOT / "node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2"
OUT = ROOT / "apps/web/public/fonts"
# Two stand-in digits per mark, so `•••` stands like a six-digit amount.
DIGITS = "38"
# Spread of the blur in units of a 1000-unit em: wide enough that the stand-in digits never read. Fields blur
# their text by the same 0.6em, two sigma (`--amount-blur` in styles.css).
SIGMA = 300
# Less spread up and down, so the blur stays inside its line.
TALL = 0.75
COPIES = 128
ALPHA = 3.6
# Room for the blur at both sides, so it never covers a word beside it.
PAD = 100
FOREGROUND = 0xFFFF
# COLRv0 cannot make the text colour transparent, so its layers take one grey (`--text-2` in styles.css); dark buttons
# and the neon band pick the second palette, a light grey (`--on-neon-2`), with `font-palette`.
GREY = (0x50, 0x61, 0x7A)
LIGHT = (0xE6, 0xDE, 0xF5)
# The COLRv0 blur is the COLRv1 one cut into nested steps of opacity, traced on a raster of STEP units a pixel.
LEVELS = 16
STEP = 8
# Largest gap between a traced edge and the step it follows, in pixels of that raster.
TOLERANCE = 0.7
# The sum of 128 copies is lumpy; a slight smoothing keeps each step one calm outline instead of dozens of specks.
SMOOTH = 6


def offsets() -> list[tuple[int, int]]:
    """Copies of the digits on a spiral of the golden angle, radii as in a Gaussian cut at two sigma."""
    out = []
    for i in range(COPIES):
        r = SIGMA * math.sqrt(-2 * math.log(1 - 0.86 * (i + 0.5) / COPIES))
        a = i * math.pi * (3 - math.sqrt(5))
        out.append((round(r * math.cos(a)), round(TALL * r * math.sin(a))))
    return out


class FlatPen(BasePen):
    """Outlines as polygons, curves cut into short lines."""

    def __init__(self) -> None:
        super().__init__(None)
        self.polygons: list[list[tuple[float, float]]] = []

    def _moveTo(self, pt):
        self.polygons.append([pt])

    def _lineTo(self, pt):
        self.polygons[-1].append(pt)

    def _curveToOne(self, p1, p2, p3):
        (x0, y0) = self.polygons[-1][-1]
        for i in range(1, 9):
            t = i / 8
            u = 1 - t
            self.polygons[-1].append(
                (
                    u**3 * x0 + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t**3 * p3[0],
                    u**3 * y0 + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t**3 * p3[1],
                )
            )

    def _closePath(self):
        pass


def coverage(polygons, xs, ys) -> np.ndarray:
    """1 where the non-zero winding rule fills, at each centre of the raster."""
    px, py = np.meshgrid(xs, ys)
    wind = np.zeros(px.shape, dtype=int)
    for poly in polygons:
        for (x0, y0), (x1, y1) in zip(poly, poly[1:] + poly[:1]):
            if y0 == y1:
                continue
            up = (y0 <= py) & (py < y1)
            down = (y1 <= py) & (py < y0)
            side = (x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)
            wind += np.where(up & (side > 0), 1, 0) - np.where(down & (side < 0), 1, 0)
    return (wind != 0).astype(float)


def area(ring) -> float:
    """Twice the signed area: positive when the points run anticlockwise with y up."""
    return float(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, list(ring[1:]) + list(ring[:1]))))


def smooth(raster: np.ndarray) -> np.ndarray:
    t = np.arange(-3 * SMOOTH, 3 * SMOOTH + 1)
    kernel = np.exp(-(t**2) / (2 * SMOOTH**2))
    kernel /= kernel.sum()
    raster = np.apply_along_axis(lambda r: np.convolve(r, kernel, mode="same"), 0, raster)
    return np.apply_along_axis(lambda r: np.convolve(r, kernel, mode="same"), 1, raster)


def blur_steps(digits: DecomposingRecordingPen, width: int):
    """The opacity the COLRv1 layers give, as nested outlines with the alpha of each step."""
    flat = FlatPen()
    digits.replay(flat)
    reach = SIGMA * 2 + STEP * 2
    x0, y0 = -reach, -reach - 300
    xs = np.arange(x0, width + reach, STEP) + STEP / 2
    ys = np.arange(y0, 1000 + reach, STEP) + STEP / 2
    cover = coverage(flat.polygons, xs, ys)
    clear = np.ones_like(cover)
    alpha = min(1.0, ALPHA / COPIES)
    for dx, dy in offsets():
        shifted = np.roll(np.roll(cover, round(dy / STEP), axis=0), round(dx / STEP), axis=1)
        clear *= 1 - alpha * shifted
    opacity = np.pad(smooth(1 - clear), 1)
    top = opacity.max()

    steps = []
    below = 0.0
    for k in range(1, LEVELS + 1):
        level = top * k / LEVELS
        rings = [
            approximate_polygon(c, TOLERANCE)[:-1]
            for c in find_contours(opacity, top * (k - 0.5) / LEVELS)
            if len(c) > 3 and abs(area(c)) > 4
        ]
        contours = []
        for i, ring in enumerate(rings):
            depth = sum(points_in_poly(ring[:1], other)[0] for j, other in enumerate(rings) if j != i)
            pts = [(round(x0 + (c - 1) * STEP + STEP / 2), round(y0 + (r - 1) * STEP + STEP / 2)) for r, c in ring]
            # TrueType fills clockwise outlines; holes run the other way.
            if (area(pts) > 0) == (depth % 2 == 0):
                pts.reverse()
            contours.append(pts)
        pen = TTGlyphPen(None)
        for pts in contours:
            pen.moveTo(pts[0])
            for pt in pts[1:]:
                pen.lineTo(pt)
            pen.closePath()
        steps.append((pen.glyph(), 1 - (1 - level) / (1 - below)))
        below = level
    return steps


def build(weight: int) -> None:
    src = TTFont(SOURCE)
    instantiateVariableFont(src, {"wght": weight}, inplace=True)
    glyphs = src.getGlyphSet()
    cmap = src.getBestCmap()
    upm = src["head"].unitsPerEm
    k = 1000 / upm

    digits = DecomposingRecordingPen(glyphs)
    x = float(PAD)
    for d in DIGITS:
        g = glyphs[cmap[ord(d)]]
        g.draw(TransformPen(digits, (k, 0, 0, k, x, 0)))
        x += g.width * k
    width = round(x + PAD)

    # Browsers without colour fonts draw the plain bullet.
    bullet = DecomposingRecordingPen(glyphs)
    bg = glyphs[cmap[0x2022]]
    bounds = BoundsPen(glyphs)
    bg.draw(bounds)
    bx0, _, bx1, _ = bounds.bounds
    bg.draw(TransformPen(bullet, (k, 0, 0, k, width / 2 - (bx0 + bx1) * k / 2, 0)))

    def tt(rec: DecomposingRecordingPen):
        pen = TTGlyphPen(None)
        rec.replay(pen)
        return pen.glyph()


    asc = round(src["hhea"].ascent * k)
    desc = round(src["hhea"].descent * k)

    def font(extra: dict, bearings: bool = False) -> FontBuilder:
        order = [".notdef", "bullet", *extra]
        fb = FontBuilder(1000, isTTF=True)
        fb.setupGlyphOrder(order)
        fb.setupCharacterMap({0x2022: "bullet"})
        fb.setupGlyf({".notdef": TTGlyphPen(None).glyph(), "bullet": tt(bullet), **extra})
        # Each COLRv0 layer is a glyph of its own, and browsers place it by its side bearing: it has to match its outline.
        glyf = fb.font["glyf"]
        side = {g: glyf[g].xMin if bearings and glyf[g].numberOfContours else 0 for g in order[1:]}
        fb.setupHorizontalMetrics({".notdef": (500, 0), **{g: (width, side[g]) for g in order[1:]}})
        fb.setupHorizontalHeader(ascent=asc, descent=desc)
        name = f"Hidden amount {weight}"
        fb.setupNameTable(
            {"familyName": "Hidden amount", "styleName": str(weight), "fullName": name, "psName": f"HiddenAmount-{weight}"}
        )
        fb.setupOS2(usWeightClass=weight, sTypoAscender=asc, sTypoDescender=desc, usWinAscent=asc, usWinDescent=-desc)
        fb.setupPost()
        fb.font["head"].created = fb.font["head"].modified = 3_850_000_000
        fb.font.flavor = "woff2"
        return fb

    moves = offsets()
    alpha = min(1.0, ALPHA / len(moves))
    layers = [
        {
            "Format": 14,  # PaintTranslate
            "dx": dx,
            "dy": dy,
            "Paint": {
                "Format": 10,  # PaintGlyph
                "Glyph": "digits",
                "Paint": {"Format": 2, "PaletteIndex": FOREGROUND, "Alpha": alpha},  # PaintSolid
            },
        }
        for dx, dy in moves
    ]
    fb = font({"digits": tt(digits)})
    fb.font["COLR"] = buildCOLR({"bullet": {"Format": 1, "Layers": layers}}, version=1, glyphMap=fb.font.getReverseGlyphMap())
    fb.font["CPAL"] = buildCPAL([[(0, 0, 0, 1.0)]])
    OUT.mkdir(parents=True, exist_ok=True)
    fb.font.save(OUT / f"hidden-amount-{weight}.woff2")

    steps = blur_steps(digits, width)
    names = [f"step{i}" for i in range(len(steps))]
    fb = font({n: g for n, (g, _) in zip(names, steps)}, bearings=True)
    fb.font["COLR"] = buildCOLR({"bullet": [(n, i) for i, n in enumerate(names)]}, version=0)
    fb.font["CPAL"] = buildCPAL([[(*(c / 255 for c in tone), a) for _, a in steps] for tone in (GREY, LIGHT)])
    fb.font.save(OUT / f"hidden-amount-colrv0-{weight}.woff2")


for w in (400, 500):
    build(w)
