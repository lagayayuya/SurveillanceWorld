"""The picture of one camera (board 2.35): its name, where it is, what it is, how far it sees,
who added it, beside its field drawn as the map draws it when the camera is open.

It draws what it is given and reads only the fonts and the sticker: no database, no network.
`facts`, a dict (every key but `name` and `position` may be absent or None):

- `name`: its drawn name (« Caméléon Bienveillant »);
- `position`: (longitude, latitude);
- `street`, `town`: « rue de Brest », « Lyon 2e »;
- `shape`: its kind (`dome`, `fixed`, `ptz`…); `owner`: its operator class (`public`,
  `private_outdoor`, `private_indoor`);
- `height_m`: only when surveyed; `reach_m`: the reach the sheet writes;
- `added_by`: the pseudonym, only when its author signs their cameras;
- `field`: GeoJSON features in longitude / latitude with `lv` 1 to 3 and `b` (the estimate), as
  `lacarte.api.live.shown_bands` gives them; the standard estimate is drawn;
- `streets`: the lines around, in longitude / latitude: GeoJSON geometries, or features whose
  properties may say `filmed` (by another camera) and `c` (the tiles' width class). What of
  them lies in this camera's field is drawn as its own.

A line without its fact is left out, and what follows moves up.
"""

from __future__ import annotations

import math
from functools import lru_cache

import numpy as np
import shapely
from PIL import Image, ImageDraw
from shapely.geometry import shape as geojson

from lacarte_pages import draw_kit as kit
from lacarte_pages import draw_words as words

STANDARD = 1
# The map panel: left of x = 528 the veil hides everything.
PANEL_X = 528
# Where the camera stands, and how far its farthest point is drawn from it (px).
CAMERA_AT = (832, 300)
FIELD_ROOM = 290
SCALE_RANGE = (1.4, 12.0)  # px a metre: a plate reader sees far, a doorbell near
ZOOM = 1.25  # the board's map, against the site's CSS pixels
STICKER = 70  # the open camera's (stickers.ts MAP_SELECTED, at ZOOM)

# theme/go/map.css, dark: each level's ground (--map-field-1…3) and the identify level's dots.
GROUNDS = ("#0b1e12", "#154b26", "#248f46")
ZONE_INK = "#a8ffc6"
OTHERS = "#175230"  # « dans le champ d'une autre » (--map-level-1's ramp)
# Each level's dots (stickers.ts GO_FIELD_DOTS): tile, radius, ((x, y, opacity)…), CSS px.
DOTS = (
    (16, 1.4, ((2, 2, 1.0), (10, 10, 1.0), (10, 2, 0.6), (2, 10, 0.6))),
    (8, 1.6, ((2, 2, 1.0), (6, 6, 1.0))),
    (8, 1.5, ((2, 2, 1.0), (6, 2, 1.0), (2, 6, 1.0), (6, 6, 1.0))),
)
# The outlines (layers.ts GO_ZONE_DASH): 3.5 px, a dot every 6, dashes of 9 every 6, solid.
OUTLINE = 3.5
DASHES = ((0.0, 6.0), (9.0, 6.0), None)
# Street widths by the tiles' class, px of the picture.
WIDTHS = {
    "highway": 18,
    "major": 16,
    "link": 14,
    "minor": 13,
    "minor_service": 10,
    "other": 7,
}
MOST_LINES = 4000  # streets drawn: far more than a panel of a few hundred metres holds


def _m(value: float) -> str:
    return f"{value:.1f}".removesuffix(".0").replace(".", ",")


# --- the column ------------------------------------------------------------------------------


def chips(facts: dict) -> list[str]:
    height = facts.get("height_m")
    return [
        text.upper()
        for text in (
            words.KINDS.get(facts.get("shape") or ""),
            words.OWNERS.get(facts.get("owner") or ""),
            words.HEIGHT.format(n=_m(float(height))) if height else None,
        )
        if text
    ]


def place_lines(facts: dict, style: kit.Style) -> list[str]:
    """« rue de Brest, Lyon 2e » in two lines at most; when that cuts it, the street is
    shortened and the town kept whole on its own line."""
    street, town = (kit.clean(facts.get(k) or "") for k in ("street", "town"))
    both = ", ".join(t for t in (street, town) if t)
    if not both:
        return []
    lines = kit.wrap(both, style)
    if len(lines) <= 2 and all(kit.width(line, style) <= kit.COLUMN for line in lines):
        return lines
    if street and town:
        return [kit.ellipsis(street, style), kit.ellipsis(town, style)]
    return kit.clamp(lines, 2, style)


class _Column:
    """Blocks under one another, their vertical margins collapsing as CSS does."""

    def __init__(self) -> None:
        self.blocks: list[tuple[float, float, float, object]] = []  # mt, height, mb, draw

    def add(self, mt: float, height: float, mb: float, draw) -> None:
        self.blocks.append((mt, height, mb, draw))

    def tops(self) -> list[float]:
        y, below, out = float(kit.TOP), 0.0, []
        for i, (mt, height, mb, _) in enumerate(self.blocks):
            y += max(below, mt) if i else mt
            out.append(y)
            y, below = y + height, mb
        return out

    def bottom(self) -> float:
        return self.tops()[-1] + self.blocks[-1][1] if self.blocks else kit.TOP

    def draw(self, draw: ImageDraw.ImageDraw) -> None:
        for y, (_, _, _, one) in zip(self.tops(), self.blocks, strict=True):
            one(draw, y)


def _lines(lines: list[str], style: kit.Style, baseline: float, step: float):
    def draw(d, y):
        for i, line in enumerate(lines):
            kit.write(d, kit.LEFT, y + i * step + baseline, line, style)

    return draw


def _runs(runs: list[kit.Run], baseline: float):
    def draw(d, y):
        x = kit.LEFT
        for run in runs:
            x = kit.write(d, x, y + baseline, run.text, run.style)

    return draw


def _chip_rows(texts: list[str], style: kit.Style) -> list[list[tuple[float, float, str]]]:
    """Rows of (x, width, text): `flex-wrap`, 10 px apart."""
    rows, x = [[]], 0.0
    for text in texts:
        text = kit.ellipsis(text, style, kit.COLUMN - 30)
        w = kit.width(text, style) + 30  # 14 px a side and the 1 px border
        if rows[-1] and x + w > kit.COLUMN:
            rows.append([])
            x = 0.0
        rows[-1].append((x, w, text))
        x += w + 10
    return rows


def _chips(rows, style: kit.Style):
    def draw(d, y):
        for i, row in enumerate(rows):
            top = y + i * 59
            for x, w, text in row:
                left = kit.LEFT + x
                box = (round(left), round(top), round(left + w) - 1, round(top) + 48)
                d.rectangle(box, outline=kit.MUT)
                kit.write(d, left + 15, top + 36.25, text, style)

    return draw


def column(facts: dict) -> _Column:
    """The board's `.tx`, the name as large as lets it all end above the signature."""
    name = kit.clean(facts.get("name") or "").upper()
    for size, most in ((64, 2), (52, 3), (44, 3)):
        title = kit.Style(size, kit.INK, 0.02 * size)
        lines = kit.wrap(name, title)
        fits = len(lines) <= most and all(kit.width(x, title) <= kit.COLUMN for x in lines)
        out = _Column()
        lines = lines if fits else kit.clamp(lines, most, title)
        out.add(0, len(lines) * 0.92 * size, 14, _lines(lines, title, 0.835 * size, 0.92 * size))
        style = kit.Style(40, kit.INK)
        rows = place_lines(facts, style)
        if rows:
            out.add(0, 40 * len(rows), 0, _lines(rows, style, 35, 40))
        texts = chips(facts)
        if texts:
            style = kit.Style(30, kit.TXT, 0.9)
            rows = _chip_rows(texts, style)
            out.add(26, len(rows) * 59 - 10, 24, _chips(rows, style))
        if facts.get("reach_m"):
            runs = [
                kit.Run(f"{words.REACH} ", kit.Style(34, kit.TXT, 1.02)),
                kit.Run(f"{round(facts['reach_m'])} m", kit.Style(34, kit.CAM, 1.02)),
            ]
            out.add(12, 37.4, 0, _runs(runs, 31.45))
        by = kit.clean(facts.get("added_by") or "")
        if by:
            lead = kit.Run(f"{words.ADDED_BY} ", kit.Style(34, kit.MUT))
            who = kit.Style(34, kit.INK)
            by = kit.ellipsis(by, who, kit.COLUMN - kit.width(lead.text, lead.style))
            out.add(12, 37.4, 0, _runs([lead, kit.Run(by, who)], 31.45))
        if fits and out.bottom() <= kit.COLUMN_BOTTOM:
            break
    return out


# --- the map ---------------------------------------------------------------------------------


class _Local:
    """Longitude / latitude to the panel's doubled pixels, the camera at CAMERA_AT."""

    def __init__(self, lon: float, lat: float):
        self.origin = np.array([lon, lat])
        self.metres = np.array([111_320 * math.cos(math.radians(lat)), 110_574.0])
        self.scale = 1.0

    def to_metres(self, geometry):
        return shapely.transform(geometry, lambda c: (c - self.origin) * self.metres)

    def pixels(self, coords: np.ndarray) -> np.ndarray:
        x = (CAMERA_AT[0] - PANEL_X) + coords[:, 0] * self.scale
        y = CAMERA_AT[1] - coords[:, 1] * self.scale
        return np.column_stack([x, y]) * kit.SUPER


def _bands(facts: dict, local: _Local) -> dict[int, object]:
    """The field's surface at each level, in metres from the camera."""
    features = facts.get("field") or []
    estimates = {f["properties"].get("b", STANDARD) for f in features}
    chosen = STANDARD if STANDARD in estimates or not estimates else min(estimates)
    parts: dict[int, list] = {}
    for f in features:
        if f["properties"].get("b", STANDARD) == chosen:
            geometry = shapely.make_valid(geojson(f["geometry"]))
            parts.setdefault(int(f["properties"]["lv"]), []).append(local.to_metres(geometry))
    return {lv: shapely.union_all(parts[lv]) for lv in sorted(parts) if 1 <= lv <= 3}


def view_metres(reach_m: float | None) -> float:
    """How far from a camera its picture shows, its field reaching `reach_m` at most: what the
    streets around must cover."""
    scale = float(np.clip(FIELD_ROOM / (reach_m or 40), *SCALE_RANGE))
    across = max(CAMERA_AT[0] - PANEL_X, kit.W - CAMERA_AT[0])
    down = max(CAMERA_AT[1], kit.H - CAMERA_AT[1])
    return 1.1 * math.hypot(across, down) / scale


def _scale(facts: dict, bands: dict) -> float:
    if bands:
        coords = np.concatenate([shapely.get_coordinates(g) for g in bands.values()])
        far = float(np.hypot(*coords.T).max()) if len(coords) else 0.0
    else:
        far = 0.0
    far = far or float(facts.get("reach_m") or 40)
    return float(np.clip(FIELD_ROOM / far, *SCALE_RANGE))  # view_metres follows it


def _raw_lines(facts: dict):
    """(coordinates, width in px, filmed by another camera) of each line given."""
    for item in facts.get("streets") or []:
        geometry, props = item, {}
        if item.get("type") == "Feature":
            geometry, props = item["geometry"], item.get("properties") or {}
        parts = geometry["coordinates"]
        if geometry["type"] == "LineString":
            parts = [parts]
        elif geometry["type"] != "MultiLineString":
            continue
        width = WIDTHS.get(props.get("c"), WIDTHS["minor"])
        for part in parts:
            if len(part) > 1:
                yield part, width, bool(props.get("filmed"))


def _streets(facts: dict, local: _Local, window) -> list[tuple[np.ndarray, int, bool]]:
    """(line in metres, width in px, filmed by another camera), those that show."""
    given = list(_raw_lines(facts))
    if not given:
        return []
    sizes = np.array([len(part) for part, _, _ in given])
    starts = np.concatenate([[0], np.cumsum(sizes)[:-1]])
    coords = np.array([point[:2] for part, _, _ in given for point in part], dtype=float)
    coords = (coords - local.origin) * local.metres
    low = np.minimum.reduceat(coords, starts)
    high = np.maximum.reduceat(coords, starts)
    shows = np.all((low <= window[1]) & (high >= window[0]), axis=1)
    return [
        (coords[starts[i] : starts[i] + sizes[i]], given[i][1], given[i][2])
        for i in np.flatnonzero(shows)[:MOST_LINES].tolist()
    ]


def _line_parts(geometry) -> list[np.ndarray]:
    return [
        shapely.get_coordinates(p)
        for p in shapely.get_parts(geometry)
        if p.geom_type in ("LineString", "LinearRing") and not p.is_empty
    ]


def _stroke(draw, points: np.ndarray, fill, width: float) -> None:
    """A line with round joins and caps, on the doubled canvas."""
    w = max(1, round(width * kit.SUPER))
    flat = list(map(tuple, points.tolist()))
    draw.line(flat, fill=fill, width=w, joint="curve")
    r = w / 2 - 0.5
    for x, y in (flat[0], flat[-1]):
        draw.ellipse((x - r, y - r, x + r, y + r), fill=fill)


def _dashed(draw, points: np.ndarray, level: int) -> None:
    """A ring's outline, dotted, dashed or solid."""
    width = OUTLINE * ZOOM
    dash = DASHES[level - 1]
    if dash is None:
        _stroke(draw, points, kit.rgb(kit.CAM), width)
        return
    on, off = (d * ZOOM * kit.SUPER for d in dash)
    steps = np.hypot(*np.diff(points, axis=0).T)
    along = np.concatenate([[0], np.cumsum(steps)])
    total = along[-1]
    if total <= 0:
        return
    at = lambda s: np.column_stack(  # noqa: E731
        [np.interp(s, along, points[:, 0]), np.interp(s, along, points[:, 1])]
    )
    # A whole number of periods, so that the ring closes on itself.
    period = total / max(1, round(total / (on + off)))
    starts = np.arange(0, total - period / 2, period)
    if on == 0:
        r = width * kit.SUPER / 2
        for x, y in at(starts).tolist():
            draw.ellipse((x - r, y - r, x + r, y + r), fill=kit.rgb(kit.CAM))
        return
    for start in starts.tolist():
        end = min(start + on, total)
        inside = along[(along > start) & (along < end)]
        piece = at(np.concatenate([[start], inside, [end]]))
        draw.line(
            list(map(tuple, piece.tolist())),
            fill=kit.rgb(kit.CAM),
            width=round(width * kit.SUPER),
            joint="curve",
        )


@lru_cache(maxsize=3)
def _tile(level: int) -> Image.Image:
    """One repeat of a level's pattern, on the doubled canvas."""
    side, radius, dots = DOTS[level - 1]
    k = ZOOM * kit.SUPER
    size = round(side * k)
    big = 4  # its dots' edges
    tile = Image.new("RGB", (size * big, size * big), GROUNDS[level - 1])
    draw = ImageDraw.Draw(tile, "RGBA")
    ink = kit.rgb(ZONE_INK if level == 3 else kit.CAM)
    for x, y, opacity in dots:
        cx, cy, r = x * k * big, y * k * big, radius * k * big
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(*ink, round(255 * opacity)))
    return tile.reduce(big)


def _fill(canvas: Image.Image, geometry, local: _Local, level: int) -> None:
    mask = Image.new("L", canvas.size, 0)
    draw = ImageDraw.Draw(mask)
    for part in shapely.get_parts(geometry):
        if part.geom_type != "Polygon" or part.is_empty:
            continue
        draw.polygon(local.pixels(shapely.get_coordinates(part.exterior)).ravel().tolist(), 255)
        for hole in part.interiors:
            draw.polygon(local.pixels(shapely.get_coordinates(hole)).ravel().tolist(), 0)
    box = mask.getbbox()
    if box is None:
        return
    tile = _tile(level)
    side = tile.width
    x0, y0 = box[0] // side * side, box[1] // side * side
    pattern = Image.new("RGB", (box[2] - x0, box[3] - y0))
    for x in range(0, pattern.width, side):
        for y in range(0, pattern.height, side):
            pattern.paste(tile, (x, y))
    canvas.paste(pattern, (x0, y0), mask.crop((x0, y0, box[2], box[3])))


def map_of(facts: dict) -> Image.Image:
    """The panel right of x = PANEL_X."""
    local = _Local(*facts["position"])
    bands = _bands(facts, local)
    local.scale = _scale(facts, bands)
    size = ((kit.W - PANEL_X) * kit.SUPER, kit.H * kit.SUPER)
    canvas = Image.new("RGB", size, kit.BG)
    draw = ImageDraw.Draw(canvas)
    margin = 30
    window = (
        (np.array([PANEL_X, kit.H]) - CAMERA_AT - [margin, -margin]) * [1, -1] / local.scale,
        (np.array([kit.W, 0]) - CAMERA_AT + [margin, -margin]) * [1, -1] / local.scale,
    )
    streets = _streets(facts, local, window)

    def paint(coords: np.ndarray, width: float, colour: str) -> None:
        _stroke(draw, local.pixels(coords), kit.rgb(colour), width)

    for line, width, _ in streets:
        paint(line, width, kit.ROAD)
    for level, geometry in bands.items():
        _fill(canvas, geometry, local, level)
        for part in shapely.get_parts(geometry):
            if part.geom_type == "Polygon" and not part.is_empty:
                for ring in (part.exterior, *part.interiors):
                    _dashed(draw, local.pixels(shapely.get_coordinates(ring)), level)
    for line, width, filmed in streets:
        if filmed:
            paint(line, width, OTHERS)
    if bands and streets:
        mine = shapely.union_all(list(bands.values()))
        shapely.prepare(mine)
        lines = shapely.linestrings(
            np.concatenate([line for line, _, _ in streets]),
            indices=np.repeat(np.arange(len(streets)), [len(line) for line, _, _ in streets]),
        )
        hit = np.flatnonzero(shapely.intersects(mine, lines))
        for i, cut in zip(hit.tolist(), shapely.intersection(lines[hit], mine), strict=True):
            for coords in _line_parts(cut):
                paint(coords, streets[i][1], kit.CAM)
    return canvas.reduce(kit.SUPER)


@lru_cache(maxsize=16)
def _sticker(kind: str) -> Image.Image:
    path = kit.STICKERS / f"{kind}.png"
    if not path.is_file():
        path = kit.STICKERS / "unknown.png"
    return Image.open(path).convert("RGBA").resize((STICKER, STICKER), Image.Resampling.LANCZOS)


def render(facts: dict) -> Image.Image:
    picture = Image.new("RGB", (kit.W, kit.H), kit.BG)
    picture.paste(map_of(facts), (PANEL_X, 0))
    sticker = _sticker(facts.get("shape") or "unknown")
    at = (CAMERA_AT[0] - STICKER // 2, CAMERA_AT[1] - STICKER // 2)
    picture.paste(sticker, at, sticker)
    kit.veil(picture)
    column(facts).draw(ImageDraw.Draw(picture))
    kit.signature(picture, words.APP, words.APP_GO)
    return kit.scanlines(picture)


def encoded(facts: dict) -> bytes:
    """The picture's file: without the streets around if, against all odds, they make it too
    heavy."""
    for one in (facts, {**facts, "streets": []}):
        # On the server, 300 ms at most: few tries, the colours chosen from a quarter.
        data = kit.encode(render(one), most=96, sample=2)
        if data is not None:
            return data
    raise ValueError(f"a camera's picture of more than {kit.MOST_BYTES} bytes")
