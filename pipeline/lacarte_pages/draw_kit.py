"""What the two share boards have in common (2.34, 2.35), drawn with Pillow: the inks, the
type as Chromium sets it, the veil over the map, the page's scanlines, the signature, the
shield, and the file.

The files beside this module are the site's own: fonts/ are web/src/theme/fonts' (their
licences with them), images/mark.png the boards' logo, stickers/ the shapes of
web/src/go/stickers.ts in the dark inks, both rendered once in Chromium (Pillow reads no SVG).

Sizes are the boards' CSS pixels on a 1200 x 630 picture. VT323 is set as the site sets it
(theme/go/fonts.css): `size-adjust: 125 %`, so a text of s px has an em of 1.25 s, an ascent of
s, a descent of s / 4 and, monospaced, an advance of s / 2.
"""

from __future__ import annotations

import io
import re
import unicodedata
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).parent
FONTS = HERE / "fonts"
STICKERS = HERE / "stickers"
MARK = HERE / "images" / "mark.png"

W, H = 1200, 630
SUPER = 2  # the map is drawn twice as large, then reduced: its antialiasing

# theme/go/tokens.css, dark.
BG = "#050506"
INK = "#f1ecf6"
TXT = "#cfc8d8"
MUT = "#8e869a"
CAM = "#3dff7a"
ACT = "#e43cff"
TILE = "#121017"
ROAD = "#615775"

# The signature and the text column of both boards.
LEFT, TOP, COLUMN = 64, 52, 600
SIGNATURE_TOP = 528
# The lowest a column's last line may end, clear of the signature.
COLUMN_BOTTOM = 506


def rgb(colour: str) -> tuple[int, int, int]:
    return int(colour[1:3], 16), int(colour[3:5], 16), int(colour[5:7], 16)


# --- type ------------------------------------------------------------------------------------


@lru_cache(maxsize=32)
def _font(name: str, em: float) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONTS / name), em, layout_engine=ImageFont.Layout.BASIC)


def display(size: float) -> ImageFont.FreeTypeFont:
    """VT323 at the CSS size `size`."""
    return _font("vt323.woff2", size * 1.25)


def fallback(size: float) -> ImageFont.FreeTypeFont:
    """JetBrains Mono, what a browser takes for a sign VT323 lacks (the tokens' stack)."""
    return _font("jetbrains-mono-400.woff2", size)


@lru_cache(maxsize=4096)
def _has(name: str, ch: str) -> bool:
    return ch.isspace() or _font(name, 40).getmask(ch).getbbox() is not None


def _in_display(ch: str) -> bool:
    return _has("vt323.woff2", ch)


# Signs of French street names that neither face has, written as what they stand for.
PLAIN = str.maketrans(
    {"\u2010": "-", "\u2011": "-", "\u202f": "\u00a0", "ł": "l", "Ł": "L", "ø": "o"}
)
# The accent of a letter VT323 lacks (Ÿ, ś…), taken from a letter that has it.
ACCENTS = {"̈": ("Ü", "U", "ü", "u"), "́": ("É", "E", "é", "e")}


def clean(text: str) -> str:
    """The text as the two faces can write it: one space between words, no control character,
    no sign neither face has (an emoji goes)."""
    text = unicodedata.normalize("NFC", text).translate(PLAIN)
    text = re.sub(r"[^\S\u00a0]+", " ", text).strip()
    out = []
    for ch in text:
        if _in_display(ch) or _has("jetbrains-mono-400.woff2", ch) or _accented(ch):
            out.append(ch)
        else:
            out += [c for c in unicodedata.normalize("NFKD", ch) if _in_display(c)]
    return re.sub(" {2,}", " ", "".join(out)).strip(" ")


def _accented(ch: str) -> bool:
    parts = unicodedata.normalize("NFD", ch)
    return len(parts) == 2 and parts[1] in ACCENTS and _in_display(parts[0])


@dataclass(frozen=True)
class Style:
    size: float  # CSS px
    colour: str
    spacing: float = 0.0  # letter-spacing, px


@dataclass(frozen=True)
class Run:
    text: str
    style: Style


def advance(ch: str, style: Style) -> float:
    if _in_display(ch) or _accented(ch):
        return style.size * 0.5 + style.spacing
    return fallback(style.size).getlength(ch) + style.spacing


def width(text: str, style: Style) -> float:
    return sum(advance(ch, style) for ch in text)


# A browser on a Mac sets type a little heavier than FreeType: each sign is laid three times, a
# quarter of a pixel apart and a quarter up, the weight of the boards' renders (measured).
_WEIGHT = (-0.25, 0.0, 0.25)


def _sign(draw, x: float, baseline: float, ch: str, font, colour: str) -> None:
    for dx in _WEIGHT:
        draw.text((x + dx, baseline - 0.25), ch, font=font, fill=colour, anchor="ls")


def write(draw: ImageDraw.ImageDraw, x: float, baseline: float, text: str, style: Style) -> float:
    """Writes `text` from (x, baseline) sign by sign, as letter-spacing sets it; the x after."""
    for ch in text:
        if ch.isspace():
            pass
        elif _in_display(ch):
            _sign(draw, x, baseline, ch, display(style.size), style.colour)
        elif _accented(ch):
            _write_accented(draw, x, baseline, ch, style)
        else:
            _sign(draw, x, baseline, ch, fallback(style.size), style.colour)
        x += advance(ch, style)
    return x


def _write_accented(draw, x: float, baseline: float, ch: str, style: Style) -> None:
    letter, accent = unicodedata.normalize("NFD", ch)
    font = display(style.size)
    cap, plain_cap, low, plain_low = ACCENTS[accent]
    have, bare = (cap, plain_cap) if letter.isupper() else (low, plain_low)
    _sign(draw, x, baseline, letter, font, style.colour)
    top = font.getbbox(bare, anchor="ls")[1]  # above it, only the accent
    box = font.getbbox(have, anchor="ls")
    mask = Image.new("L", (box[2] - box[0] + 2, top - box[1] + 1), 0)
    ImageDraw.Draw(mask).text((1 - box[0], -box[1]), have, font=font, fill=255, anchor="ls")
    draw.bitmap((round(x) + box[0] - 1, round(baseline) + box[1]), mask, fill=style.colour)


def line_box(runs: list[Run], leading: float) -> tuple[float, float]:
    """(baseline from the line's top, the line's height) of a line of `runs` at
    `line-height: leading`, as CSS stacks the inline boxes: the first run is the block's own."""
    tops = [-r.style.size - (leading - 1.25) * r.style.size / 2 for r in runs]
    bottoms = [t + leading * r.style.size for t, r in zip(tops, runs, strict=True)]
    return -min(tops), max(bottoms) - min(tops)


def wrap(text: str, style: Style, room: float = COLUMN) -> list[str]:
    """`text` in lines of at most `room`, broken at spaces and after hyphens as CSS breaks
    them; a word wider than the room stays whole (the caller sets it smaller)."""
    words = re.findall(r"[^ -]*-+|[^ -]+ ?|[^ -]* ", text) or [text]
    lines, line = [], ""
    for word in words:
        if line and width((line + word).rstrip(), style) > room:
            lines.append(line.rstrip())
            line = ""
        line += word
    if line.rstrip():
        lines.append(line.rstrip())
    return lines


def ellipsis(text: str, style: Style, room: float = COLUMN) -> str:
    """`text` cut to `room` with « … » when it is wider."""
    if width(text, style) <= room:
        return text
    while text and width(text + "…", style) > room:
        text = text[:-1]
    return text.rstrip(" -,") + "…"


def clamp(lines: list[str], most: int, style: Style, room: float = COLUMN) -> list[str]:
    if len(lines) > most:
        lines = lines[:most]
        lines[-1] = ellipsis(lines[-1] + " …", style, room)
    return [ellipsis(line, style, room) for line in lines]


# --- the page --------------------------------------------------------------------------------


@lru_cache(maxsize=1)
def _veil_mask() -> Image.Image:
    """`linear-gradient(90deg, bg 0 44%, transparent 68%)`."""
    x = np.arange(W) + 0.5
    alpha = np.clip((0.68 * W - x) / (0.24 * W), 0, 1)
    return Image.fromarray(np.tile(np.round(alpha * 255).astype(np.uint8), (H, 1)))


def veil(picture: Image.Image) -> None:
    picture.paste(Image.new("RGB", (W, H), BG), (0, 0), _veil_mask())


def scanlines(picture: Image.Image) -> Image.Image:
    """The page's overlay (`.g31::after`): one row in three under white at 0.022."""
    pixels = np.array(picture, dtype=np.float32)
    pixels[2::3] += (255 - pixels[2::3]) * 0.022
    return Image.fromarray(np.round(pixels).astype(np.uint8))


@lru_cache(maxsize=1)
def _mark() -> Image.Image:
    return Image.open(MARK).convert("RGBA")


def signature(picture: Image.Image, app: str, go: str) -> None:
    """The mark and « surveillance go » at the bottom left (`.si`)."""
    mark = _mark()
    picture.paste(mark, (LEFT, SIGNATURE_TOP), mark)
    draw = ImageDraw.Draw(picture)
    baseline = SIGNATURE_TOP + 44
    x = write(draw, LEFT + 34 + 12, baseline, app.upper(), Style(40, INK, 3.2))
    write(draw, x + 12, baseline, go.upper(), Style(40, CAM, 3.2))


# --- the shield ------------------------------------------------------------------------------

SHIELD_W, SHIELD_H = 68, 85  # the board's `.ec`


def initial(name: str) -> str:
    """The first letter of a place's proper name, its article left out (web go/blason.ts)."""
    first = re.sub(r"^\s*(?:(?:le|la|les)\s+|l['’]\s*)", "", name, flags=re.I).strip()[:1]
    return first.upper() if first.isalpha() else ""


def shield(blason: bytes | None, name: str) -> Image.Image:
    """The place's coat of arms in its fuchsia frame, else the empty shield with its initial
    (the site's, G-Icones)."""
    from lacarte_blasons import pixel

    canvas = np.zeros((pixel.H, pixel.W, 4), dtype=np.uint8)
    if blason:
        canvas = np.array(Image.open(io.BytesIO(blason)).convert("RGBA"))
    else:
        canvas[pixel.SHIELD] = (*rgb(TILE), 255)
    canvas[pixel.FRAME] = (*rgb(ACT), 255)
    # `image-rendering: pixelated`, sampled where Chromium samples (the board's to the pixel).
    across = ((np.arange(SHIELD_W) + 0.4) * pixel.W / SHIELD_W).astype(int)
    down = ((np.arange(SHIELD_H) + 0.4) * pixel.H / SHIELD_H).astype(int)
    out = Image.fromarray(canvas[down][:, across])
    letter = "" if blason else clean(initial(name))
    if letter:
        unit = SHIELD_W / pixel.W  # the shield's 24 x 30 units
        font = _font("vt323.woff2", 18 * unit)  # « VT323 SVG », without the 125 %
        ImageDraw.Draw(out).text((12 * unit, 19 * unit), letter, font=font, fill=INK, anchor="ms")
    return out


# --- the file --------------------------------------------------------------------------------

MOST_BYTES = 60_000
EXTENSION = "png"
COLOURS = (256, 128, 96, 64, 48, 32, 24, 16)  # tried in turn until the file fits


def _palette(picture: Image.Image, colours: int, keep: list[str]) -> Image.Image:
    """The board's inks and `keep`, exactly (a title or a shield covers few pixels beside a
    dense map, and would take the map's green), then the picture's own colours."""
    inks = [c for ink in (BG, INK, TXT, MUT, CAM, ACT, ROAD, *keep) for c in rgb(ink)]
    spread = picture.quantize(colours - len(inks) // 3, Image.Quantize.MEDIANCUT)
    palette = Image.new("P", (1, 1))
    palette.putpalette(inks + spread.getpalette()[: 3 * colours - len(inks)])
    return palette


def encode(
    picture: Image.Image, keep: list[str] = (), fewest: int = 16, most: int = 256, sample: int = 1
) -> bytes | None:
    """A palette PNG of at most MOST_BYTES, without any metadata, the same bytes for the same
    pixels: as many colours as fit, from `most` down to `fewest`; None when even those are too
    heavy. `sample` reads one pixel in so many, each way, to choose the colours: quicker."""
    seen = picture
    if sample > 1:
        seen = picture.resize((W // sample, H // sample), Image.Resampling.NEAREST)
    for colours in COLOURS:
        if colours > most or colours < fewest:
            continue
        palette = _palette(seen, colours, keep)
        flat = picture.quantize(palette=palette, dither=Image.Dither.NONE)
        out = io.BytesIO()
        flat.save(out, "PNG", optimize=True)
        if out.tell() <= MOST_BYTES:
            return out.getvalue()
    return None
