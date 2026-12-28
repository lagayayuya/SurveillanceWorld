"""The country as the map draws it from afar, below the communes' own tiles (zoom 8): one file,
places/france.json, in place of the basemap and of the areas' tiles there.

- The communes that have a camera, each in its class (rules/admin.yaml, the share the tiles call
  `hi`), neighbours of the same class together. The others are the ground of their département.
- The départements, with the figures the tiles give them, and the country as a whole (`land`).
- The towns named there, the most populous first.

places/france-public.json: the classes of the public cameras' share alone (`hi_pub`), read under
that filter. places/border.json: the country with its territorial waters (`country.geojson`,
OpenStreetMap's), fine along its land border, for what the map veils beyond it at the closer
zooms; no file for a region that is no country.

The shapes are simplified together (shapely's coverage_simplify: no gap opens between two communes,
nor between a commune and its département) to about a pixel at zoom 8, and written as a topology
(lacarte_jeu.outlines): an arc two shapes share is there once.

    {version, build_id, bits, arcs, lengths, shapes: {key: polygons}, …}

Coordinates are Web Mercator's unit square cut in 2**bits steps, y down. Every list of numbers is
a text (`letters`), five bits a letter, the lowest first, a number's sign in its lowest bit: a
quarter of the same in digits. `arcs`: the steps from one point to the next, all arcs end to end,
the first from the square's corner; `lengths`: how many points each has. `polygons`: how many; for
each, how many rings, the outer one first; for each, how many arcs, then their numbers, each less
the shape's one before, `~i` the arc i reversed (written 2i + 1, i written 2i)."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

from lacarte_jeu.outlines import rings_of, topology

VERSION = 1
FILE, PUBLIC_FILE, BORDER_FILE = "france.json", "france-public.json", "border.json"
# Web Mercator's side in its own metres; a step of 2**17 is 306 m, a pixel at zoom 8.
WORLD = 2 * math.pi * 6378137
BITS = 17
# coverage_simplify's tolerance in those metres: the side of the smallest triangle kept.
TOLERANCE = 850.0
# The border: 2**22 is 9.6 m; the land border's own tolerance, then that of the sea's limits.
BORDER_BITS = 22
LAND_TOLERANCE, SEA_TOLERANCE = 60.0, 3000.0
# A point of the limit this near a commune is the land border's, in metres.
NEAR_LAND = 2500.0
# The towns: a name leaves this much room around it, in CSS px (wide, high), at zoom 8: those that
# could not be written there are not in the file.
TOWN_ROOM = (96.0, 34.0)
TOWN_ZOOM = 8
# Fewer inhabitants than this: not named from so far.
TOWN_MIN = 10_000
# The whole country among the shapes, beside the départements' codes and the classes' numbers.
LAND = "land"
FIGURES = ("n", "n_pub", "hi", "hi_pub")


def letters(numbers: list[int]) -> str:
    """Whole numbers as text, five bits a letter (from « ? »), the lowest first; read by
    web/src/go/topology.ts."""
    out = []
    for n in numbers:
        v = n * 2 if n >= 0 else -n * 2 - 1
        while v >= 32:
            out.append(chr((v & 31 | 32) + 63))
            v >>= 5
        out.append(chr(v + 63))
    return "".join(out)


def texts(arcs: list[list[tuple[int, int]]]) -> dict[str, str]:
    x = y = 0
    steps = []
    for arc in arcs:
        for px, py in arc:
            steps += (px - x, py - y)
            x, y = px, py
    return {"arcs": letters(steps), "lengths": letters([len(a) for a in arcs])}


def share_class(count: int, share_pct: float, breaks: list[float]) -> int:
    """0: no camera; else the class of the share, from 1, as the map's colours read it."""
    return 0 if not count else 1 + sum(share_pct >= b for b in breaks)


def unit_square(geoms, bits: int):
    """Web Mercator's metres to steps of the unit square, y down (floats)."""
    import shapely

    k = 2**bits / WORLD

    def move(at):
        at[:, 0] = (at[:, 0] + WORLD / 2) * k
        at[:, 1] = (WORLD / 2 - at[:, 1]) * k
        return at

    return shapely.transform(geoms, move)


def corner(polygon) -> int:
    """Its first point's rank along a curve that keeps near what is near (Morton's)."""
    import shapely

    x, y = (int(v) for v in shapely.get_coordinates(polygon)[0])
    return sum((x >> i & 1) << 2 * i | (y >> i & 1) << 2 * i + 1 for i in range(24))


def drawing(shapes: dict[str, Any]) -> dict[str, Any]:
    """The file's arcs, lengths and shapes, from polygons already in steps."""
    import shapely

    rings: dict[str, list] = {}
    for key, geom in shapes.items():
        for i, part in enumerate(sorted(shapely.get_parts(geom), key=corner)):
            # A polygon less than a step wide is gone, with its holes.
            if rings_of(shapely.Polygon(part.exterior), 1):
                rings[f"{key}/{i}"] = rings_of(part, 1)
    arcs, drawn = topology(rings)
    polygons: dict[str, list] = {key: [] for key in shapes}
    for key, polygon in drawn.items():
        polygons[key.rsplit("/", 1)[0]].append(polygon)
    out = {}
    for key, some in polygons.items():
        # Each shape from 0: a browser reads the keys that are numbers first.
        last, numbers = 0, [len(some)]
        for polygon in some:
            numbers.append(len(polygon))
            for ring in polygon:
                numbers.append(len(ring))
                for i in ring:
                    now = 2 * i if i >= 0 else 2 * ~i + 1
                    numbers.append(now - last)
                    last = now
        out[key] = letters(numbers)
    return {**texts(arcs), "shapes": out}


def towns(communes: dict[str, dict], deps: set[str]) -> list[list]:
    """[name, x, y], the most populous first, of the départements `deps`: none within TOWN_ROOM of
    a more populous one."""
    side = 512 * 2**TOWN_ZOOM
    known = (
        c
        for c in communes.values()
        if c["dep"] in deps and (c.get("pop") or 0) >= TOWN_MIN and c.get("mairie")
    )
    named: list[tuple[str, float, float]] = []
    for c in sorted(known, key=lambda c: (-c["pop"], c["nom"])):
        x, y = mercator(*c["mairie"])
        if not any(
            abs(x - a) * side < TOWN_ROOM[0] and abs(y - b) * side < TOWN_ROOM[1]
            for _, a, b in named
        ):
            named.append((c["nom"], x, y))
    k = 2**BITS
    return [[name, round(x * k), round(y * k)] for name, x, y in named]


def mercator(lon: float, lat: float) -> tuple[float, float]:
    y = math.asinh(math.tan(math.radians(lat))) / math.pi
    return (lon + 180) / 360, (1 - y) / 2


def france(build_dir: Path, communes: dict[str, dict]) -> tuple[dict, dict]:
    """What france.json holds, and france-public.json."""
    import geopandas as gpd
    import shapely

    from lacarte import admin, optics

    breaks = admin.class_breaks()
    share = f"filmed_ratio_{list(optics.estimates())[-1]}"
    areas = gpd.read_parquet(build_dir / "areas.parquet")
    areas["n"], areas["n_pub"] = areas.camera_count.astype(int), areas.n_public.astype(int)
    for key, column in (("hi", share), ("hi_pub", f"{share}_pub")):
        # The tiles' own rounding (tiles._area_features): one share, one class.
        areas[key] = [round(100 * v, 2) for v in areas[column]]
    units = areas[areas.level == "commune"].reset_index(drop=True).to_crs(3857)
    simple = shapely.coverage_simplify(units.geometry.values, TOLERANCE)

    def merged(by) -> dict[str, Any]:
        """The units of one value of `by` as one shape, for each value (0, none, left out)."""
        return {str(k): shapely.coverage_union_all(simple[by == k]) for k in sorted({*by} - {0})}

    def steps(shapes: dict[str, Any]) -> dict[str, Any]:
        keys = list(shapes)
        return dict(zip(keys, unit_square([shapes[k] for k in keys], BITS), strict=True))

    def classes(count: str, of: str):
        import numpy as np

        pairs = zip(units[count], units[of], strict=True)
        return np.array([share_class(n, v, breaks) for n, v in pairs])

    deps = merged(units.dep.to_numpy())
    figures = areas[areas.level == "departement"].set_index("code")
    shares = merged(classes("n", "hi"))
    whole = {
        "bits": BITS,
        "breaks": breaks,
        **drawing(steps({LAND: shapely.coverage_union_all(simple), **deps, **shares})),
        "departements": {
            dep: {"nm": str(figures.name[dep])} | {k: figures[k][dep].item() for k in FIGURES}
            for dep in deps
        },
        "towns": towns(communes, set(deps)),
    }
    public = {"bits": BITS, **drawing(steps(merged(classes("n_pub", "hi_pub"))))}
    return whole, public


def border(build_dir: Path) -> dict[str, Any] | None:
    """The country with its waters; None for a region that has no such file."""
    import geopandas as gpd
    import numpy as np
    import shapely

    source = build_dir / "country.geojson"
    if not source.exists():
        return None
    whole = gpd.read_file(source).to_crs(3857).geometry.union_all()
    areas = gpd.read_parquet(build_dir / "areas.parquet", columns=["level", "geometry"])
    land = areas[areas.level == "departement"].to_crs(3857).geometry.values
    tree = shapely.STRtree(shapely.get_parts(shapely.boundary(land)))

    def fine(ring):
        """A ring, its stretches near the land kept fine, the sea's limits coarse."""
        at = shapely.get_coordinates(ring)
        close = np.zeros(len(at), bool)
        close[tree.query(shapely.points(at), "dwithin", NEAR_LAND)[0]] = True
        cuts = [0, *(np.flatnonzero(close[1:] != close[:-1]) + 1).tolist(), len(at) - 1]
        out = []
        for a, b in zip(cuts, cuts[1:], strict=False):
            if b <= a:
                continue
            tolerance = LAND_TOLERANCE if close[a] else SEA_TOLERANCE
            part = shapely.simplify(shapely.LineString(at[a : b + 1]), tolerance)
            out += shapely.get_coordinates(part)[1 if out else 0 :].tolist()
        return out

    polygons = []
    for part in shapely.get_parts(whole):
        outer = fine(part.exterior)
        if len(outer) > 3:
            holes = [r for r in map(fine, part.interiors) if len(r) > 3]
            polygons.append(shapely.Polygon(outer, holes))
    country = unit_square([shapely.MultiPolygon(polygons)], BORDER_BITS)[0]
    return {"bits": BORDER_BITS, **drawing({LAND: country})}


def write_france(build_dir: Path, build_id: str, out_dir: Path, source: Path) -> dict[str, int]:
    """places/france.json, france-public.json and border.json: the size of each written, in
    bytes. `source`: the towns' names, populations and places (lacarte_jeu.tables.PLACES_SOURCE;
    no town without)."""
    communes = json.loads(source.read_text())["communes"] if source.exists() else {}
    d = out_dir / "places"
    d.mkdir(parents=True, exist_ok=True)
    whole, public = france(build_dir, communes)
    sizes = {}
    for name, data in ((FILE, whole), (PUBLIC_FILE, public), (BORDER_FILE, border(build_dir))):
        if data is None:
            (d / name).unlink(missing_ok=True)
            continue
        text = json.dumps(
            {"version": VERSION, "build_id": build_id, **data},
            ensure_ascii=False,
            separators=(",", ":"),
        )
        (d / name).write_text(text + "\n", encoding="utf-8")
        sizes[name] = len(text.encode()) + 1
    return sizes
