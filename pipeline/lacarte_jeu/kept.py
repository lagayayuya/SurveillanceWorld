"""What a device keeps of a commune to open it without network (web/src/offline/), and what it
weighs, said before anything is downloaded: `kept_kb` of each commune of
jeu/places/<département>.json, in thousands of bytes.

A commune kept is the tiles its frame crosses, by archive and zoom (ZOOMS, which
web/src/offline/cover.ts repeats: tests/fixtures/kept-cover.json holds both to the same tiles),
the small files of its département and of the game, and its cameras' sheets.

The zooms were measured (2026-12-28, France's build). The basemap to 14, enlarged beyond: every
street is there (0 % of their length missing in Bernay, 1.3 % in Montreuil, 2.3 % in Lyon), a
fifth to a third of the service ways is not (20, 32 and 31 %: car parks' lanes and drives, which
the streets' own tiles leave out too). Its zoom 15 would cost 0.5, 1.7 and 4.9 MB more, of which
two thirds to four fifths are buildings, which the light map never draws. The streets to 15,
enlarged beyond: only the pavements and crossings drawn by themselves from 16 lose their colour
(0.05, 0.6 and 5.1 MB less)."""

from __future__ import annotations

import gzip
import math
from collections.abc import Iterable, Iterator
from pathlib import Path

from lacarte_jeu import lanes

ZOOMS = {"basemap": (10, 14), "streets": (11, 15), "detail": (15, 15), "admin": (10, 11)}
# A camera's sheet, compressed as it travels (GET /api/area/kept: 76 to 81 bytes in Montreuil,
# Lyon and Paris; more where they are few).
SHEET_BYTES = 80
# The files every commune's copy holds, beside its département's.
FILES = ("tables.json", "places/border.json", "places/streetless.json")
# Its coat of arms (less than 500 bytes) and the list of those there are.
BLASON_BYTES = 8_300

# Its département's ways the map does not measure.
LANES = lanes.FILES

Frame = tuple[float, float, float, float]
Tiles = dict[tuple[int, int, int], tuple[int, int]]


def tile_of(lng: float, lat: float, z: int) -> tuple[int, int]:
    n = 1 << z
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2
    return math.floor((lng + 180) / 360 * n), math.floor(y * n)


def cover(frame: Frame, z: int) -> Iterator[tuple[int, int, int]]:
    """The tiles of zoom `z` that a frame (west, south, east, north) crosses."""
    west, south, east, north = frame
    x0, y0 = tile_of(west, north, z)
    x1, y1 = tile_of(east, south, z)
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            yield z, x, y


def tiles_of(path: Path, zmin: int, zmax: int) -> Tiles:
    """(z, x, y) -> (offset, length) of an archive's tiles between two zooms, from its
    directories alone."""
    from pmtiles.reader import MmapSource
    from pmtiles.tile import deserialize_directory, deserialize_header, tileid_to_zxy, zxy_to_tileid

    first, last = zxy_to_tileid(zmin, 0, 0), zxy_to_tileid(zmax + 1, 0, 0)
    out: Tiles = {}
    with path.open("rb") as f:
        get = MmapSource(f)
        header = deserialize_header(get(0, 127))
        todo = [(header["root_offset"], header["root_length"])]
        while todo:
            entries = deserialize_directory(get(*todo.pop()))
            for i, e in enumerate(entries):
                end = entries[i + 1].tile_id if i + 1 < len(entries) else last
                if e.tile_id >= last or (e.run_length == 0 and end <= first):
                    continue
                if e.run_length == 0:
                    todo.append((header["leaf_directory_offset"] + e.offset, e.length))
                    continue
                for tile in range(max(e.tile_id, first), min(e.tile_id + e.run_length, last)):
                    out[tileid_to_zxy(tile)] = (e.offset, e.length)
    return out


def archives(tiles_dir: Path, basemap: Path) -> dict[str, Tiles]:
    paths = {"basemap": basemap, **{k: tiles_dir / f"{k}.pmtiles" for k in ZOOMS if k != "basemap"}}
    return {k: tiles_of(paths[k], *ZOOMS[k]) for k in ZOOMS}


def tile_bytes(held: dict[str, Tiles], frame: Frame) -> int:
    """The bytes of the tiles a frame crosses, one the archive stores once counted once."""
    total = 0
    for name, (zmin, zmax) in ZOOMS.items():
        found = {held[name].get(t) for z in range(zmin, zmax + 1) for t in cover(frame, z)}
        total += sum(length for _, length in found - {None})
    return total


def frame_of(code: str, communes: dict[str, dict]) -> Frame | None:
    """A commune's frame; a city's, its arrondissements' together."""
    if frame := communes[code].get("frame"):
        return tuple(frame)
    parts = [c["frame"] for c in communes.values() if c.get("parent") == code and c.get("frame")]
    if not parts:
        return None
    return (min(f[0] for f in parts), min(f[1] for f in parts),
            max(f[2] for f in parts), max(f[3] for f in parts))  # fmt: skip


def packed(texts: Iterable[bytes]) -> int:
    return sum(len(gzip.compress(t, 6)) for t in texts)


def weigh(places: dict[str, dict], held: dict[str, Tiles], jeu: Path) -> int:
    """Writes `kept_kb` into each commune the map draws; how many got one."""
    import json

    shared = BLASON_BYTES + packed(
        (jeu / name).read_bytes() for name in FILES if (jeu / name).exists()
    )
    n = 0
    for dep, place in places.items():
        beside = [f for f in (jeu / "places" / name.format(dep) for name in LANES) if f.exists()]
        own = packed(f.read_bytes() for f in beside)
        own += packed([json.dumps(place, ensure_ascii=False, separators=(",", ":")).encode()])
        communes = place["communes"]
        for code, c in communes.items():
            frame = frame_of(code, communes)
            if frame is None:
                continue
            total = tile_bytes(held, frame) + shared + own + SHEET_BYTES * (c["cameras"] or 0)
            c["kept_kb"] = math.ceil(total / 1000)
            n += 1
    return n


def basemap_of(region: str, root: Path) -> Path | None:
    """The region's basemap as the site is given it (web/scripts/fetch-assets.sh)."""
    for path in (root / "data" / "basemap" / f"{region}.pmtiles",
                 root / "tests" / "fixtures" / f"{region}-basemap.pmtiles"):  # fmt: skip
        if path.exists():
            return path
    return None
