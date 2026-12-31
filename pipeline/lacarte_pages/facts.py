"""What the pages say of the places, read from the build in place and kept beside it.

Every figure is the map's own: the areas' (areas.parquet), the panels' (jeu/places/: population,
cameras per inhabitant), the share of streets filmed that the panel writes (draw_data.share_text).
Two are worked out here, from the streets (edges.parquet) and the outlines, and take a minute: the
streets most cameras film, and a commune's neighbours. Kept in <work>/facts.json with the build's
id: the next deploy of the same build reads them.

    streets   the named streets of a commune, by how many cameras film them in the cautious
              estimate, the share's own (a camera counts once a street): five at most
    around    the communes that touch it, by their cameras: three at most, a city held by
              arrondissement counting as one commune for those outside it
"""

from __future__ import annotations

import hashlib
import json
import math
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import numpy as np
import pyarrow.compute as pc
import pyarrow.parquet as pq
import shapely

from lacarte_pages import places
from lacarte_pages.draw_data import share_text

VERSION = 2
LEAST = 5  # cameras: under that a commune's page would have nothing to say
STREETS = 5
AROUND = 3
# The estimate of the share said just above them (filmed_ratio_cautious, the panel's); a camera's
# band is the surest that films the street.
CAUTIOUS = 2
KINDS = ("fixed", "dome", "ptz", "multidome", "panorama", "alpr", "doorbell", "unknown")
NUMBERS = ("camera_count", "n_public", "n_private_outdoor", "n_private_indoor", "n_unknown",
           "road_m", "filmed_m_cautious", *(f"n_kind_{k}" for k in KINDS))  # fmt: skip


def _figures(rows: list[dict]) -> dict:
    """One area's figures, or a city's from its arrondissements'."""
    total = {n: sum(r[n] or 0 for r in rows) for n in NUMBERS}
    # One area says its own share, which the panel reads; a city's is of all its streets.
    ratio = rows[0]["filmed_ratio_cautious"] if len(rows) == 1 else None
    if ratio is None or math.isnan(ratio):
        ratio = total["filmed_m_cautious"] / total["road_m"] if total["road_m"] else 0.0
    return {
        "cameras": int(total["camera_count"]),
        "public": int(total["n_public"]),
        "private": int(total["n_private_outdoor"] + total["n_private_indoor"]),
        "unknown": int(total["n_unknown"]),
        "kinds": {k: int(total[f"n_kind_{k}"]) for k in KINDS if total[f"n_kind_{k}"]},
        "share": share_text(ratio),
    }


def _bounds(shapes) -> list[float]:
    x0, y0, x1, y1 = shapely.total_bounds(shapes)
    return [round(float((x0 + x1) / 2), 5), round(float((y0 + y1) / 2), 5)]


def _part_streets(folder: Path, codes: np.ndarray, shapes: np.ndarray) -> dict[str, list]:
    """{commune: [[street, cameras], …]} of the communes given (metres), from one part's edges."""
    table = pq.read_table(
        folder / "edges.parquet",
        columns=["name", "camera_bands", "geometry"],
        filters=(pc.field("camera_count") > 0) & pc.field("name").is_valid(),
    )
    names = table["name"].to_pylist()
    bands = table["camera_bands"].to_pylist()
    lines = shapely.from_wkb(table["geometry"].to_numpy(zero_copy_only=False))
    middle = shapely.line_interpolate_point(lines, 0.5, normalized=True)
    edge, unit = shapely.STRtree(shapes).query(middle, predicate="intersects")
    seen: dict[tuple[str, str], set[str]] = defaultdict(set)
    for e, u in zip(edge, unit, strict=True):
        if not names[e]:
            continue
        films = [c for c, _, b in (x.rpartition(":") for x in bands[e]) if int(b) <= CAUTIOUS]
        if films:
            seen[codes[u], names[e]].update(films)
    out: dict[str, list] = defaultdict(list)
    for (code, name), cameras in seen.items():
        out[code].append([name, cameras])
    return out


def _top(rows: list) -> list:
    """The five most filmed; two of the same count, by name."""
    counted = sorted(((n, len(c)) for n, c in rows), key=lambda r: (-r[1], places.slug(r[0])))
    return [list(r) for r in counted[:STREETS]]


def _streets(build_dir: Path, codes: np.ndarray, shapes: np.ndarray) -> dict[str, list]:
    """{unit: [[street, its cameras], …]} for every unit, each read in the part that holds it."""
    from lacarte_pages.draw_data import _project

    metres = shapely.transform(shapes, lambda c: _project(c, "EPSG:4326", "EPSG:2154"))
    if (build_dir / "edges.parquet").exists():
        return _part_streets(build_dir, codes, metres)
    owners = pq.read_table(build_dir / "owners.parquet", columns=["part", "geometry"])
    parts = owners["part"].to_pylist()
    ground = shapely.from_wkb(owners["geometry"].to_numpy(zero_copy_only=False))
    inside = shapely.point_on_surface(metres)
    nearest = shapely.STRtree(ground).nearest(inside)
    out: dict[str, list] = {}
    with ThreadPoolExecutor(2) as pool:
        jobs = [
            pool.submit(_part_streets, build_dir.parent / parts[p], codes[mine], metres[mine])
            for p in range(len(parts))
            if len(mine := np.flatnonzero(nearest == p))
        ]
        for job in jobs:
            out.update(job.result())
    return out


def _around(codes: list[str], shapes: np.ndarray, count: dict[str, int]) -> dict[str, list]:
    """{code: the neighbours with the most cameras}, arrondissements and cities included."""
    touch: dict[str, set[str]] = defaultdict(set)
    a, b = shapely.STRtree(shapes).query(shapes, predicate="intersects")
    for i, j in zip(a, b, strict=True):
        one, other = codes[i], codes[j]
        if one == other:
            continue
        home, there = places.city_of(one), places.city_of(other)
        # Within one city, its arrondissements; from outside, or for the whole city, the city.
        touch[one].add(other if home == there else there)
        if home != there:
            touch[home].add(there)
    return {
        code: sorted((n for n in near if count.get(n)), key=lambda n: (-count[n], n))[:AROUND]
        for code, near in touch.items()
    }


def with_page(build_dir: Path) -> list[str]:
    """The codes of the places that have a page: quickly, for their pictures to start."""
    table = pq.read_table(
        Path(build_dir) / "areas.parquet",
        columns=["level", "code", "camera_count"],
        filters=pc.field("level").isin(["commune", "departement"]),
    )
    count: dict[str, int] = defaultdict(int)
    for r in table.to_pylist():
        big = r["level"] == "departement"
        for code in {r["code"], places.city_of(r["code"])}:
            count[code] += LEAST if big else int(r["camera_count"] or 0)
    return sorted((c for c, n in count.items() if n >= LEAST), key=lambda c: (len(c), c))


def _date(build_dir: Path) -> str:
    """The build's data date: written by a merge of regions (lacarte.merge), else the last edit of
    a camera, as the build's own ages count (lacarte.aggregate.data_date)."""
    written = build_dir / "data_date.txt"
    if written.exists():
        return written.read_text().strip()
    from lacarte import aggregate

    cams = pq.read_table(build_dir / "cameras.parquet", columns=["osm_timestamp"]).to_pandas()
    return aggregate.data_date(cams).isoformat()


def read(build_dir: Path) -> dict:
    """The facts of every place of the build that has a page, and the names of the others."""
    build_dir = Path(build_dir)
    meta = json.loads((build_dir / "tiles" / "meta.json").read_text())
    table = pq.read_table(
        build_dir / "areas.parquet",
        columns=["level", "code", "name", "dep", "filmed_ratio_cautious", "geometry", *NUMBERS],
    )
    geometry = shapely.from_wkb(table["geometry"].to_numpy(zero_copy_only=False))
    rows = table.drop_columns(["geometry"]).to_pylist()
    units = [i for i, r in enumerate(rows) if r["level"] == "commune"]
    by_code = {rows[i]["code"]: [i] for i in units}
    for city, prefix in places.CITIES.items():
        of = [i for i in units if rows[i]["code"].startswith(prefix)]
        if of and city not in by_code:
            by_code[city] = [i for i in of if places.city_of(rows[i]["code"]) == city]
    panels: dict[str, dict] = {}
    for r in rows:
        if r["level"] == "departement":
            file = build_dir / "jeu" / "places" / f"{r['code']}.json"
            panels[r["code"]] = json.loads(file.read_text())
            if panels[r["code"]]["build_id"] != meta["build_id"]:
                raise SystemExit(f"{file}: another build's (lacarte-jeu tables)")

    count = {c: int(sum(rows[i]["camera_count"] or 0 for i in of)) for c, of in by_code.items()}
    codes = np.array([rows[i]["code"] for i in units], dtype=object)
    shapes = geometry[units]
    around = _around(list(codes), shapes, count)
    filmed = np.array([count[c] > 0 for c in codes])
    streets = _streets(build_dir, codes[filmed], shapes[filmed])
    for city, of in by_code.items():
        if len(of) > 1:
            # One name in several arrondissements is one street of the city.
            merged: dict[str, set[str]] = defaultdict(set)
            for i in of:
                for name, cameras in streets.get(rows[i]["code"], []):
                    merged[name] |= cameras
            streets[city] = [[n, c] for n, c in merged.items()]

    communes, names = {}, {}
    for code, of in by_code.items():
        dep = rows[of[0]]["dep"]
        panel = panels[dep]["communes"].get(code, {})
        name = places.short_name(panel.get("name") or rows[of[0]]["name"])
        names[code] = name
        if count[code] < LEAST:
            continue
        communes[code] = {
            "name": name,
            "dep": dep,
            "dep_name": panels[dep]["departement"]["name"],
            **_figures([rows[i] for i in of]),
            "per_1000": panel.get("per_1000"),
            "centre": _bounds(geometry[of]),
            "streets": _top(streets.get(code, [])),
            "around": [
                [n, count[n], panels[_dep_of(n, rows, by_code)]["communes"].get(n, {})
                 .get("per_1000")]
                for n in around.get(code, [])
            ],
            "parts": sorted(rows[i]["code"] for i in of) if len(of) > 1 else [],
        }  # fmt: skip
    departements = {}
    for i, r in enumerate(rows):
        if r["level"] != "departement":
            continue
        panel = panels[r["code"]]["departement"]
        departements[r["code"]] = {
            "name": r["name"],
            **_figures([r]),
            "per_1000": panel.get("per_1000"),
            "centre": _bounds(geometry[[i]]),
        }
    return {
        "version": VERSION,
        "build_id": meta["build_id"],
        "date": _date(build_dir),
        "communes": dict(sorted(communes.items())),
        "departements": dict(sorted(departements.items())),
        "names": dict(sorted(names.items())),
    }


def _dep_of(code: str, rows: list[dict], by_code: dict[str, list[int]]) -> str:
    return rows[by_code[code][0]]["dep"]


def _code_digest() -> str:
    here = Path(__file__).parent
    parts = [(here / f).read_bytes() for f in ("facts.py", "places.py")]
    return hashlib.sha256(b"".join(parts)).hexdigest()[:16]


def load(build_dir: Path, work: Path) -> dict:
    """The facts, worked out once a build."""
    build_id = json.loads((Path(build_dir) / "tiles" / "meta.json").read_text())["build_id"]
    kept, code = work / "facts.json", _code_digest()
    if kept.exists():
        facts = json.loads(kept.read_text())
        if facts.get("build_id") == build_id and facts.get("code") == code:
            return facts
    facts = {"code": code, **read(build_dir)}
    date.fromisoformat(facts["date"])
    work.mkdir(parents=True, exist_ok=True)
    tmp = kept.with_suffix(".new")
    tmp.write_text(json.dumps(facts, ensure_ascii=False))
    tmp.replace(kept)
    return facts
