"""The cameras that colour no street of the map, as places/streetless.json: from the streets' first
zoom to the cameras' own the map draws them as dots, else nothing says they are there (a field with
no street in it, a car park, a footpath beside a road).

A camera colours a street when a filmed portion of a street's axis (`street_portions`, what the
tiles draw from z11 to z14: tiles.merged_portions) names it, in the estimate chosen. France is
built in parts that overlap: a camera's own part answers for it (merge.camera_owners).

    {version, build_id, scale, always, n: […], id: […], x: […], y: […], areas: […], a: […]}

Those no estimate gives a street first (`always` of them), then those « Prudent » alone gives one:
within each, by compact number (`n`, the tiles'). `n`, `x`, `y` (1/scale of a degree, as
places/positions.json) are each less the one before, and so is `id` for an OSM node (« n123 »: a
whole number), the others written whole. `a`: the rank in `areas` of its commune (or municipal
arrondissement), -1 for none: an open commune shows its own dots, its neighbours keep their
colours. France: 4,242 cameras of 76,987, about 42 KB compressed."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from lacarte_jeu.positions import SCALE, steps

VERSION = 1
FILE = "streetless.json"


def colouring(part: Path, bands: list[int]) -> dict[int, set[str]]:
    """Per estimate, the cameras that colour an axis in this part's build."""
    import pyarrow.parquet as pq

    axis = pq.read_table(part / "edges.parquet", columns=["axis"])["axis"].to_numpy(
        zero_copy_only=False
    )
    table = pq.read_table(part / "street_portions.parquet", columns=["e", "band", "cameras"])
    portions = table.to_pandas()
    portions = portions[axis[portions.e.to_numpy()].astype(bool)]
    return {
        b: {c.rsplit(":", 1)[0] for some in portions.cameras[portions.band == b] for c in some}
        for b in bands
    }


def streetless(
    build_dir: Path, build_id: str, parts: list[Path], communes: dict[str, list[str]]
) -> dict[str, Any]:
    """`communes`: each commune's cameras, by id (tables.camera_index)."""
    import geopandas as gpd
    import pandas as pd

    from lacarte import apply, merge, optics, tiles

    cams = gpd.read_parquet(build_dir / apply.CAMERAS)
    compact = tiles.compact_ids(cams.camera_id)
    cams = cams[cams.is_camera.astype(bool) & ~apply.gone(cams)]
    owners = build_dir / merge.CAMERA_OWNERS
    rank = pd.read_parquet(owners).set_index("camera_id")["rank"] if owners.exists() else None
    bands = optics.shown_estimates()
    coloured: dict[int, set[str]] = {b: set() for b in bands}
    for i, part in enumerate(parts):
        for b, some in colouring(part, bands).items():
            coloured[b] |= some if rank is None else {c for c in some if rank.get(c) == i}
    # The first estimate shown is the narrower one: what it colours, the wider one does too.
    first, last = coloured[bands[0]], coloured[bands[-1]]
    none = cams[~cams.camera_id.isin(first)].to_crs("EPSG:4326")
    none = none.assign(n=[compact[c] for c in none.camera_id], some=none.camera_id.isin(last))
    none = none.sort_values(["some", "n"])
    ids: list[int | str] = []
    before = 0
    for c in none.camera_id:
        if c[0] == "n" and c[1:].isdigit():
            ids.append(int(c[1:]) - before)
            before = int(c[1:])
        else:
            ids.append(c)
    commune = {c: code for code, some in communes.items() for c in some}
    areas = sorted({commune[c] for c in none.camera_id if c in commune})
    rank_of = {code: i for i, code in enumerate(areas)}
    return {
        "version": VERSION,
        "build_id": build_id,
        "scale": SCALE,
        "always": int((~none.some).sum()),
        "n": steps([int(n) for n in none.n]),
        "id": ids,
        "x": steps([round(v * SCALE) for v in none.geometry.x]),
        "y": steps([round(v * SCALE) for v in none.geometry.y]),
        "areas": areas,
        "a": [rank_of[commune[c]] if c in commune else -1 for c in none.camera_id],
    }


def write_streetless(
    build_dir: Path,
    build_id: str,
    out_dir: Path,
    parts: list[Path],
    communes: dict[str, list[str]],
) -> int | None:
    """places/streetless.json; its size in bytes. None, and no file, when a part has no filmed
    portions to read."""
    path = out_dir / "places" / FILE
    needed = ("street_portions.parquet", "edges.parquet")
    if not all((p / name).exists() for p in parts for name in needed):
        path.unlink(missing_ok=True)
        return None
    path.parent.mkdir(parents=True, exist_ok=True)
    text = (
        json.dumps(streetless(build_dir, build_id, parts, communes), separators=(",", ":")) + "\n"
    )
    path.write_text(text, encoding="utf-8")
    return len(text)
