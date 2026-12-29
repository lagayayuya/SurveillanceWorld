"""The ways the map does not measure (rules/streets.yaml: a car park's aisles, a bus station's
lanes, a private road), where a camera films them, as places/<département>-lanes.json, and
<département>-lanes-prudent.json with that estimate: coloured as the others are, and counted in no
share, figure nor ranking (user decision, 2026-12-29). The tiles have none of them: left white in a
field, they read as not filmed.

They are the ways of a part's extract (`ways.parquet`) that are not among its segments
(`edges.parquet`), but those under the ground, under a roof, indoors or not built yet; each is cut
where the fields cut it, at the highest level reached, by the build's own code
(exposure.street_portions). France is built in parts that overlap: a camera's own part answers for
it (merge.camera_owners).

    {version, build_id, scale, n: […], id: […], areas: […], a: […],
     l: [[level, class, [camera, …], x, y, dx, dy, …], …]}

A file has the cameras of its département, by compact number: `n`, `id`, `areas` and `a` as in
places/streetless.json. `l`: the pieces they film, the weakest level first: the rank in CLASSES of
the width they are drawn with (tiles.street_classes), the ranks of the cameras that film some of
it, then its points, in 1/scale of a degree, each from the one before (the first from the first of
the piece before)."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import shapely

from lacarte_jeu.positions import id_steps, steps

VERSION = 1
SCALE = 100_000
# A line's points are kept this close to it, m.
SIMPLER = 2.0
# As web/src/streetwidth.ts has them.
CLASSES = ["other", "minor", "minor_service", "major", "link", "highway"]
# The ways no camera films: under the ground, under a roof, indoors.
UNSEEN = {
    "tunnel": ["yes", "building_passage", "culvert", "covered"],
    "covered": ["yes"],
    "indoor": ["yes"],
}
# By estimate shown, « Standard » then « Prudent ».
FILES = ("{}-lanes.json", "{}-lanes-prudent.json")
READ = ("ways.parquet", "edges.parquet", "bands.parquet")


@dataclass
class Lanes:
    """What was found: per estimate the cameras that film one, and per département where its file's
    pieces lie."""

    cameras: dict[int, set[str]] = field(default_factory=dict)
    boxes: dict[str, list[float]] = field(default_factory=dict)
    size: int = 0


def portions(part: Path, own: set[str] | None) -> Any:
    """The unmeasured ways' filmed pieces in this part, of the cameras `own` (None: all)."""
    import geopandas as gpd

    from lacarte import exposure, optics, tiles

    ways = gpd.read_parquet(
        part / "ways.parquet", columns=["way_id", "highway", "service", *UNSEEN, "geometry"]
    )
    measured = pd.read_parquet(part / "edges.parquet", columns=["way_id"]).way_id
    hidden = np.logical_or.reduce([ways[tag].isin(values) for tag, values in UNSEEN.items()])
    drawn = ways.highway.isin(exposure._rules()["drawn_highways"]["highways"])
    ways = ways[~hidden & drawn & ~ways.way_id.isin(measured) & ways.geom_type.eq("LineString")]
    fields = gpd.read_parquet(part / "bands.parquet")
    fields = fields[fields.band.isin(optics.shown_estimates())]
    if own is not None:
        fields = fields[fields.camera_id.isin(own)]
    met, _ = fields.sindex.query(ways.geometry, predicate="intersects")
    ways = ways.iloc[np.unique(met)].reset_index(drop=True).assign(edge_id=lambda w: w.way_id)
    if not len(ways):
        return None
    out = exposure.street_portions(ways, exposure.edge_band_pairs(ways, fields))
    return out.assign(c=tiles.street_classes(ways)[out.e.to_numpy()]) if len(out) else None


def write_lanes(
    build_dir: Path,
    build_id: str,
    out_dir: Path,
    parts: list[Path],
    communes: dict[str, list[str]],
    departement: dict[str, str],
) -> Lanes:
    """The files; `communes`: each commune's cameras, by id; `departement`: each commune's."""
    import geopandas as gpd

    from lacarte import apply, merge, optics, tiles

    places = out_dir / "places"
    places.mkdir(parents=True, exist_ok=True)
    for old in places.glob("*-lanes*.json"):
        old.unlink()
    found = Lanes({b: set() for b in optics.shown_estimates()})
    if not all((p / name).exists() for p in parts for name in READ):
        return found
    cams = gpd.read_parquet(build_dir / apply.CAMERAS)
    compact = tiles.compact_ids(cams.camera_id)
    there = set(cams.camera_id[cams.is_camera.astype(bool) & ~apply.gone(cams)])
    owners = build_dir / merge.CAMERA_OWNERS
    rank = pd.read_parquet(owners).set_index("camera_id")["rank"] if owners.exists() else None
    rows = []
    for i, part in enumerate(parts):
        own = there if rank is None else there & set(rank.index[rank.eq(i)])
        some = portions(part, own)
        if some is not None:
            rows.append(some)
    if not rows:
        return found
    every = pd.concat(rows, ignore_index=True)
    every["cameras"] = [[c.rsplit(":", 1)[0] for c in some] for some in every.cameras]
    for b, some in every.groupby("band").cameras:
        found.cameras[b] = set().union(*some)
    every["geometry"] = every.geometry.simplify(SIMPLER)
    every["near"] = every.hilbert_distance()
    every = every.to_crs("EPSG:4326").sort_values(["band", "level", "near"])
    commune = {c: code for code, ids in communes.items() for c in ids}
    # A piece is in the file of every département one of its cameras stands in.
    deps = every.cameras.map(
        lambda ids: sorted({departement[commune[c]] for c in ids if c in commune})
    )
    every = every.assign(dep=deps).explode("dep").dropna(subset="dep")
    for dep, some in every.groupby("dep"):
        found.boxes[dep] = [round(v, 3) for v in some.total_bounds.tolist()]
        for b, name in zip(found.cameras, FILES, strict=True):
            data = file_of(some[some.band == b], compact, commune)
            text = json.dumps(
                {"version": VERSION, "build_id": build_id, **data}, separators=(",", ":")
            )
            (places / name.format(dep)).write_text(text + "\n", encoding="utf-8")
            found.size += len(text) + 1
    return found


def file_of(pieces: Any, compact: dict[str, int], commune: dict[str, str]) -> dict[str, Any]:
    cameras = sorted(set().union(*pieces.cameras), key=compact.__getitem__)
    rank = {c: i for i, c in enumerate(cameras)}
    areas = sorted({commune[c] for c in cameras if c in commune})
    lines = []
    before = np.zeros(2, dtype=int)
    for p in pieces.itertuples(index=False):
        at = np.round(shapely.get_coordinates(p.geometry) * SCALE).astype(int)
        moves = np.diff(at, axis=0, prepend=[before])
        kept = moves.any(axis=1)
        kept[0] = True
        if kept.sum() < 2:
            continue
        before = at[0]
        ids = sorted(rank[c] for c in p.cameras)
        lines.append([p.level, CLASSES.index(p.c), ids, *moves[kept].ravel().tolist()])
    return {
        "scale": SCALE,
        "n": steps([compact[c] for c in cameras]),
        "id": id_steps(cameras),
        "areas": areas,
        "a": [areas.index(commune[c]) if c in commune else -1 for c in cameras],
        "l": lines,
    }
