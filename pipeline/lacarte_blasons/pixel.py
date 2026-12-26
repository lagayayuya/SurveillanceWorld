"""A coat of arms pixelated into the shared shield: 22 points wide, at most 7 flat colours.

The canvas is 24 x 30 points: a 1-point frame (`F` below) around the shield (`S`), the
design's own shape, drawn here as data (its two halves differ by a point on rows 19-20 and
26-27, as drawn). The frame is not baked: its colour follows the light or dark mode, so the
interface tints it (FRAME_PATH); a render holds the shield's points only, transparent
elsewhere.

The steps, each a pure function:
1. `locate`: the shield's box in the source raster, by its alpha, else against the
   background colour read on the border;
2. `fit`: the box stretched onto the mask's 22 x 28 box, at SUPER points per cell, the
   source's outline peeled off (an eroded alpha), the cells outside the source's shape filled
   with the nearest colour inside it;
3. `palette`: the colours quantised at that resolution (median cut), near-identical ones
   merged (heraldic tinctures are flat: an anti-aliased edge is no colour of its own), at
   most MAX_COLOURS;
4. `vote`: each cell takes its most frequent colour, except that a cell where the field
   wins narrowly gives way to the charge it holds (a thin charge stays visible).
"""

from __future__ import annotations

import io
from collections import Counter

import numpy as np
from PIL import Image, ImageFilter

W, H = 24, 30
MAX_COLOURS = 7
SUPER = 8  # source points per cell, each way

MASK_ROWS = (
    "FFFFFFFFFFFFFFFFFFFFFFFF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FSSSSSSSSSSSSSSSSSSSSSSF",
    "FFSSSSSSSSSSSSSSSSSSSSSF",
    ".FSSSSSSSSSSSSSSSSSSSSFF",
    ".FSSSSSSSSSSSSSSSSSSSSF.",
    ".FFSSSSSSSSSSSSSSSSSSFF.",
    "..FFSSSSSSSSSSSSSSSSFF..",
    "...FFSSSSSSSSSSSSSSFF...",
    "....FFSSSSSSSSSSSSFF....",
    ".....FFSSSSSSSSSFFF.....",
    "......FFFSSSSSSFF.......",
    "........FFFSSFFF........",
    "..........FFFF..........",
)

SHIELD = np.array([[c == "S" for c in row] for row in MASK_ROWS])
FRAME = np.array([[c == "F" for c in row] for row in MASK_ROWS])
# The shield's box on the canvas: columns 1-22, rows 1-28.
X0, Y0 = 1, 1
SW, SH = 22, 28


def outline(mask: np.ndarray) -> str:
    """The SVG path (viewBox 0 0 24 30) around a mask whose rows are each one run: down its
    right edge, back up its left edge, in whole points."""
    rows = [(y, np.nonzero(r)[0]) for y, r in enumerate(mask) if r.any()]
    pts: list[tuple[int, int]] = []
    for y, xs in rows:
        pts += [(int(xs.max()) + 1, y), (int(xs.max()) + 1, y + 1)]
    for y, xs in reversed(rows):
        pts += [(int(xs.min()), y + 1), (int(xs.min()), y)]
    # Drop the points in the middle of a straight run.
    keep = [
        p
        for i, p in enumerate(pts)
        if not (
            (pts[i - 1][0] == p[0] == pts[(i + 1) % len(pts)][0])
            or (pts[i - 1][1] == p[1] == pts[(i + 1) % len(pts)][1])
        )
    ]
    return "M" + "L".join(f"{x} {y}" for x, y in keep) + "Z"


# The shield's shape, and the frame as a ring (fill-rule evenodd): the interface fills them
# with its own colours (the empty shield, the frame's tint).
SHIELD_PATH = outline(SHIELD)
FRAME_PATH = outline(SHIELD | FRAME) + outline(SHIELD)


def load(data: bytes) -> np.ndarray:
    """A source raster as float RGBA in [0, 1], any mode Pillow reads."""
    im = Image.open(io.BytesIO(data))
    im.load()
    return np.asarray(im.convert("RGBA"), dtype=np.float64) / 255.0


def _background(rgba: np.ndarray) -> np.ndarray:
    """Opaque points that are not the background: the border's most common colour."""
    rgb = rgba[..., :3]
    border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    q = np.round(border * 15).astype(int)
    keys, counts = np.unique(q, axis=0, return_counts=True)
    bg = keys[counts.argmax()] / 15
    return np.abs(rgb - bg).max(axis=2) > 0.12


def locate(rgba: np.ndarray) -> tuple[np.ndarray, tuple[int, int, int, int]]:
    """The shield's points (a boolean mask) and box (x0, y0, x1, y1, exclusive ends)."""
    alpha = rgba[..., 3]
    inside = alpha > 0.5
    if inside.mean() > 0.97:  # no transparency: read it against the background
        inside = _background(rgba)
    box = _box(inside)
    if box is None:
        h, w = alpha.shape
        return np.ones_like(inside), (0, 0, w, h)
    x0, y0, x1, y1 = box
    if inside[y0:y1, x0:x1].mean() < SHIELD_FILL:
        core = _main_blob(inside)
        if core is not None:
            return inside & core, _box(inside & core) or box
    return inside, box


# A bare shield fills most of its box (a French shield about 0.9); an achievement (crown,
# supporters, wreath, motto) much less: its shield is then looked for inside it.
SHIELD_FILL = 0.75


def _box(mask: np.ndarray) -> tuple[int, int, int, int] | None:
    ys, xs = np.nonzero(mask)
    if len(xs) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def _main_blob(inside: np.ndarray, small: int = 100) -> np.ndarray | None:
    """The shield inside an achievement: the shape opened on a copy `small` points wide
    (eroded then dilated by 15 points, else 9: a wreath's leaves, a motto's ribbon,
    supporters' limbs fall away), its largest connected part kept, the rows on its top
    narrower than its body dropped (a crown sitting on the chief), at full size."""
    h, w = inside.shape
    sh = max(1, round(h * small / w))
    im = Image.fromarray(np.uint8(inside) * 255, "L").resize((small, sh), Image.Resampling.NEAREST)
    area = (np.asarray(im) > 127).sum()
    blob = None
    for k in (15, 9):
        opened = im.filter(ImageFilter.MinFilter(k)).filter(ImageFilter.MaxFilter(k))
        blob = _largest_part(np.asarray(opened) > 127)
        if blob is not None and blob.sum() >= 0.1 * area:
            break
        blob = None
    if blob is None:
        return None
    widths = blob.sum(axis=1)
    top = int(np.argmax(widths >= 0.85 * widths.max()))
    blob[:top] = False
    grown = Image.fromarray(np.uint8(blob) * 255, "L").filter(ImageFilter.MaxFilter(3))
    return np.asarray(grown.resize((w, h), Image.Resampling.NEAREST)) > 127


def _largest_part(mask: np.ndarray) -> np.ndarray | None:
    """The largest 4-connected part of a small boolean mask."""
    seen = np.zeros_like(mask, dtype=bool)
    h, w = mask.shape
    best: list[tuple[int, int]] = []
    for y0, x0 in zip(*np.nonzero(mask), strict=True):
        if seen[y0, x0]:
            continue
        part, stack = [], [(int(y0), int(x0))]
        seen[y0, x0] = True
        while stack:
            y, x = stack.pop()
            part.append((y, x))
            for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    stack.append((ny, nx))
        if len(part) > len(best):
            best = part
    if not best:
        return None
    out = np.zeros_like(mask, dtype=bool)
    ys, xs = zip(*best, strict=True)
    out[list(ys), list(xs)] = True
    return out


def _erode(mask: np.ndarray, n: int) -> np.ndarray:
    out = mask.copy()
    for _ in range(n):
        m = out.copy()
        m[1:, :] &= out[:-1, :]
        m[:-1, :] &= out[1:, :]
        m[:, 1:] &= out[:, :-1]
        m[:, :-1] &= out[:, 1:]
        out = m
    return out


def fit(rgba: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The shield resampled to SW*SUPER x SH*SUPER: RGB and which points are inside it."""
    inside, (x0, y0, x1, y1) = locate(rgba)
    # Peel the outline off: a stroke of about 1.5 % of the width around the shape.
    peel = max(1, round((x1 - x0) * 0.015))
    core = _erode(inside, peel)
    if core[y0:y1, x0:x1].sum() < 0.3 * inside[y0:y1, x0:x1].sum():
        core = inside
    rgb = rgba[..., :3].copy()
    tw, th = SW * SUPER, SH * SUPER
    crop = Image.fromarray(np.uint8(np.round(rgb[y0:y1, x0:x1] * 255)), "RGB")
    m = Image.fromarray(np.uint8(core[y0:y1, x0:x1]) * 255, "L")
    # Nearest: no blend colour is invented between two tinctures.
    out = np.asarray(crop.resize((tw, th), Image.Resampling.NEAREST), dtype=np.float64) / 255
    ok = np.asarray(m.resize((tw, th), Image.Resampling.NEAREST)) > 127
    return out, ok


BOXES = 16  # median cut's first boxes
FINE_BOXES = 64  # for a source whose small charges the field's shades would swallow


def palette(
    pixels: np.ndarray, n: int = MAX_COLOURS, merge: float = 0.18, boxes: int = BOXES
) -> np.ndarray:
    """At most n flat colours (RGB in [0, 1]) for an (N, 3) array of points."""
    if len(pixels) == 0:
        return np.zeros((1, 3))
    im = Image.fromarray(np.uint8(np.round(pixels * 255)).reshape(1, -1, 3), "RGB")
    q = im.quantize(colors=boxes, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    pal = np.array(q.getpalette()[: boxes * 3], dtype=np.float64).reshape(-1, 3) / 255
    counts = np.bincount(np.asarray(q).ravel(), minlength=boxes)[: len(pal)]
    cols = [(int(c), pal[i]) for i, c in enumerate(counts) if c > 0]
    total = sum(c for c, _ in cols)
    # Merge into a more frequent colour, which keeps its own value, any colour near it or a
    # light tint or shade of it (the gloss and the shadow drawn over many Commons shields);
    # then drop what is under 0.4 % of the shield; then, while more than n remain, merge the
    # closest two.
    cols.sort(key=lambda t: -t[0])
    merged: list[list] = []
    for c, col in cols:
        for m in merged:
            if np.abs(m[1] - col).max() < merge or _tint_or_shade(col, m[1]):
                m[0] += c
                break
        else:
            merged.append([c, col])
    merged = [m for m in merged if m[0] >= 0.004 * total] or merged[:1]
    while len(merged) > n:
        best = None
        for i in range(len(merged)):
            for j in range(i + 1, len(merged)):
                d = np.abs(merged[i][1] - merged[j][1]).sum()
                if best is None or d < best[0]:
                    best = (d, i, j)
        _, i, j = best
        a, b = merged[i], merged[j]
        merged[i] = [a[0] + b[0], (a[1] * a[0] + b[1] * b[0]) / (a[0] + b[0])]
        del merged[j]
    return np.array([m[1] for m in merged])


def _tint_or_shade(c: np.ndarray, base: np.ndarray, most: float = 0.5, tol: float = 0.1) -> bool:
    """Whether c is base mixed with white (a tint) or with black (a shade) by at most `most`:
    the same tincture lit or shadowed, never another one (a pale base is no tint's base)."""
    if base.max() > 0.85 and base.min() > 0.6:  # argent or or: their tints are no other colour
        return False
    room = 1 - base
    t = float(np.mean((c - base)[room > 0.2] / room[room > 0.2])) if (room > 0.2).any() else -1
    if 0 < t <= most and np.abs(base + t * room - c).max() < tol:
        return True
    s = float(np.mean(1 - c[base > 0.2] / base[base > 0.2])) if (base > 0.2).any() else -1
    return 0 < s <= most and np.abs(base * (1 - s) - c).max() < tol


def _nearest(pixels: np.ndarray, pal: np.ndarray) -> np.ndarray:
    d = ((pixels[:, None, :] - pal[None, :, :]) ** 2).sum(axis=2)
    return d.argmin(axis=1)


def vote(
    idx: np.ndarray,
    ok: np.ndarray,
    field: int,
    give: float = 0.34,
    outline: frozenset = frozenset(),
) -> np.ndarray:
    """Each cell's colour index (-1 when nothing of the source falls in it). `outline`: the
    dark colours of a heavy outline, which gives way to the fill it surrounds."""
    out = np.full((SH, SW), -1, dtype=int)
    for cy in range(SH):
        for cx in range(SW):
            sl = (slice(cy * SUPER, (cy + 1) * SUPER), slice(cx * SUPER, (cx + 1) * SUPER))
            vals = idx[sl][ok[sl]]
            if len(vals) == 0:
                continue
            c = Counter(vals.tolist()).most_common()
            if outline:
                fill = [(k, v) for k, v in c if k != field and k not in outline]
                charge = sum(v for k, v in c if k != field)
                if charge >= give * len(vals) and sum(v for _, v in fill) >= 0.05 * len(vals):
                    out[cy, cx] = fill[0][0]
                    continue
            win = c[0][0]
            if win == field and len(c) > 1 and c[1][1] >= give * len(vals):
                win = c[1][0]
            out[cy, cx] = win
    return out


def _fill(cells: np.ndarray) -> np.ndarray:
    """Cells without a colour take their nearest coloured neighbour's (rows, then all)."""
    out = cells.copy()
    if (out < 0).all():
        return np.zeros_like(out)
    while (out < 0).any():
        prev = out.copy()
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            src = np.roll(prev, (dy, dx), axis=(0, 1))
            if dy == 1:
                src[0, :] = -1
            if dy == -1:
                src[-1, :] = -1
            if dx == 1:
                src[:, 0] = -1
            if dx == -1:
                src[:, -1] = -1
            take = (out < 0) & (src >= 0)
            out[take] = src[take]
    return out


def pixelate(rgba: np.ndarray, outlined: bool = False) -> np.ndarray:
    """The 24 x 30 RGBA render (uint8): the shield's points, transparent elsewhere."""
    rgb, ok = fit(rgba)
    pts = rgb[ok]
    pal = palette(pts, boxes=FINE_BOXES if outlined else BOXES)
    dark = frozenset(i for i, c in enumerate(pal) if outlined and c.max() < 0.45)
    idx = _nearest(rgb.reshape(-1, 3), pal).reshape(ok.shape)
    field = int(np.bincount(idx[ok].ravel(), minlength=len(pal)).argmax()) if len(pts) else 0
    cells = _fill(vote(idx, ok, field, outline=dark))
    pal8 = np.uint8(np.round(pal * 255))
    out = np.zeros((H, W, 4), dtype=np.uint8)
    shield = out[Y0 : Y0 + SH, X0 : X0 + SW]
    shield[..., :3] = pal8[cells]
    shield[..., 3] = 255
    out[~SHIELD] = 0
    return out


def png(render: np.ndarray) -> bytes:
    """Deterministic PNG bytes: an indexed palette when it fits, no metadata."""
    im = Image.fromarray(render, "RGBA")
    buf = io.BytesIO()
    im.save(buf, "PNG", optimize=True)
    return buf.getvalue()


# A shield on which fewer points than this stand out from its main colour says nothing.
STANDS_OUT, APART = 0.02, 80.0


def blank(render: np.ndarray) -> bool:
    """Whether a render is, as good as, one flat colour (RGB distance from the main one)."""
    points = render[SHIELD][:, :3].astype(np.float64)
    found, counts = np.unique(points, axis=0, return_counts=True)
    apart = np.sqrt(((points - found[counts.argmax()]) ** 2).sum(axis=1)) >= APART
    return bool(apart.mean() < STANDS_OUT)


def colours(render: np.ndarray) -> set[tuple[int, int, int]]:
    """The shield's distinct colours of a render."""
    sh = render[SHIELD]
    return {tuple(int(v) for v in p[:3]) for p in sh}
