"""The streets around a point, read from the site's own `streets.pmtiles`: what
`draw.camera` wants in `facts["streets"]`, for a caller that has no other source of them (the
server's database holds no street's shape). A file is read, nothing else is opened.

The tiles' `edges` layer (z14 to 16) is every street the map draws, `c` its width class; the
`portions` layer is what of them is filmed, `b` the estimate (pipeline/lacarte/tiles.py).
The vector tiles are decoded here: a few fields of their protobuf, no dependency more.
"""

from __future__ import annotations

import gzip
import math
from pathlib import Path

from pmtiles.reader import MmapSource, Reader

from lacarte_pages.draw_camera import view_metres

ZOOM = 16
STANDARD = 1


def _varint(data: bytes, i: int) -> tuple[int, int]:
    value = shift = 0
    while True:
        byte = data[i]
        i += 1
        value |= (byte & 0x7F) << shift
        if byte < 0x80:
            return value, i
        shift += 7


def _fields(data: bytes):
    """(number, value) of a protobuf message: an int, or the bytes of a length-delimited one."""
    i = 0
    while i < len(data):
        key, i = _varint(data, i)
        wire = key & 7
        if wire == 0:
            value, i = _varint(data, i)
        elif wire == 2:
            size, i = _varint(data, i)
            value, i = data[i : i + size], i + size
        elif wire in (1, 5):
            size = 8 if wire == 1 else 4
            value, i = data[i : i + size], i + size
        else:
            raise ValueError("not a vector tile")
        yield key >> 3, value


def _packed(data: bytes) -> list[int]:
    out, i = [], 0
    while i < len(data):
        value, i = _varint(data, i)
        out.append(value)
    return out


def _value(data: bytes):
    for number, value in _fields(data):
        if number == 1:
            return value.decode()
        if number in (4, 5):
            return value
        if number == 6:
            return (value >> 1) ^ -(value & 1)
        if number == 7:
            return bool(value)
    return None


def _lines(commands: list[int]) -> list[list[tuple[int, int]]]:
    lines, x, y, i = [], 0, 0, 0
    while i < len(commands):
        command, count = commands[i] & 7, commands[i] >> 3
        i += 1
        if command == 7:  # close: not a line's
            continue
        for _ in range(count):
            dx, dy = commands[i], commands[i + 1]
            x += (dx >> 1) ^ -(dx & 1)
            y += (dy >> 1) ^ -(dy & 1)
            i += 2
            if command == 1:
                lines.append([])
            lines[-1].append((x, y))
    return [line for line in lines if len(line) > 1]


def layers(tile: bytes, wanted=lambda name, props: True) -> dict[str, tuple[int, list]]:
    """{layer: (extent, [(properties, lines in tile units)])} of a decompressed tile's lines,
    of those `wanted` (their geometry alone is decoded)."""
    out = {}
    for number, layer in _fields(tile):
        if number != 3:
            continue
        name, extent, features, keys, values = "", 4096, [], [], []
        for field, value in _fields(layer):
            if field == 1:
                name = value.decode()
            elif field == 2:
                features.append(value)
            elif field == 3:
                keys.append(value.decode())
            elif field == 4:
                values.append(_value(value))
            elif field == 5:
                extent = value
        decoded = []
        for feature in features:
            tags, kind, geometry = b"", 0, b""
            for field, value in _fields(feature):
                if field == 2:
                    tags = value
                elif field == 3:
                    kind = value
                elif field == 4:
                    geometry = value
            if kind != 2:  # not a line
                continue
            tags = _packed(tags)
            props = {keys[k]: values[v] for k, v in zip(tags[::2], tags[1::2], strict=True)}
            if wanted(name, props):
                decoded.append((props, _lines(_packed(geometry))))
        out[name] = (extent, decoded)
    return out


def around(path: Path, lon: float, lat: float, reach_m: float | None = None) -> list[dict]:
    """The streets that the picture of a camera at (lon, lat) shows, its field reaching
    `reach_m`, as `draw.camera` takes them: features whose properties hold `c` (width class)
    and, for what is filmed, `filmed`."""
    metres = view_metres(reach_m)
    n = 2**ZOOM
    cx = (lon + 180) / 360 * n
    cy = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    reach = metres / (40_075_016.7 * math.cos(math.radians(lat)) / n)  # in tiles
    out: list[dict] = []
    with open(path, "rb") as f:
        reader = Reader(MmapSource(f))
        gzipped = reader.header()["tile_compression"].name == "GZIP"
        for tx in range(math.floor(cx - reach), math.floor(cx + reach) + 1):
            for ty in range(math.floor(cy - reach), math.floor(cy + reach) + 1):
                data = reader.get(ZOOM, tx, ty)
                if not data:
                    continue
                tile = layers(gzip.decompress(data) if gzipped else data, _wanted)
                for name in ("edges", "portions"):
                    extent, features = tile.get(name, (4096, []))
                    for props, lines in features:
                        properties = {"c": props.get("c"), "filmed": name == "portions"}
                        # The point's place in this tile's units, and the radius.
                        px, py = (cx - tx) * extent, (cy - ty) * extent
                        r = reach * extent
                        for line in lines:
                            xs, ys = zip(*line, strict=True)
                            if min(xs) > px + r or max(xs) < px - r:
                                continue
                            if min(ys) > py + r or max(ys) < py - r:
                                continue
                            out.append(_feature(line, extent, tx, ty, n, properties))
    return out


def _wanted(name: str, props: dict) -> bool:
    return name == "edges" or (name == "portions" and props.get("b") == STANDARD)


def _feature(line: list, extent: int, tx: int, ty: int, n: int, properties: dict) -> dict:
    coords = [
        (
            (tx + x / extent) / n * 360 - 180,
            math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (ty + y / extent) / n)))),
        )
        for x, y in line
    ]
    return {
        "type": "Feature",
        "geometry": {"type": "LineString", "coordinates": coords},
        "properties": properties,
    }
