"""Where each camera of the map stands, by its compact number (the `n` of the tiles, the rank in
tiles/cameras.json): places/positions.json, read by the filters below the street level, where the
tiles hold no camera. With tiles/cameras.json (who films, shape, flags, operator) it gives the
cameras a filter keeps in any view, exactly.

`x` and `y`: longitude and latitude in 1/SCALE of a degree (1.4 m on average from the true point,
less than a pixel up to z15), each the difference from the camera before; `skip`: the numbers of
the objects that are no camera (a guard), on no map; `gone`: the cameras verified gone. France:
about 310 KB compressed."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

VERSION = 1
SCALE = 20_000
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
    return {
        "version": VERSION,
        "build_id": build_id,
        "scale": SCALE,
        "x": steps([round(v * SCALE) for v in at.x]),
        "y": steps([round(v * SCALE) for v in at.y]),
        "skip": [int(n) for n in cams.n[~cams.is_camera.astype(bool)]],
        "gone": [int(n) for n in cams.n[apply.gone(cams) & cams.is_camera.astype(bool)]],
    }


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
