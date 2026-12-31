"""What the area pictures show, read from the build in place: areas.parquet for the places and
their figures, each part's edges.parquet and street_portions.parquet for the streets (the part
a commune is in, owners.parquet; a region built in one piece holds them itself), and the coats
of arms of lacarte-blasons. Nothing is computed again, nothing written.
"""

from __future__ import annotations

import math
from functools import lru_cache
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
import shapely

from lacarte_pages.draw_area import FRAME, Scene
from lacarte_pages.draw_kit import H, W

AREAS = "areas.parquet"
OWNERS = "owners.parquet"  # a region built in parts: each part's name and shape
EDGES = "edges.parquet"
PORTIONS = "street_portions.parquet"

# A city the areas hold by arrondissement (web arrondissements.ts): its code and theirs.
CITIES = {"75056": "751", "69123": "6938", "13055": "132"}
CITY_NAMES = {"75056": "Paris", "69123": "Lyon", "13055": "Marseille"}

# The streets drawn in grey, by the width the board gives them; paths and tracks are left out.
STREETS = {
    "wide": ("motorway", "trunk", "primary", "secondary", "tertiary"),
    "link": ("motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"),
    "narrow": ("residential", "unclassified", "living_street", "pedestrian", "busway", "service"),
}
STANDARD = 1  # the portions' estimate the map opens on (rules/optics.yaml opening_estimate)
# Lambert-93: its grid turns from true north by this much per degree of longitude from 3° E.
CONVERGENCE = math.sin(math.radians(46.5))


@lru_cache(maxsize=2)
def _transformer(source: str, target: str):
    from pyproj import Transformer

    return Transformer.from_crs(source, target, always_xy=True)


def _project(coords: np.ndarray, source: str, target: str) -> np.ndarray:
    return np.column_stack(_transformer(source, target).transform(coords[:, 0], coords[:, 1]))


def share_text(ratio: float) -> str:
    """The share of streets filmed as the commune's panel and legend write it
    (go/commune/model.ts shareText): whole percents rounded down, a tenth under 1 %."""
    v = round(100 * ratio, 2) if ratio == ratio else 0.0
    if v >= 1 or v <= 0:
        return str(max(0, math.floor(v + 1e-9)))
    return f"{max(0.1, math.floor(v * 10 + 1e-9) / 10):.1f}".replace(".", ",")


def short_name(name: str) -> str:
    """« Paris 9e Arrondissement » is « Paris 9e » (web arrondissements.ts shortPlace)."""
    return name.removesuffix(" Arrondissement").removesuffix(" arrondissement")


class Lines:
    """Many polylines in one array, chosen by their boxes."""

    def __init__(self, wkb: pa.ChunkedArray, **columns: np.ndarray):
        geometries = shapely.from_wkb(wkb.to_numpy(zero_copy_only=False))
        self.coords, index = shapely.get_coordinates(geometries, return_index=True)
        counts = np.bincount(index, minlength=len(geometries))
        self.starts = np.concatenate([[0], np.cumsum(counts)])
        self.bounds = shapely.bounds(geometries)
        self.columns = columns

    def within(self, box: tuple[float, float, float, float]) -> np.ndarray:
        x0, y0, x1, y1 = box
        b = self.bounds
        return np.flatnonzero((b[:, 0] <= x1) & (b[:, 2] >= x0) & (b[:, 1] <= y1) & (b[:, 3] >= y0))


class Streets:
    """One part's streets: those drawn in grey, and what of its streets is filmed."""

    def __init__(self, folder: Path):
        edges = pq.read_table(folder / EDGES, columns=["highway", "axis", "geometry"])
        axis = edges["axis"].to_numpy(zero_copy_only=False).astype(bool)
        kind = np.zeros(len(edges), dtype=np.int8)
        for i, highways in enumerate(STREETS.values(), start=1):
            of = pc.is_in(edges["highway"], value_set=pa.array(highways, pa.large_string()))
            kind[of.to_numpy(zero_copy_only=False)] = i
        drawn = axis & (kind > 0)
        self.roads = Lines(edges["geometry"].filter(pa.array(drawn)), kind=kind[drawn])
        del edges
        portions = pq.read_table(
            folder / PORTIONS,
            columns=["e", "level", "geometry"],
            filters=[("band", "=", STANDARD)],
        )
        on_axis = axis[portions["e"].to_numpy()]
        level = portions["level"].to_numpy()[on_axis]
        self.filmed = Lines(portions["geometry"].filter(pa.array(on_axis)), level=level)


@lru_cache(maxsize=1)
def streets_of(folder: Path) -> Streets:
    return Streets(folder)


class Build:
    """The places of one build."""

    def __init__(self, build_dir: Path, blasons: Path | None = None):
        from lacarte import admin

        self.dir = Path(build_dir)
        self.blasons = blasons or self.dir.resolve().parent.parent / "blasons" / "site"
        self.breaks = admin.class_breaks()
        table = pq.read_table(
            self.dir / AREAS,
            columns=[
                "level",
                "code",
                "name",
                "dep",
                "camera_count",
                "road_m",
                "filmed_m_cautious",
                "filmed_ratio_cautious",
                "geometry",
            ],
        )
        level = table["level"].to_pylist()
        self.code = table["code"].to_pylist()
        self.name = table["name"].to_pylist()
        self.dep = table["dep"].to_pylist()
        self.count = table["camera_count"].to_numpy(zero_copy_only=False)
        self.road_m = table["road_m"].to_numpy(zero_copy_only=False)
        self.filmed_m = table["filmed_m_cautious"].to_numpy(zero_copy_only=False)
        self.ratio = table["filmed_ratio_cautious"].to_numpy(zero_copy_only=False)
        self.geometry = shapely.from_wkb(table["geometry"].to_numpy(zero_copy_only=False))
        self.communes = np.array([i for i, v in enumerate(level) if v == "commune"])
        self.at = {(v, c): i for i, (v, c) in enumerate(zip(level, self.code, strict=True))}
        # The areas are kept in longitude / latitude, the streets in metres (Lambert-93): an
        # area goes over to metres when a picture first shows it.
        self.tree = shapely.STRtree(self.geometry[self.communes])
        self.size = shapely.area(self.geometry)
        self._metres: dict[int, object] = {}
        self.owners: list[tuple[str, object]] = []
        if (self.dir / OWNERS).exists():
            owners = pq.read_table(self.dir / OWNERS, columns=["part", "geometry"])
            shapes = shapely.from_wkb(owners["geometry"].to_numpy(zero_copy_only=False))
            self.owners = list(zip(owners["part"].to_pylist(), shapes, strict=True))

    # --- the places ---------------------------------------------------------------------------

    def metres(self, i: int):
        """An area's shape in Lambert-93."""
        if i not in self._metres:
            to_metres = lambda c: _project(c, "EPSG:4326", "EPSG:2154")  # noqa: E731
            self._metres[i] = shapely.transform(self.geometry[i], to_metres)
        return self._metres[i]

    def cls(self, i: int) -> int:
        """The map's class of an area (go/commune/model.ts areaClass): 0 without a camera."""
        if not self.count[i] > 0:
            return 0
        share = round(100 * float(self.ratio[i]), 2)
        return min(len(self.breaks) + 1, 1 + sum(share >= b for b in self.breaks))

    def commune_rows(self, insee: str) -> list[int]:
        """The commune's row, or its arrondissements' for a city held in them."""
        if ("commune", insee) in self.at:
            return [self.at["commune", insee]]
        prefix = CITIES.get(insee)
        rows = [i for (v, c), i in self.at.items() if prefix and v == "commune"]
        rows = [i for i in rows if self.code[i].startswith(prefix or "-")]
        if not rows:
            raise KeyError(f"no commune {insee}")
        return sorted(rows)

    def part_of(self, geometry) -> Path:
        """The folder holding a commune's streets."""
        if (self.dir / EDGES).exists():
            return self.dir
        point = geometry.representative_point()
        for name, shape in self.owners:
            if shape.contains(point):
                return self.dir.parent / name
        name, _ = min(self.owners, key=lambda o: o[1].distance(point))
        return self.dir.parent / name

    def blason(self, kind: str, code: str) -> bytes | None:
        path = self.blasons / kind / f"{code}.png"
        return path.read_bytes() if path.is_file() else None

    # --- the scenes ---------------------------------------------------------------------------

    def commune(self, insee: str, streets: Streets | None = None) -> Scene:
        rows = self.commune_rows(insee)
        parts = [self.metres(i) for i in rows]
        shape = shapely.union_all(parts) if len(parts) > 1 else parts[0]
        city = insee in CITIES and len(rows) > 1
        count = int(round(float(np.nansum(self.count[rows]))))
        road = float(np.nansum(self.road_m[rows]))
        ratio = float(np.nansum(self.filmed_m[rows])) / road if city and road else None
        fit = _Fit(shape)
        own = set(rows)
        scene = Scene(
            name=CITY_NAMES[insee] if city else short_name(self.name[rows[0]]),
            count=count,
            share=share_text(float(self.ratio[rows[0]]) if ratio is None else ratio),
            blason=self.blason("c", insee),
            outline=fit.outline(shape),
            widths=float(np.clip(math.sqrt(10 * fit.scale), 0.6, 1.8)),
        )
        near = self.communes[self.tree.query(fit.window_lonlat(), predicate="intersects")]
        near = [int(i) for i in near if int(i) not in own]
        scene.around = self._rings(fit, near)
        streets = streets or streets_of(self.part_of(shape))
        box = shape.bounds
        roads = streets.roads
        picked = roads.within(box)
        for k, kind in enumerate(STREETS, start=1):
            scene.roads[kind] = fit.lines(roads, picked[roads.columns["kind"][picked] == k])
        filmed = streets.filmed
        picked = filmed.within(box)
        for level in (1, 2, 3):
            scene.filmed[level] = fit.lines(
                filmed, picked[filmed.columns["level"][picked] == level]
            )
        return scene

    def departement(self, dep: str) -> Scene:
        if ("departement", dep) not in self.at:
            raise KeyError(f"no département {dep}")
        row = self.at["departement", dep]
        shape = self.metres(row)
        fit = _Fit(shape)
        own = [int(i) for i in self.communes if self.dep[i] == dep]
        return Scene(
            name=self.name[row],
            count=int(round(float(np.nan_to_num(self.count[row])))),
            share=share_text(float(self.ratio[row])),
            blason=self.blason("d", dep),
            inside=self._rings(fit, own),
            outline=fit.outline(shape),
        )

    def _rings(self, fit: _Fit, rows: list[int]) -> list[tuple[int, np.ndarray]]:
        """(class, ring) of each area's parts in the window, the largest first."""
        out = []
        for i in sorted(rows, key=lambda i: (-self.size[i], self.code[i])):
            cut = shapely.clip_by_rect(self.metres(i), *fit.window)
            for part in _polygons(cut):
                ring = fit.ring(part.exterior)
                if ring is not None:
                    out.append((self.cls(i), ring))
        return out


def _polygons(geometry) -> list:
    return [p for p in shapely.get_parts(geometry) if p.geom_type == "Polygon" and not p.is_empty]


class _Fit:
    """Lambert-93 metres to the picture's pixels, north up, the place centred in FRAME."""

    def __init__(self, shape):
        x0, y0, x1, y1 = shape.bounds
        self.centre = np.array([(x0 + x1) / 2, (y0 + y1) / 2])
        lon, _ = _transformer("EPSG:2154", "EPSG:4326").transform(*self.centre)
        g = math.radians((lon - 3) * CONVERGENCE)
        self.turn = np.array([[math.cos(g), math.sin(g)], [-math.sin(g), math.cos(g)]])
        turned = (shapely.get_coordinates(shape) - self.centre) @ self.turn.T
        low, high = turned.min(axis=0), turned.max(axis=0)
        left, top, right, bottom = FRAME
        span = np.maximum(high - low, 1.0)
        self.scale = float(min((right - left) / span[0], (bottom - top) / span[1]))  # px a metre
        self.offset = np.array([(left + right) / 2, (top + bottom) / 2])
        self.middle = (low + high) / 2
        corners = np.array([[0, 0], [W, 0], [W, H], [0, H]], dtype=float)
        world = self.back(corners)
        self.window = (*world.min(axis=0), *world.max(axis=0))

    def window_lonlat(self):
        """The window in the areas' own coordinates."""
        x0, y0, x1, y1 = self.window
        ring = shapely.segmentize(shapely.box(x0, y0, x1, y1), max(x1 - x0, y1 - y0) / 16)
        return shapely.transform(ring, lambda c: _project(c, "EPSG:2154", "EPSG:4326"))

    def to(self, coords: np.ndarray) -> np.ndarray:
        turned = (coords - self.centre) @ self.turn.T - self.middle
        return turned * [self.scale, -self.scale] + self.offset

    def back(self, pixels: np.ndarray) -> np.ndarray:
        turned = (pixels - self.offset) / [self.scale, -self.scale] + self.middle
        return turned @ self.turn + self.centre

    def ring(self, ring) -> np.ndarray | None:
        """A ring in pixels, its points closer than a quarter of one left out."""
        simple = shapely.simplify(ring, 0.25 / self.scale, preserve_topology=False)
        points = shapely.get_coordinates(simple)
        return self.to(points) if len(points) >= 4 else None

    def outline(self, shape) -> list[tuple[np.ndarray, list[np.ndarray]]]:
        out = []
        for part in _polygons(shape):
            exterior = self.ring(part.exterior)
            if exterior is not None:
                holes = [self.ring(r) for r in part.interiors]
                out.append((exterior, [h for h in holes if h is not None]))
        return out

    def lines(self, lines: Lines, rows: np.ndarray) -> list[np.ndarray]:
        if not len(rows):
            return []
        first = lines.starts[rows]
        sizes = lines.starts[rows + 1] - first
        ends = np.cumsum(sizes)
        points = np.repeat(first - (ends - sizes), sizes) + np.arange(ends[-1])
        return np.split(self.to(lines.coords[points]), ends[:-1])
