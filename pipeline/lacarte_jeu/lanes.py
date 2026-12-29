"""The ways the map does not measure (rules/streets.yaml: a car park's aisles, a bus station's
lanes, a private road), where a camera films them, as places/<département>-lanes.json, and
<département>-lanes-prudent.json with that estimate: coloured as the others are, and counted in no
share, figure nor ranking (user decision, 2026-12-29). The tiles have none of them: left white in a
field, they read as not filmed.

They are the ways of a part's extract (`ways.parquet`) that are not among its segments
(`edges.parquet`), but those under the ground, under a roof, indoors or not built yet; each is cut
wherever a camera starts or stops filming it, or films it better: with one camera kept, or one
open, what is coloured is what that camera films. France is built in parts that overlap: a
camera's own part answers for it (merge.camera_owners).

    {version, build_id, scale, n: […], id: […], areas: […], a: […],
     l: [[class, [camera, …], x, y, dx, dy, …], …]}

A file has the cameras of its département, by compact number: `n`, `id`, `areas` and `a` as in
places/streetless.json. `l`: the pieces they film, those of a way one after the other: the rank in
CLASSES of the width they are drawn with (tiles.street_classes); the cameras that film all of it,
each 4 × its rank + the level it reaches there (1 to 3); then its points, in 1/scale of a degree,
each from the one before (the first from the last of the piece before)."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import shapely

from lacarte_jeu.positions import id_steps, steps

VERSION = 2
SCALE = 100_000
# A line's points are kept this close to it, m.
SIMPLER = 2.0
# Two cameras that start or stop filming a way this close to each other do so together, m.
TOGETHER = 1.0
LEVELS = {"detection": 1, "recognition": 2, "identification": 3}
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
    """The unmeasured ways' filmed pieces in this part, of the cameras `own` (None: all): `band`,
    `cameras` ({camera: its level there}), `c` (the width class), `way` and `at`, their order."""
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
    fields = fields[fields.band.isin(optics.shown_estimates()) & fields.level.isin(LEVELS)]
    if own is not None:
        fields = fields[fields.camera_id.isin(own)]
    met, _ = fields.sindex.query(ways.geometry, predicate="intersects")
    ways = ways.iloc[np.unique(met)].reset_index(drop=True)
    if not len(ways):
        return None
    pairs = exposure.edge_band_pairs(ways, fields)
    lines = ways.geometry.values
    e, lo, hi, owner = exposure.part_intervals(lines, pairs.e.to_numpy(), pairs.piece.to_list())
    filmed = pd.DataFrame({
        "e": e, "lo": lo, "hi": hi, "cam": pairs.cam.to_numpy()[owner],
        "band": pairs.band.to_numpy()[owner],
        "level": pairs.level.map(LEVELS).to_numpy()[owner],
    })  # fmt: skip
    filmed = filmed[filmed.hi - filmed.lo >= exposure.PORTION_MIN_M]
    rows = [
        (band, e, a, b, cameras, shapely.ops.substring(lines[e], a, b))
        for (band, e), some in filmed.groupby(["band", "e"])
        for a, b, cameras in cut(some)
    ]
    if not rows:
        return None
    out = gpd.GeoDataFrame(
        rows, columns=["band", "e", "at", "to", "cameras", "geometry"], crs=ways.crs
    )
    rank = out.e.to_numpy()
    return out.assign(c=tiles.street_classes(ways)[rank], way=ways.way_id.to_numpy()[rank])


def cut(filmed: pd.DataFrame) -> list[tuple[float, float, dict[str, int]]]:
    """A way's pieces, (from, to, {camera: its level}), from what each camera films of it (`lo`,
    `hi`, `cam`, `level`): cut wherever that changes, but for changes TOGETHER; a camera that
    would film nothing any more keeps its own pieces, over the others'."""
    lo, hi, cam, level = (filmed[k].to_numpy() for k in ("lo", "hi", "cam", "level"))
    ends = np.unique(np.r_[lo, hi])
    cuts = [ends[0]]
    for x in ends[1:]:
        if x - cuts[-1] >= TOGETHER:
            cuts.append(x)
    at = np.array(cuts)
    first, last = (np.searchsorted(at, x, side="right") - 1 for x in (lo, hi))
    out: list[tuple[float, float, dict[str, int]]] = []
    for k in range(len(at) - 1):
        here = (first <= k) & (last > k)
        cameras: dict[str, int] = {}
        for c, lv in zip(cam[here], level[here], strict=True):
            cameras[c] = max(int(lv), cameras.get(c, 0))
        if out and out[-1][1] == at[k] and out[-1][2] == cameras:
            out[-1] = (out[-1][0], at[k + 1], cameras)
        elif cameras:
            out.append((at[k], at[k + 1], cameras))
    lost = set(cam) - {c for _, _, cameras in out for c in cameras}
    own = [
        (a, b, {c: int(lv)}) for a, b, c, lv in zip(lo, hi, cam, level, strict=True) if c in lost
    ]
    return out + own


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
    for b, some in every.groupby("band").cameras:
        found.cameras[b] = set().union(*some)
    every["geometry"] = every.geometry.simplify(SIMPLER)
    # A way's pieces follow each other, and the ways their neighbours.
    every["near"] = every.hilbert_distance()
    every["near"] = every.groupby("way").near.transform("min")
    every = every.to_crs("EPSG:4326").sort_values(["band", "near", "way", "at"])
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
        before = at[-1]
        films = sorted(4 * rank[c] + lv for c, lv in p.cameras.items())
        lines.append([CLASSES.index(p.c), films, *moves[kept].ravel().tolist()])
    return {
        "scale": SCALE,
        "n": steps([compact[c] for c in cameras]),
        "id": id_steps(cameras),
        "areas": areas,
        "a": [areas.index(commune[c]) if c in commune else -1 for c in cameras],
        "l": lines,
    }
