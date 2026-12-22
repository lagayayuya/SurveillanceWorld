"""The communes' outlines the account's page draws (« la commune en 3D »), from a build's
areas.parquet: one file per département, places/<département>-outlines.json, beside the panels'
figures (served and shipped with them: deploy/deploy.sh, web/scripts/).

Each file is a topology (TopoJSON's idea, without its library): the border two communes share is
one arc, drawn the same from both sides. It holds every commune of the département and those of
the neighbouring ones that touch it, so that a commune's file has all its neighbours. The shapes
are simplified together (shapely's coverage_simplify: no gap opens between two communes), to
what a plan of about 500 px shows: finer where the communes are small (Paris) than in the
country.

    {version, build_id, scale, arcs: [[x, y, dx, dy, …], …],
     communes: {code: [name, label x, label y, [[arc, …], …]]}}

Coordinates are whole numbers, lon and lat times `scale`; an arc's points after the first are
steps from the one before; a ring is its arcs in order, `~i` the arc i reversed, each arc's
first point its predecessor's last."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

OUTLINES_VERSION = 1
# The coordinates' steps per degree: about 2 m where the communes are small, 5 m elsewhere (less
# than a pixel of the plan, a tenth less to download).
FINE, COARSE = 50_000, 20_000
# The simplification: the side of the smallest triangle kept, a share of a typical commune's
# side (coverage_simplify's tolerance is that side), within bounds in metres.
SHARE = 1 / 40
TOLERANCE_M = (12.0, 90.0)
METRIC = 2154

Point = tuple[int, int]


def load_units(build_dir: Path):
    """The build's communes (an arrondissement of Paris, Lyon and Marseille is one), metric."""
    import geopandas as gpd

    areas = gpd.read_parquet(
        build_dir / "areas.parquet", columns=["level", "code", "name", "dep", "geometry"]
    )
    return areas[areas.level == "commune"].reset_index(drop=True).to_crs(METRIC)


def rings_of(geom, scale: int) -> list[list[Point]]:
    """A shape's rings (outer ones and holes) in whole numbers, each point once: no point
    repeated in a row, the closing one dropped; a ring of fewer than three left out."""
    import numpy as np
    import shapely

    out = []
    for poly in shapely.get_parts(geom):
        for ring in (poly.exterior, *poly.interiors):
            whole = np.rint(shapely.get_coordinates(ring) * scale).astype(int)
            pts = [(x, y) for x, y in whole.tolist()]
            kept = [p for i, p in enumerate(pts) if i == 0 or p != pts[i - 1]]
            if len(kept) > 1 and kept[0] == kept[-1]:
                kept.pop()
            if len(kept) >= 3:
                out.append(kept)
    return out


def topology(shapes: dict[str, list[list[Point]]]) -> tuple[list[list[Point]], dict]:
    """The rings cut where more than two borders meet, each stretch once: (arcs, per code its
    rings as arc numbers, `~i` the arc i reversed)."""
    next_to: dict[Point, set[Point]] = {}
    for rings in shapes.values():
        for ring in rings:
            for i, p in enumerate(ring):
                next_to.setdefault(p, set()).update((ring[i - 1], ring[(i + 1) % len(ring)]))
    arcs: list[list[Point]] = []
    known: dict[tuple[Point, ...], int] = {}

    def number(arc: list[Point]) -> int:
        key, back = tuple(arc), tuple(reversed(arc))
        if key in known:
            return known[key]
        if back in known:
            return ~known[back]
        known[key] = len(arcs)
        arcs.append(arc)
        return known[key]

    def cut(ring: list[Point]) -> list[int]:
        knots = [i for i, p in enumerate(ring) if len(next_to[p]) > 2]
        # An island, or an enclave and its hole: one arc, from its lowest point.
        start = knots[0] if knots else ring.index(min(ring))
        turn = [*ring[start:], *ring[:start], ring[start]]
        out, begun = [], 0
        for i in range(1, len(turn)):
            if i == len(turn) - 1 or len(next_to[turn[i]]) > 2:
                out.append(number(turn[begun : i + 1]))
                begun = i
        return out

    return arcs, {code: [cut(r) for r in rings] for code, rings in shapes.items()}


def steps(arc: list[Point]) -> list[int]:
    """An arc as the file writes it: its first point, then the steps."""
    out = [*arc[0]]
    for (x0, y0), (x, y) in zip(arc, arc[1:], strict=False):
        out += (x - x0, y - y0)
    return out


def outlines_of(units, dep: str) -> dict[str, Any]:
    """A département's outlines (and its neighbours' communes that touch it)."""
    import geopandas as gpd
    import shapely

    own = (units.dep == dep).to_numpy()
    shapes = units.geometry.values
    tree = shapely.STRtree(shapes)
    near = tree.query(shapes[own], predicate="intersects")[1]
    keep = sorted({*near.tolist(), *own.nonzero()[0].tolist()})
    part = units.iloc[keep]
    side = math.sqrt(float(gpd.pd.Series(part.geometry.area).median()))
    tolerance = min(max(side * SHARE, TOLERANCE_M[0]), TOLERANCE_M[1])
    scale = FINE if tolerance < 30 else COARSE
    simple = shapely.coverage_simplify(part.geometry.values, tolerance)
    # The label at the middle of the widest circle the commune holds.
    middles = shapely.get_point(shapely.maximum_inscribed_circle(simple, tolerance), 0)
    degrees = gpd.GeoSeries(simple, crs=METRIC).to_crs(4326)
    labels = gpd.GeoSeries(middles, crs=METRIC).to_crs(4326)
    rings = {str(c): rings_of(g, scale) for c, g in zip(part.code, degrees, strict=True)}
    arcs, drawn = topology(rings)
    return {
        "scale": scale,
        "arcs": [steps(a) for a in arcs],
        "communes": {
            str(code): [str(name), round(at.x * scale), round(at.y * scale), drawn[str(code)]]
            for code, name, at in zip(part.code, part.name, labels, strict=True)
        },
    }


def write_outlines(build_dir: Path, build_id: str, out_dir: Path) -> tuple[int, int]:
    """places/<département>-outlines.json for each département of the build: how many, and
    their size in bytes."""
    units = load_units(build_dir)
    d = out_dir / "places"
    d.mkdir(parents=True, exist_ok=True)
    size = 0
    deps = sorted(units.dep.dropna().unique())
    for dep in deps:
        data = {"version": OUTLINES_VERSION, "build_id": build_id, **outlines_of(units, dep)}
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"
        (d / f"{dep}-outlines.json").write_text(text, encoding="utf-8")
        size += len(text.encode())
    return len(deps), size
