"""Makes apps/web/public/fonts/hidden-amount-<weight>.woff2: a font of one glyph that draws `•` as blurred digits.

Run: python3 scripts/hidden-amount-font.py (needs `pip install fonttools brotli`). See docs/design.md, "Hidden amounts".
"""

import math
import pathlib

from fontTools.colorLib.builder import buildCOLR, buildCPAL
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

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


def offsets() -> list[tuple[int, int]]:
    """Copies of the digits on a spiral of the golden angle, radii as in a Gaussian cut at two sigma."""
    out = []
    for i in range(COPIES):
        r = SIGMA * math.sqrt(-2 * math.log(1 - 0.86 * (i + 0.5) / COPIES))
        a = i * math.pi * (3 - math.sqrt(5))
        out.append((round(r * math.cos(a)), round(TALL * r * math.sin(a))))
    return out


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

    order = [".notdef", "bullet", "digits"]
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap({0x2022: "bullet"})
    fb.setupGlyf({".notdef": TTGlyphPen(None).glyph(), "bullet": tt(bullet), "digits": tt(digits)})
    fb.setupHorizontalMetrics({".notdef": (500, 0), "bullet": (width, 0), "digits": (width, 0)})
    asc = round(src["hhea"].ascent * k)
    desc = round(src["hhea"].descent * k)
    fb.setupHorizontalHeader(ascent=asc, descent=desc)
    name = f"Hidden amount {weight}"
    fb.setupNameTable({"familyName": "Hidden amount", "styleName": str(weight), "fullName": name, "psName": f"HiddenAmount-{weight}"})
    fb.setupOS2(usWeightClass=weight, sTypoAscender=asc, sTypoDescender=desc, usWinAscent=asc, usWinDescent=-desc)
    fb.setupPost()
    fb.font["head"].created = fb.font["head"].modified = 3_850_000_000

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
    fb.font["COLR"] = buildCOLR({"bullet": {"Format": 1, "Layers": layers}}, version=1, glyphMap=fb.font.getReverseGlyphMap())
    fb.font["CPAL"] = buildCPAL([[(0, 0, 0, 1.0)]])

    OUT.mkdir(parents=True, exist_ok=True)
    fb.font.flavor = "woff2"
    fb.font.save(OUT / f"hidden-amount-{weight}.woff2")


for w in (400, 500):
    build(w)
