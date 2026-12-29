"""What the cameras that colour no street of the map film, as places/streetless.json: from the
streets' first zoom to the cameras' own the map draws it, else nothing says a camera is there.

A camera colours a street when a filmed portion of a street's axis (`street_portions`, what the
tiles draw from z11 to z14: tiles.merged_portions) names it, in the estimate chosen, and when the
tiles really hold it at each of those zooms: from z11.5 the map draws z11's tile, whose grid is
13 m, and a street that falls on one of its points is not there. No length says which: one of 2 m
may be drawn, one of 28 m was not (its pieces are cut where the level changes). So the tiles are
read. France is built in parts that overlap: a camera's own part answers for it
(merge.camera_owners).

What it films then is what the map shows of it from z15, never a street guessed beside it (user
decision, 2026-12-29): the pieces of way in its field, those that are no axis (a footpath beside a
road, a sidewalk) and those too short for the tiles included. The one with no way at all in its
field, one the map does not measure included (lanes.py), is a dot where it stands. Unless that field
is under rules/reliability.yaml position_check's few square metres: the camera stands in a wall or
looks at its own, what it films is not known, and nothing is said of it before the cameras' own zoom
(user decision, 2026-12-29). A camera indoors is not in the file.

    {version, build_id, scale, always, last, n: […], id: […], x: […], y: […], areas: […], a: […],
     fine, s: [[piece, …], …], p: [[piece, …], …], lanes: {département: [west, south, east, north]}}

Those no estimate gives a street first (`always` of them), then those « Prudent » alone gives one,
then the `last` ones, that « Standard » alone gives one: within each, by compact number (`n`, the
tiles'). `n`, `x`, `y` (1/scale of a degree, as places/positions.json) are each less the one
before, and so is `id` for an OSM node (« n123 »: a whole number), the others written whole. `a`:
the rank in `areas` of its commune (or municipal arrondissement), -1 for none: an open commune
shows its own, its neighbours keep their colours. `s` and `p`: each camera's pieces in « Standard »
and in « Prudent », whole numbers: the level it reaches there (1 to 3), then the piece's points,
each from the one before (the first from the camera's `x`, `y`), in 1/(scale × fine) of a degree;
0 alone, a dot; none, nothing to draw in that estimate. `least`: the field, in m2, under which a
camera has no dot (and its sheet no reach).
`lanes`: the départements that have a file of the ways the map does not measure, and where these
lie. A page of the version before reads all but the pieces, and draws a dot for each camera."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import shapely
import yaml

from lacarte_jeu.lanes import LEVELS, Lanes
from lacarte_jeu.positions import SCALE, id_steps, steps

VERSION = 2
FILE = "streetless.json"


STREETS = "tiles/streets.pmtiles"
# What is read of each part.
BUILT = ("street_portions.parquet", "edges.parquet", "bands.parquet", "ways.parquet")
# Half the width of the world in web mercator (EPSG:3857), m.
HALF = 20_037_508.342789244
# A piece of more steps of a tile's grid than this is always in it.
SURE_STEPS = 8
# The pieces' own grid, as parts of the positions': a metre.
FINE = 5
# A line's points are kept this close to it, m.
SIMPLER = 1.0
DOT = 0


def colouring(part: Path, bands: list[int]) -> pd.DataFrame:
    """The axes' portions in this part's build: `band`, `camera` (a row each), `line` (3857)."""
    import geopandas as gpd
    import pyarrow.parquet as pq

    axis = pq.read_table(part / "edges.parquet", columns=["axis"])["axis"].to_numpy(
        zero_copy_only=False
    )
    portions = gpd.read_parquet(
        part / "street_portions.parquet", columns=["e", "band", "cameras", "geometry"]
    )
    portions = portions[axis[portions.e.to_numpy()].astype(bool) & portions.band.isin(bands)]
    rows = pd.DataFrame(
        {
            "band": portions.band.to_numpy(),
            "camera": portions.cameras.to_numpy(),
            "line": np.asarray(portions.geometry.to_crs("EPSG:3857").values, dtype=object),
        }
    ).explode("camera")
    rows = rows[rows.camera.notna()]
    rows["camera"] = rows.camera.astype(str).str.rsplit(":", n=1).str[0]
    return rows.reset_index(drop=True)


def drawn(streets: Path, rows: pd.DataFrame, bands: list[int]) -> dict[int, set[str]]:
    """Per estimate, the cameras with a piece of theirs in the tiles at every zoom the map draws
    them merged: a line of that estimate less than a step of the grid from it."""
    from pmtiles.reader import MmapSource, Reader

    from lacarte import streetaudit, tiles

    length = shapely.length(rows.line.to_numpy())
    middle = shapely.line_interpolate_point(rows.line.to_numpy(), 0.5, normalized=True)
    x, y = shapely.get_x(middle), shapely.get_y(middle)
    band = rows.band.to_numpy()
    seen = np.ones((len(tiles.MERGED_ZOOMS), len(rows)), dtype=bool)
    with streets.open("rb") as f:
        get = Reader(MmapSource(f)).get
        for k, z in enumerate(tiles.MERGED_ZOOMS):
            across = 2 * HALF / 2**z
            units = 1 << (tiles.LOW_DETAIL if z in tiles.LOW_ZOOMS else 12)
            step = across / units
            doubt = np.flatnonzero(length <= SURE_STEPS * step)
            seen[k, doubt] = False
            where = pd.DataFrame(
                {
                    "x": ((x[doubt] + HALF) // across).astype(int),
                    "y": ((HALF - y[doubt]) // across).astype(int),
                }
            )
            for (tx, ty), some in where.groupby(["x", "y"]).indices.items():
                data = get(z, int(tx), int(ty))
                layer = streetaudit.decode(data).get("portions") if data else None
                if not layer:
                    continue
                some = doubt[some]
                lines: dict[int, list] = {b: [] for b in bands}
                for _, props, _, commands in layer["features"]:
                    if props.get("b") not in lines:
                        continue
                    for at in streetaudit.lines_of(commands):
                        if np.ptp(at, axis=0).any():
                            at = at / layer["extent"]
                            lines[props["b"]].append(
                                shapely.linestrings(
                                    (tx + at[:, 0]) * across - HALF, HALF - (ty + at[:, 1]) * across
                                )
                            )
                for b in bands:
                    mine = some[band[some] == b]
                    if not len(mine) or not lines[b]:
                        continue
                    found, _ = shapely.STRtree(lines[b]).query(
                        rows.line.to_numpy()[mine], predicate="dwithin", distance=step
                    )
                    seen[k, mine[found]] = True
    out = {}
    for b in bands:
        each = [set(rows.camera[seen[k] & (band == b)]) for k in range(len(seen))]
        out[b] = set.intersection(*each)
    return out


def filmed(part: Path, cams: set[str], bands: list[int]) -> dict[int, dict[str, list]]:
    """Per estimate, what each of `cams` films in this part's build, of the ways the map measures:
    [(level, line)], its own level (a portion's is the best of all that film it), the weakest
    first: the others are drawn over it."""
    import geopandas as gpd

    ways = gpd.read_parquet(
        part / "street_portions.parquet", columns=["band", "cameras", "geometry"]
    )
    ways = ways[ways.band.isin(bands)].explode("cameras")
    ways = ways.assign(camera=ways.cameras.astype(str).str.rsplit(":", n=1).str[0])
    ways = ways[ways.camera.isin(cams)]
    fields = gpd.read_parquet(
        part / "bands.parquet",
        columns=["camera_id", "level", "band", "geometry"],
        filters=[
            ("camera_id", "in", sorted(cams)),
            ("band", "in", bands),
            ("level", "in", list(LEVELS)),
        ],
    )
    fields = fields.assign(lv=fields.level.map(LEVELS))
    streets = {key: g.union_all() for key, g in ways.groupby(["band", "camera"]).geometry}
    out: dict[int, dict[str, list]] = {b: {} for b in bands}
    for (b, camera, lv), field in fields.groupby(["band", "camera_id", "lv"]).geometry:
        if (b, camera) not in streets:
            continue
        # A portion names every camera that films some of it: what this one films, no more.
        inside = shapely.intersection(streets[b, camera], field.union_all())
        parts = [g for g in shapely.get_parts(inside) if g.geom_type == "LineString"]
        if parts:
            whole = shapely.get_parts(shapely.line_merge(shapely.multilinestrings(parts)))
            out[b].setdefault(camera, []).extend(
                (int(lv), line) for line in shapely.simplify(whole, SIMPLER)
            )
    return out


def min_field_m2() -> float:
    """The drawn field under which a camera's position or direction is to be checked."""
    from lacarte import regions

    rule = yaml.safe_load((regions.ROOT / "rules" / "reliability.yaml").read_text())
    return float(rule["position_check"]["min_field_m2"])


def seeing(part: Path, cams: set[str], bands: list[int], least: float) -> dict[int, set[str]]:
    """Per estimate, those of `cams` whose drawn field in this part's build is `least` m2 or more:
    its levels together, as the map draws them."""
    import geopandas as gpd

    fields = gpd.read_parquet(
        part / "bands.parquet",
        columns=["camera_id", "band", "geometry"],
        filters=[
            ("camera_id", "in", sorted(cams)),
            ("band", "in", bands),
            ("level", "in", list(LEVELS)),
        ],
    )
    out: dict[int, set[str]] = {b: set() for b in bands}
    for (b, camera), field in fields.groupby(["band", "camera_id"]).geometry:
        if field.union_all().area >= least:
            out[b].add(camera)
    return out


def moves(at: np.ndarray, x: int, y: int) -> list[int]:
    """Points (4326) on the fine grid, from the camera's `x`, `y` (on the coarse one)."""
    steps = np.diff(np.round(at * SCALE * FINE).astype(int), axis=0, prepend=[[x * FINE, y * FINE]])
    kept = steps.any(axis=1)
    kept[0] = True
    return steps[kept].ravel().tolist()


def written(pieces: list, x: int, y: int) -> list[list[int]]:
    """A camera's pieces, their lines in 4326; those of one point of the grid are left out."""
    said = [[lv, *moves(shapely.get_coordinates(line), x, y)] for lv, line in pieces]
    return [p for p in said if len(p) > 3]


def streetless(
    build_dir: Path,
    build_id: str,
    parts: list[Path],
    communes: dict[str, list[str]],
    lanes: Lanes | None = None,
) -> dict[str, Any]:
    """`communes`: each commune's cameras, by id (tables.camera_index); `lanes`: what they film of
    the ways the map does not measure."""
    import geopandas as gpd

    from lacarte import apply, merge, optics, tiles

    cams = gpd.read_parquet(build_dir / apply.CAMERAS)
    compact = tiles.compact_ids(cams.camera_id)
    cams = cams[cams.is_camera.astype(bool) & ~apply.gone(cams)]
    owners = build_dir / merge.CAMERA_OWNERS
    rank = pd.read_parquet(owners).set_index("camera_id")["rank"] if owners.exists() else None
    bands = optics.shown_estimates()
    rows = []
    for i, part in enumerate(parts):
        own = colouring(part, bands)
        rows.append(own if rank is None else own[own.camera.map(rank).eq(i)])
    coloured = drawn(build_dir / STREETS, pd.concat(rows, ignore_index=True), bands)
    # The first estimate shown is the narrower one: what it colours, the wider one does too, but
    # for a few whose street the tiles hold in the first alone.
    first, last = (cams.camera_id.isin(coloured[b]) for b in (bands[0], bands[-1]))
    without = np.select([~first & ~last, ~first, ~last], [0, 1, 2], 3)
    none = cams.assign(without=without)[without < 3]
    none = none[~none.indoor.fillna(False).astype(bool)]
    films: dict[int, dict[str, list]] = {b: {} for b in bands}
    sees: dict[int, set[str]] = {b: set() for b in bands}
    least = min_field_m2()
    for i, part in enumerate(parts):
        own = set(
            none.camera_id if rank is None else none.camera_id[none.camera_id.map(rank).eq(i)]
        )
        if not own:
            continue
        for b, some in filmed(part, own, bands).items():
            films[b] |= some
        for b, some in seeing(part, own, bands, least).items():
            sees[b] |= some
    # Said for the estimates that give it no street alone; with no way at all in a field that says
    # something, a dot.
    asked = {bands[0]: none.without != 2, bands[-1]: none.without != 1}
    dots = {
        b: (set(none.camera_id[asked[b]]) & sees[b])
        - films[b].keys()
        - (lanes.cameras[b] if lanes else set())
        for b in bands
    }
    films = {b: {c: films[b][c] for c in none.camera_id[asked[b]] if c in films[b]} for b in films}
    none = none[none.camera_id.isin(set().union(*films.values(), *dots.values()))]
    none = none.to_crs("EPSG:4326")
    none = none.assign(n=[compact[c] for c in none.camera_id]).sort_values(["without", "n"])
    commune = {c: code for code, some in communes.items() for c in some}
    areas = sorted({commune[c] for c in none.camera_id if c in commune})
    rank_of = {code: i for i, code in enumerate(areas)}
    x = [round(v * SCALE) for v in none.geometry.x]
    y = [round(v * SCALE) for v in none.geometry.y]
    pieces = {}
    for b, some in films.items():
        flat = [shape for p in some.values() for _, shape in p]
        placed = iter(gpd.GeoSeries(flat, crs=cams.crs).to_crs("EPSG:4326"))
        mine = {c: [(w, next(placed)) for w, _ in p] for c, p in some.items()}
        pieces[b] = [
            [[DOT]] if c in dots[b] else written(mine.get(c, []), cx, cy)
            for c, cx, cy in zip(none.camera_id, x, y, strict=True)
        ]
    return {
        "version": VERSION,
        "build_id": build_id,
        "scale": SCALE,
        "always": int((none.without == 0).sum()),
        "last": int((none.without == 2).sum()),
        "n": steps([int(n) for n in none.n]),
        "id": id_steps(list(none.camera_id)),
        "x": steps(x),
        "y": steps(y),
        "areas": areas,
        "a": [rank_of[commune[c]] if c in commune else -1 for c in none.camera_id],
        "fine": FINE,
        "s": pieces[bands[0]],
        "p": pieces[bands[-1]],
        "least": least,
        "lanes": lanes.boxes if lanes else {},
    }


def write_streetless(
    build_dir: Path,
    build_id: str,
    out_dir: Path,
    parts: list[Path],
    communes: dict[str, list[str]],
    lanes: Lanes | None = None,
) -> int | None:
    """places/streetless.json; its size in bytes. None, and no file, when a part has no filmed
    portions to read, or the build no tiles."""
    path = out_dir / "places" / FILE
    needed = [p / name for p in parts for name in BUILT]
    if not all(f.exists() for f in [*needed, build_dir / STREETS]):
        path.unlink(missing_ok=True)
        return None
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(
        streetless(build_dir, build_id, parts, communes, lanes), separators=(",", ":")
    )
    path.write_text(text + "\n", encoding="utf-8")
    return len(text) + 1
