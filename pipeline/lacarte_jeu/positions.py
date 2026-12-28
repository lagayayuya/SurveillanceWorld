"""Where each camera of the map stands, by its compact number (the `n` of the tiles, the rank in
tiles/cameras.json): places/positions.json, read by the filters below the street level, where the
tiles hold no camera. With tiles/cameras.json (who films, shape, flags, operator) it gives the
cameras a filter keeps in any view, exactly.

`x` and `y`: longitude and latitude in 1/SCALE of a degree (1.4 m on average from the true point,
less than a pixel up to z15), each the difference from the camera before; `skip`: the numbers of
the objects that are no camera (a guard), on no map; `gone`: the cameras verified gone.

`shared` and `id`: the cameras whose place, so rounded, is another's too, by number and by id (each
less the one before, id_steps). What the site says of a camera since the build (deleted, moved:
GET /api/live) names it by its id and its true place; the page has its number from the place, and
from these ids where the place names several. France: 12,172 of 76,987, about 345 KB compressed
with them."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

VERSION = 1
SCALE = 20_000
# A place this near the middle of two steps may be rounded either way by its reader, whose
# degrees have 7 decimals (cameratable.ts numberOf looks half as far).
EDGE = 0.02
FILE = "positions.json"


def positions(build_dir: Path, build_id: str) -> dict[str, Any]:
    import geopandas as gpd

    from lacarte import apply, tiles
    from lacarte.camerafilters import OP_CODE

    cams = gpd.read_parquet(build_dir / apply.CAMERAS)
    compact = tiles.compact_ids(cams.camera_id)
    cams = cams.assign(n=[compact[c] for c in cams.camera_id]).sort_values("n")
    check_numbers(
        json.loads((build_dir / "tiles" / "cameras.json").read_text()),
        list(cams.kind),
        [OP_CODE[c] for c in cams.operator_class],
    )
    at = cams.to_crs("EPSG:4326").geometry
    doubles = shared(list(zip(at.x, at.y, strict=True)), list(cams.is_camera.astype(bool)))
    ids = list(cams.camera_id)
    return {
        "version": VERSION,
        "build_id": build_id,
        "scale": SCALE,
        "x": steps([round(v * SCALE) for v in at.x]),
        "y": steps([round(v * SCALE) for v in at.y]),
        "skip": [int(n) for n in cams.n[~cams.is_camera.astype(bool)]],
        "gone": [int(n) for n in cams.n[apply.gone(cams) & cams.is_camera.astype(bool)]],
        "shared": steps(doubles),
        "id": id_steps([ids[n] for n in doubles]),
    }


def shared(at: list[tuple[float, float]], cameras: list[bool]) -> list[int]:
    """The ranks of the cameras that stand on another's place, or may be read there."""
    on: dict[tuple[int, int], list[int]] = {}
    for i, (x, y) in enumerate(at):
        if cameras[i]:
            for px in {round(x * SCALE - EDGE), round(x * SCALE + EDGE)}:
                for py in {round(y * SCALE - EDGE), round(y * SCALE + EDGE)}:
                    on.setdefault((px, py), []).append(i)
    return sorted({i for some in on.values() if len(some) > 1 for i in some})


def id_steps(ids: list[str]) -> list[int | str]:
    """Camera ids: an OSM node's number less the node's before (« n123 »), the others whole."""
    out: list[int | str] = []
    before = 0
    for c in ids:
        if c[0] == "n" and c[1:].isdigit():
            out.append(int(c[1:]) - before)
            before = int(c[1:])
        else:
            out.append(c)
    return out


def steps(values: list[int]) -> list[int]:
    """Each value less the one before (the first as it is)."""
    return [v - u for u, v in zip([0, *values], values, strict=False)]


def check_numbers(table: dict, kinds: list[str], ops: list[str]) -> None:
    """The numbers are the tiles': the camera of each rank has the shape and the operator's class
    tiles/cameras.json gives that rank."""
    mine = list(zip(kinds, ops, strict=True))
    theirs = [
        (table["kinds"][k], table["ops"][o]) for k, o in zip(table["k"], table["o"], strict=True)
    ]
    if mine != theirs:
        first = next(
            (n for n, (a, b) in enumerate(zip(mine, theirs, strict=False)) if a != b), len(mine)
        )
        raise ValueError(
            f"positions: {len(mine)} cameras, the tiles' {len(theirs)}; they differ at {first}"
        )


def write_positions(build_dir: Path, build_id: str, out_dir: Path) -> int:
    """places/positions.json; its size in bytes."""
    d = out_dir / "places"
    d.mkdir(parents=True, exist_ok=True)
    text = json.dumps(positions(build_dir, build_id), separators=(",", ":")) + "\n"
    (d / FILE).write_text(text, encoding="utf-8")
    return len(text)
