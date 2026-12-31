"""The picture of a commune (board 2.34), and of a département in the same grammar.

A `Scene` is all a picture shows, in the picture's own pixels: its name in the file system is
its digest (draw.py), and `render` draws it and reads nothing else but the fonts and the mark.

A commune: its fuchsia outline, its streets in grey, what is filmed of them in green (the
standard estimate, brighter with the level reached), its neighbours in the flat green of their
class, hatched without a camera. A département: its outline, its communes in their classes.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from functools import lru_cache

import numpy as np
from PIL import Image, ImageDraw

from lacarte_pages import draw_kit as kit
from lacarte_pages import draw_words as words

# Where the drawn place is fitted, clear of the column: (left, top, right, bottom).
FRAME = (590, 20, 1166, 610)

# Area classes: 0 no camera (hatched), 1 to 5 the share of streets filmed (the map's ramp,
# theme/go/tokens.css --map-ramp-*; its ground and hatching, board 2.34).
RAMP = ("#0f2a19", "#175230", "#1f7f45", "#2fb765", "#7dffa8")
EDGE = "#1d3a28"
HATCH_GROUND, HATCH_LINE = "#0b0a0e", "#1d1a24"
# Labels of the map canvas: the page, the classes 0..5, the edge between two areas.
_PAGE, _EDGE_LABEL = 0, 7

# Widths in px at the board's scale (its SVG's, at 1.17 px a unit), and the streets' classes.
ROAD_WIDTHS = {"wide": 6.1, "link": 4.0, "narrow": 2.35}
FILMED = ((8.0, 0.62), (8.5, 0.85), (8.9, 1.0))  # levels 1, 2, 3: width, opacity
OUTLINE_HALO, OUTLINE = 16.4, 7.0
AREA_EDGE, INNER_EDGE = 2.35, 1.0

# How much of the streets a picture shows, from all of them: a large town's small streets are a
# grey wash at its scale and weigh more than a picture may (draw_kit.MOST_BYTES), so the next
# detail is drawn when one does not fit. (The streets kept, the fewest colours accepted.)
DETAILS = (
    (("wide", "link", "narrow"), 48),
    (("wide", "link"), 32),
    ((), 16),
)
# Past this many small streets, the first detail is not tried.
MOST_SMALL_STREETS = 30_000

# The title's sizes and the most lines each may take: the board's 80, smaller for a long name.
TITLE_SIZES = ((80, 2), (64, 3), (52, 4), (44, 4))


@dataclass
class Scene:
    name: str
    count: int
    share: str  # « 21 », « 0,3 »: the text of the share of streets filmed
    blason: bytes | None = None
    # (class, ring), the largest first: an enclave is painted over what holds it.
    around: list[tuple[int, np.ndarray]] = field(default_factory=list)
    # (class, ring) of the communes inside a département.
    inside: list[tuple[int, np.ndarray]] = field(default_factory=list)
    # The place itself: (exterior, holes) of each of its parts.
    outline: list[tuple[np.ndarray, list[np.ndarray]]] = field(default_factory=list)
    roads: dict[str, list[np.ndarray]] = field(default_factory=dict)  # by ROAD_WIDTHS' keys
    filmed: dict[int, list[np.ndarray]] = field(default_factory=dict)  # by level
    widths: float = 1.0  # streets thicker on a small place, thinner on a large one

    def digest(self) -> str:
        """Of everything drawn, coordinates to a quarter of a pixel."""
        h = hashlib.sha256()

        def put(*values) -> None:
            h.update(repr(values).encode())

        def line(ring: np.ndarray) -> None:
            h.update(len(ring).to_bytes(4, "little"))
            h.update(np.round(ring * 4).astype(np.int32).tobytes())

        put(self.name, self.count, self.share, round(self.widths, 3))
        h.update(self.blason or b"-")
        for part in (self.around, self.inside):
            put(len(part))
            for cls, ring in part:
                put(cls)
                line(ring)
        put(len(self.outline))
        for exterior, holes in self.outline:
            line(exterior)
            put(len(holes))
            for hole in holes:
                line(hole)
        for lines in (self.roads, self.filmed):
            for key in sorted(lines):
                put(key, len(lines[key]))
                for one in lines[key]:
                    line(one)
        return h.hexdigest()


def count_text(n: int) -> str:
    return f"{n:,}".replace(",", "\u00a0")


# --- the map ---------------------------------------------------------------------------------


def _points(ring: np.ndarray) -> list[float]:
    """x0, y0, x1, y1… on the doubled canvas."""
    return (ring * kit.SUPER).ravel().tolist()


def _wide(px: float) -> int:
    return max(1, round(px * kit.SUPER))


def _stroke(draw: ImageDraw.ImageDraw, ring: np.ndarray, fill, width: int, cap: bool = True):
    """A line with round joins, and round caps unless `cap` is off. A thin one (most streets,
    thousands of them) has neither: nobody sees them."""
    points = _points(ring)
    if width <= 6:
        draw.line(points, fill=fill, width=width)
        return
    pairs = list(zip(points[::2], points[1::2], strict=True))
    draw.line(pairs, fill=fill, width=width, joint="curve")
    if cap:
        r = width / 2 - 0.5
        for x, y in (pairs[0], pairs[-1]):
            draw.ellipse((x - r, y - r, x + r, y + r), fill=fill)


@lru_cache(maxsize=1)
def _hatch() -> np.ndarray:
    """Where the « no camera » lines run: « / », every 7 units of the board, half of 2 wide."""
    w, h = kit.W * kit.SUPER, kit.H * kit.SUPER
    y, x = np.mgrid[0:h, 0:w]
    unit = 1.17436 * kit.SUPER
    return ((x + y) / np.sqrt(2)) % (7 * unit) < unit


def _ground(scene: Scene) -> Image.Image:
    """The areas in their classes, the place itself left to the page's ground."""
    size = (kit.W * kit.SUPER, kit.H * kit.SUPER)
    labels = Image.new("L", size, _PAGE)
    draw = ImageDraw.Draw(labels)

    def areas(rings, edge: float) -> None:
        for cls, ring in rings:
            points = _points(ring)
            draw.polygon(points, fill=cls + 1)
            draw.line(points, fill=_EDGE_LABEL, width=_wide(edge))

    areas(scene.around, AREA_EDGE)
    if not scene.inside:
        draw.bitmap((0, 0), _place(scene), fill=_PAGE)
    areas(scene.inside, INNER_EDGE)
    values = np.array(labels)
    colours = [kit.BG, HATCH_GROUND, *RAMP, EDGE]
    lut = np.array([kit.rgb(c) for c in colours], dtype=np.uint8)
    pixels = lut[values]
    pixels[(values == 1) & _hatch()] = kit.rgb(HATCH_LINE)
    return Image.fromarray(pixels)


def _place(scene: Scene) -> Image.Image:
    """The place's own surface, as a mask."""
    mask = Image.new("L", (kit.W * kit.SUPER, kit.H * kit.SUPER), 0)
    draw = ImageDraw.Draw(mask)
    for exterior, holes in scene.outline:
        draw.polygon(_points(exterior), fill=255)
        for hole in holes:
            draw.polygon(_points(hole), fill=0)
    return mask


def _streets(picture: Image.Image, scene: Scene, kinds: tuple[str, ...]) -> Image.Image:
    layer = picture.copy()
    draw = ImageDraw.Draw(layer)
    ink = kit.rgb(kit.ROAD)
    for kind in kinds:  # in one ink: the order shows nothing
        width = _wide(ROAD_WIDTHS[kind] * scene.widths)
        for one in scene.roads.get(kind, ()):
            _stroke(draw, one, ink, width, cap=kind != "narrow")
    for level, (base, opacity) in enumerate(FILMED, start=1):
        lines = scene.filmed.get(level)
        if not lines:
            continue
        mask = Image.new("L", layer.size, 0)
        over = ImageDraw.Draw(mask)
        width = _wide(base * scene.widths)
        for one in lines:
            _stroke(over, one, round(255 * opacity), width)
        layer.paste(Image.new("RGB", layer.size, kit.CAM), (0, 0), mask)
    return Image.composite(layer, picture, _place(scene))


def map_of(scene: Scene, kinds: tuple[str, ...]) -> Image.Image:
    picture = _ground(scene)
    if scene.roads or scene.filmed:
        picture = _streets(picture, scene, kinds)
    draw = ImageDraw.Draw(picture)
    for colour, base in ((kit.rgb(kit.BG), OUTLINE_HALO), (kit.rgb(kit.ACT), OUTLINE)):
        for exterior, holes in scene.outline:
            for ring in (exterior, *holes):
                _stroke(draw, ring, colour, _wide(base))
    return picture.reduce(kit.SUPER)


# --- the column ------------------------------------------------------------------------------


def _figure(figure: str, text: str) -> list[kit.Run]:
    """`.nb`: « 230 » large in green, its words after."""
    big = [kit.Run(figure, kit.Style(56, kit.CAM, 1.2))] if figure else []
    return [*big, kit.Run(f" {text}" if figure else text, kit.Style(40, kit.TXT, 1.2))]


def _figures(scene: Scene) -> list[list[kit.Run]]:
    if scene.count <= 0:
        return [_figure("", words.CAMERAS["none"])]
    kind = "one" if scene.count == 1 else "many"
    return [
        _figure(count_text(scene.count), words.CAMERAS[kind]),
        _figure(f"{scene.share}\u00a0%", words.STREETS),
    ]


def title_of(name: str, below: float) -> tuple[kit.Style, list[str]]:
    """The largest of TITLE_SIZES whose lines hold the name above the signature, `below` being
    the height the rest of the column takes."""
    text = kit.clean(name).upper()
    top = kit.TOP + kit.SHIELD_H + 22
    for size, most in TITLE_SIZES:
        style = kit.Style(size, kit.INK, 0.02 * size)
        lines = kit.wrap(text, style)
        if (
            len(lines) <= most
            and all(kit.width(line, style) <= kit.COLUMN for line in lines)
            and top + len(lines) * 0.9 * size + below <= kit.COLUMN_BOTTOM
        ):
            return style, lines
    return style, kit.clamp(lines, most, style)


def render(scene: Scene, kinds: tuple[str, ...] = DETAILS[0][0]) -> Image.Image:
    """The picture, with the streets of `kinds` in grey."""
    picture = map_of(scene, kinds)
    kit.veil(picture)
    shield = kit.shield(scene.blason, scene.name)
    picture.paste(shield, (kit.LEFT, kit.TOP), shield)
    draw = ImageDraw.Draw(picture)
    figures = _figures(scene)
    boxes = [kit.line_box(runs, 1.2) for runs in figures]
    style, lines = title_of(scene.name, 18 + sum(h for _, h in boxes))
    y = kit.TOP + kit.SHIELD_H + 22
    for line in lines:
        kit.write(draw, kit.LEFT, y + 0.825 * style.size, line, style)
        y += 0.9 * style.size
    y += 18
    for runs, (baseline, height) in zip(figures, boxes, strict=True):
        x = kit.LEFT
        for run in runs:
            x = kit.write(draw, x, y + baseline, run.text, run.style)
        y += height
    kit.signature(picture, words.APP, words.APP_GO)
    return kit.scanlines(picture)


def encoded(scene: Scene) -> bytes:
    """The picture's file: with all its streets when it fits, else with fewer."""
    details = DETAILS[1:] if len(scene.roads.get("narrow", ())) > MOST_SMALL_STREETS else DETAILS
    shield = kit.shield(scene.blason, scene.name).convert("RGB")
    # The shield's flat colours (its pixels, the frame): kept in the palette as they are.
    most = sorted(shield.getcolors(shield.width * shield.height), reverse=True)[:10]
    keep = [f"#{r:02x}{g:02x}{b:02x}" for _, (r, g, b) in most]
    for kinds, fewest in details:
        data = kit.encode(render(scene, kinds), keep, fewest)
        if data is not None:
            return data
    raise ValueError(f"{scene.name}: a picture of more than {kit.MOST_BYTES} bytes")
