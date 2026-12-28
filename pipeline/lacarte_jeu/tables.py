"""What a camera's rarity needs beyond its own properties, from a region's build (read
only): the national table of pairs (kind, owner class) and their steps, and per commune
its surveyed lines, its lines (6 × cameras), its little-surveyed flag and its cameras per
kind. Written as <build>/jeu/tables.json by `lacarte-jeu tables`; the API and the browser
read it beside the tiles (its `build_id` is the tiles' meta.json's).

A commune is the map's unit (areas.parquet `commune` rows: a municipal arrondissement in
Paris, Lyon and Marseille; `parents` gives their commune). Cameras are placed in it as the
build places them (lacarte.admin.assign_points with the region's rescue distance), and
the counts are checked against areas.parquet's."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from lacarte_jeu import points, rarity, rules

VERSION = 1
COMMUNE_FIELDS = ["surveyed", "lines", "little_surveyed", "by_kind"]


def build_id(build_dir: Path) -> str:
    return json.loads((build_dir / "tiles" / "meta.json").read_text())["build_id"]


def load_cameras(build_dir: Path, region_name: str):
    """The mapped cameras (not verified gone, as the areas count them) with their commune
    code (`commune`), in the build's metric CRS."""
    import geopandas as gpd
    import numpy as np
    import pyarrow.parquet as pq

    from lacarte import admin, apply, regions

    path = build_dir / "cameras_applied.parquet"
    if not path.exists():
        path = build_dir / "cameras.parquet"
    cols = [
        "camera_id",
        "kind",
        "kind_certainty",
        "operator_class",
        "height_certainty",
        "direction_certainty",
        "tilt_deg",
        "is_camera",
        "gone",
        "geometry",
    ]
    have = set(pq.read_schema(path).names)  # `gone` only after the apply stage
    cams = gpd.read_parquet(path, columns=[c for c in cols if c in have])
    cams = cams[cams.is_camera & ~apply.gone(cams)].reset_index(drop=True)
    areas = gpd.read_parquet(
        build_dir / "areas.parquet",
        columns=[
            "level",
            "code",
            "name",
            "parent",
            "camera_count",
            *[f"n_kind_{k}" for k in rules.game()["rarity"]["kinds"]["values"]],
            "geometry",
        ],
    )
    units = areas[areas.level == "commune"].reset_index(drop=True).to_crs(cams.crs)
    rescue_m = admin.camera_rescue_m(regions.load(region_name))
    unit, _ = admin.assign_points(cams.geometry.values, units, rescue_m)
    cams["commune"] = np.where(unit >= 0, units.code.to_numpy()[np.maximum(unit, 0)], None)
    units.attrs["rescue_m"] = rescue_m
    return cams, units


def known_columns(cams) -> list[dict[str, bool]]:
    """known_from_tile's informations from the build's columns, as the tiles write them
    (kc, o, hc, dc, t: lacarte.tiles._camera_features)."""
    tilt = cams.tilt_deg.notna() if "tilt_deg" in cams else [False] * len(cams)
    return [
        {"position": True, "shape": s, "owner": o, "height": h, "direction": d, "tilt": bool(t)}
        for s, o, h, d, t in zip(
            cams.kind_certainty.ne("default"),
            cams.operator_class.ne("unknown"),
            cams.height_certainty.ne("default"),
            cams.direction_certainty.ne("default"),
            tilt,
            strict=True,
        )
    ]


def compute(build_dir: Path, region_name: str) -> dict[str, Any]:
    return compute_all(build_dir, region_name)[0]


def compute_all(build_dir: Path, region_name: str) -> tuple[dict[str, Any], dict, bytes]:
    """tables.json's content, and the API's own files (camera_index): cameras.json's and
    units.wkb's."""
    cams, units = load_cameras(build_dir, region_name)
    t = tables_of(cams, units, build_dir, region_name)
    index, shapes = camera_index(cams, units, t["build_id"])
    index["departements"] = departement_names(build_dir)
    return t, index, shapes


def departement_names(build_dir: Path) -> dict[str, str]:
    """Each département's name by its number (« 93 », « 2A »), for the search."""
    import pandas as pd

    areas = pd.read_parquet(build_dir / "areas.parquet", columns=["level", "code", "name"])
    deps = areas[areas.level == "departement"]
    return {str(c): str(n) for c, n in sorted(zip(deps.code, deps.name, strict=True))}


def tables_of(cams, units, build_dir: Path, region_name: str) -> dict[str, Any]:
    r = rules.game()["rarity"]
    kinds, classes = r["kinds"]["values"], r["owner_classes"]["values"]
    unknown_kinds = set(cams.kind) - set(kinds)
    if unknown_kinds:
        raise ValueError(f"kinds outside rules/game.yaml: {sorted(unknown_kinds)}")
    cams["surveyed"] = [
        points.surveyed_count(points.line_states(k, known))
        for k, known in zip(cams.kind, known_columns(cams), strict=True)
    ]
    total = len(cams)
    counts = cams.groupby(["kind", "operator_class"]).size()
    pair_counts = {k: {c: int(counts.get((k, c), 0)) for c in classes} for k in kinds}
    pairs = {
        k: {c: rarity.frequency_step(n, total) for c, n in row.items()}
        for k, row in pair_counts.items()
    }
    placed = cams[cams.commune.notna()]
    by_kind = placed.groupby(["commune", "kind"]).size().unstack(fill_value=0)
    by_kind = by_kind.reindex(columns=kinds, fill_value=0)
    surveyed = placed.groupby("commune").surveyed.sum()
    communes = {}
    for code in sorted(by_kind.index):
        n_cams = int(by_kind.loc[code].sum())
        s, lines = int(surveyed[code]), 6 * n_cams
        communes[code] = [
            s,
            lines,
            int(rarity.is_little_surveyed(s, lines)),
            [int(x) for x in by_kind.loc[code]],
        ]
    check_against_areas(units, communes, kinds)
    tables = {
        "version": VERSION,
        "region": region_name,
        "build_id": build_id(build_dir),
        "kinds": kinds,
        "owner_classes": classes,
        "cameras": total,
        "pair_counts": pair_counts,
        "pairs": pairs,
        "commune_fields": COMMUNE_FIELDS,
        "communes": communes,
        "parents": {
            str(c): str(p)
            for c, p in zip(units.code, units.parent, strict=True)
            if isinstance(p, str) and p
        },
    }
    steps = [
        rarity.commune_rarity(k, c, m, tables)
        for k, c, m in zip(cams.kind, cams.operator_class, cams.commune, strict=True)
    ]
    tables["summary"] = {
        "unplaced": int(cams.commune.isna().sum()),
        "communes_little_surveyed": sum(row[2] for row in communes.values()),
        "cameras_in_little_surveyed": sum(row[1] // 6 for row in communes.values() if row[2]),
        "cameras_per_step": {s: steps.count(s) for s in rarity.steps()},
        "cameras_per_pair_step": {
            s: sum(n for k in kinds for c, n in pair_counts[k].items() if pairs[k][c] == s)
            for s in rarity.steps()
        },
    }
    return tables


def check_against_areas(units, communes: dict, kinds: list[str]) -> None:
    """The per-commune counts equal the build's own (areas.parquet camera_count and
    n_kind_*): the cameras are placed as the build placed them."""
    for row in units.itertuples(index=False):
        mine = communes.get(row.code)
        want = [int(getattr(row, f"n_kind_{k}") or 0) for k in kinds]
        got = mine[3] if mine else [0] * len(kinds)
        if got != want or sum(got) != int(row.camera_count or 0):
            raise ValueError(f"commune {row.code}: {got} cameras by kind, the build {want}")


def write(tables: dict, out_dir: Path) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / "tables.json"
    path.write_text(json.dumps(tables, ensure_ascii=False, separators=(",", ":")) + "\n")
    return path


# --- the API's files: where each camera stands, and the communes' shapes -----------------
# The API places a camera in its commune as the build placed it (the tiles' cameras, by id)
# and an added camera in the commune its point falls in (with the build's rescue distance):
# cameras.json (the codes, the units' names, an index of units.wkb) and units.wkb (each
# unit's outline, simplified by SIMPLIFY_M, in INDEX_CRS, read one unit at a time). The
# browser reads neither. `cameras.commune` in the database holds a unit's name, which is
# not unique nationally: never the key. units.wkb: each unit's WKB, zlib-compressed, one
# after the other, at the index's offset and length (France: 27 MB for 34,788 units).
INDEX_VERSION = 1
INDEX_CRS = 2154  # the contributions' (contributions.geom)
SIMPLIFY_M = 10.0
INDEX_FIELDS = ["code", "xmin", "ymin", "xmax", "ymax", "offset", "length"]


def parent_names(units) -> dict[str, str]:
    """A municipal arrondissement's commune by the words its arrondissements' names share
    (« Lyon 1er Arrondissement », « Lyon 2e Arrondissement » → « Lyon »): the build has no
    row of its own for Paris, Lyon and Marseille."""
    import os

    children: dict[str, list[str]] = {}
    for name, parent in zip(units.name, units.parent, strict=True):
        if isinstance(parent, str) and parent and isinstance(name, str):
            children.setdefault(parent, []).append(name)
    out = {}
    for parent, names in children.items():
        prefix = os.path.commonprefix(names) if len(names) > 1 else names[0].split(" ")[0]
        out[parent] = prefix.rsplit(" ", 1)[0].strip() if " " in prefix else prefix.strip()
    return out


def camera_index(cams, units, build: str) -> tuple[dict[str, Any], bytes]:
    """cameras.json's content (each commune's cameras by id, every unit's name, the parent
    communes' names, the rescue distance, the shapes' index) and units.wkb's bytes."""
    import math
    import zlib

    import shapely

    by_commune: dict[str, list[str]] = {}
    for cam, code in zip(cams.camera_id, cams.commune, strict=True):
        if isinstance(code, str):
            by_commune.setdefault(code, []).append(str(cam))
    metric = units.to_crs(INDEX_CRS) if units.crs.to_epsg() != INDEX_CRS else units
    shapes = shapely.simplify(metric.geometry.values, SIMPLIFY_M, preserve_topology=True)
    shapes = shapely.set_precision(shapes, 1.0)  # whole metres: compresses three times
    blobs = [zlib.compress(b, 6) for b in shapely.to_wkb(shapes)]
    index, offset = [], 0
    for code, shape, blob in zip(metric.code, shapes, blobs, strict=True):
        xmin, ymin, xmax, ymax = shape.bounds
        index.append([str(code), math.floor(xmin), math.floor(ymin), math.ceil(xmax),
                      math.ceil(ymax), offset, len(blob)])  # fmt: skip
        offset += len(blob)
    return {
        "version": INDEX_VERSION,
        "build_id": build,
        "crs": INDEX_CRS,
        "rescue_m": float(units.attrs.get("rescue_m", 0.0)),
        "communes": {c: sorted(ids) for c, ids in sorted(by_commune.items())},
        "names": {str(c): str(n) for c, n in zip(units.code, units.name, strict=True)},
        "parent_names": parent_names(units),
        "index_fields": INDEX_FIELDS,
        "index": index,
    }, b"".join(blobs)


def write_index(index: dict, shapes: bytes, out_dir: Path) -> Path:
    """cameras.json and units.wkb, the API's (deploy/deploy.sh sends them with its release)."""
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "units.wkb").write_bytes(shapes)
    path = out_dir / "cameras.json"
    path.write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")) + "\n")
    return path


# --- the commune and département panels (jeu/places/<département>.json) -------------------
# Population and intercommunality come from the register's copy of the API Découpage
# administratif (lacarte_registre.communes: data/registre/national/communes.json), read for
# those fields only. The register counts by commune: Paris, Lyon and Marseille are one
# commune there and their arrondissements the map's units (web/src/arrondissements.ts); an
# arrondissement's entry names its `parent`, whose entry holds the commune's figures. Its own
# population (INSEE's, which that API does not give) is IGN ADMIN EXPRESS's, the source of its
# outline, and its rank is among its city's arrondissements (`city`).
PLACES_SOURCE = Path("data") / "registre" / "national" / "communes.json"
ARRONDISSEMENTS_SOURCE = "data/src/admin-express-*/arrondissement_municipal.parquet"


def arrondissements_source(root: Path) -> Path | None:
    """The latest ADMIN EXPRESS file of the municipal arrondissements, None when absent."""
    return max(root.glob(ARRONDISSEMENTS_SOURCE), default=None)


def arrondissement_populations(path: Path | None) -> dict[str, int]:
    """INSEE code of a municipal arrondissement -> its population; empty without the file."""
    if path is None:
        return {}
    import pyarrow.parquet as pq

    rows = pq.read_table(path, columns=["code_insee", "population"]).to_pylist()
    return {r["code_insee"]: int(r["population"]) for r in rows if r["population"]}


def epci_kind(name: str) -> str | None:
    """The intercommunality's kind from its name as the API writes it: « CC … »
    (communauté de communes), « CA … », « CU … », a métropole; None otherwise."""
    prefix = name.split(" ", 1)[0]
    if prefix in ("CC", "CA", "CU"):
        return prefix.lower()
    return "metropole" if "étropole" in name or "etropole" in name.lower() else None


def per_1000(cameras: int, population: int | None) -> float | None:
    """Cameras per 1,000 inhabitants to the tenth, rounded half up as web/src/placedata.ts
    per1000 does; None without a population (« non lu »)."""
    if not population:
        return None
    return (10_000 * cameras * 2 + population) // (2 * population) / 10


def rank_by_ratio(members: dict[str, tuple[int, int]]) -> dict[str, tuple[int, int]]:
    """Per member with a population: (its rank by cameras per inhabitant, 1 the most, ties
    sharing the better rank; the members with a population). Exact, on whole numbers."""
    rated = {k: v for k, v in members.items() if v[1] > 0}
    out = {}
    for k, (n, pop) in rated.items():
        r = 1 + sum(1 for m, (n2, pop2) in rated.items() if m != k and n2 * pop > n * pop2)
        out[k] = (r, len(rated))
    return out


def compute_places(
    build_dir: Path, tables: dict, source: Path, arrondissements: Path | None = None
) -> dict[str, dict]:
    """Per département of the build: its communes' figures and its own (see the module's
    PLACES_SOURCE; `arrondissements`: arrondissements_source's file); every missing value
    None, never 0. With where the map frames each area it draws (`frame`: west, south, east,
    north, tiles/areas.json's), so that opening one does not read the whole country's."""
    import datetime as dt

    import pyarrow.parquet as pq

    src = json.loads(source.read_text())
    index = build_dir / "tiles" / "areas.json"
    frames = json.loads(index.read_text()) if index.exists() else {}
    areas = pq.read_table(
        build_dir / "areas.parquet", columns=["level", "code", "name", "dep", "parent"]
    ).to_pylist()
    deps = {a["code"]: a["name"] for a in areas if a["level"] == "departement"}
    units = [a for a in areas if a["level"] == "commune"]
    src_communes = src["communes"]
    # The map's figures per unit, then per commune of the register (arrondissements summed).
    fig: dict[str, list[int]] = {}
    for u in units:
        row = tables["communes"].get(u["code"])
        s, lines = (row[0], row[1]) if row else (0, 0)
        for code in {u["code"], u["parent"] or u["code"]}:
            acc = fig.setdefault(code, [0, 0])
            acc[0] += s
            acc[1] += lines
    unit_dep = {u["code"]: u["dep"] for u in units}
    arr_pop = arrondissement_populations(arrondissements)

    def population(code: str) -> int | None:
        pop = (src_communes.get(code) or {}).get("pop") or arr_pop.get(code)
        return int(pop) if pop else None

    def cameras(code: str) -> int:
        return fig.get(code, [0, 0])[1] // 6

    # Intercommunalities: every member commune of the source, ranked nationally.
    members: dict[str, dict[str, tuple[int, int]]] = {}
    for code, c in src_communes.items():
        if c.get("epci") and c.get("dep") in deps:
            members.setdefault(c["epci"], {})[code] = (cameras(code), population(code) or 0)
    epci_rank = {e: rank_by_ratio(m) for e, m in members.items()}
    # A city's arrondissements, ranked among themselves.
    cities: dict[str, dict[str, tuple[int, int]]] = {}
    for u in units:
        if u["parent"]:
            code = u["code"]
            cities.setdefault(u["parent"], {})[code] = (cameras(code), population(code) or 0)
    city_rank = {c: rank_by_ratio(m) for c, m in cities.items()}

    def entry(code: str, name: str, parent: str | None) -> dict[str, Any]:
        s, lines = fig.get(code, [0, 0])
        pop = population(code)
        c = src_communes.get(code) or {}
        epci = None
        if not parent and c.get("epci"):
            r = epci_rank.get(c["epci"], {}).get(code)
            name_e = src["epcis"].get(c["epci"])
            epci = {
                "code": c["epci"],
                "name": name_e,
                "kind": epci_kind(name_e) if name_e else None,
                "rank": r[0] if r and r[1] > 1 else None,
                "of": r[1] if r and r[1] > 1 else None,
            }
        out = {
            "name": name,
            "cameras": lines // 6,
            "surveyed": s,
            "lines": lines,
            "population": pop,
            "per_1000": per_1000(lines // 6, pop),
            "epci": epci,
        }
        if parent:
            r = city_rank.get(parent, {}).get(code)
            out["parent"] = parent
            out["city"] = {
                "rank": r[0] if r and r[1] > 1 else None,
                "of": r[1] if r and r[1] > 1 else None,
            }
        if code in frames:
            out["frame"] = frames[code][2]
        return out

    by_dep: dict[str, dict[str, Any]] = {d: {} for d in deps}
    for code, c in src_communes.items():
        if c.get("dep") in by_dep:
            by_dep[c["dep"]][code] = entry(code, c["nom"], None)
    for u in units:
        if u["parent"]:
            by_dep[u["dep"]][u["code"]] = entry(u["code"], u["name"], u["parent"])
        elif u["code"] not in by_dep[u["dep"]]:  # a map unit the source does not list
            by_dep[u["dep"]][u["code"]] = entry(u["code"], u["name"], None)
    dep_totals = {}
    for d in deps:
        codes = [u["code"] for u in units if unit_dep[u["code"]] == d]
        s = sum(fig.get(c, [0, 0])[0] for c in codes)
        lines = sum(fig.get(c, [0, 0])[1] for c in codes)
        pops = [population(c) for c, x in src_communes.items() if x.get("dep") == d]
        pop = sum(p for p in pops if p) or None
        dep_totals[d] = {"cameras": lines // 6, "surveyed": s, "lines": lines, "population": pop}
    dep_rank = rank_by_ratio(
        {d: (t["cameras"], t["population"] or 0) for d, t in dep_totals.items()}
    )
    when = dt.date.fromtimestamp(source.stat().st_mtime).isoformat()
    sources = [
        {"data": "cameras", "name": "OpenStreetMap contributors", "licence": "ODbL 1.0"},
        {
            "data": "population, intercommunality",
            "name": "API Découpage administratif (geo.api.gouv.fr), INSEE's COG",
            "licence": "Licence Ouverte 2.0",
            "read": when,
        },
    ]
    if arr_pop:
        sources.append(
            {
                "data": "population of the municipal arrondissements",
                "name": "IGN ADMIN EXPRESS COG CARTO, INSEE's census",
                "licence": "Licence Ouverte 2.0",
            }
        )
    out = {}
    for d, communes in by_dep.items():
        t = dep_totals[d]
        r = dep_rank.get(d)
        out[d] = {
            "version": VERSION,
            "build_id": tables["build_id"],
            "departement": {
                "code": d,
                "name": deps[d] or src["departements"].get(d),
                **t,
                "per_1000": per_1000(t["cameras"], t["population"]),
                "rank": r[0] if r else None,
                "of": r[1] if r else None,
                **({"frame": frames[d][2]} if d in frames else {}),
            },
            "communes": dict(sorted(communes.items())),
            "sources": sources,
        }
    return out


def write_places(places: dict[str, dict], out_dir: Path) -> int:
    """jeu/places/<département>.json, one per département; the total size in bytes."""
    d = out_dir / "places"
    d.mkdir(parents=True, exist_ok=True)
    size = 0
    for code, data in places.items():
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"
        (d / f"{code}.json").write_text(text, encoding="utf-8")
        size += len(text.encode())
    return size
