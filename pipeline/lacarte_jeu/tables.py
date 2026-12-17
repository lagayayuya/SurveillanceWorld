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
            "parent",
            "camera_count",
            *[f"n_kind_{k}" for k in rules.game()["rarity"]["kinds"]["values"]],
            "geometry",
        ],
    )
    units = areas[areas.level == "commune"].reset_index(drop=True).to_crs(cams.crs)
    unit, _ = admin.assign_points(
        cams.geometry.values, units, admin.camera_rescue_m(regions.load(region_name))
    )
    cams["commune"] = np.where(unit >= 0, units.code.to_numpy()[np.maximum(unit, 0)], None)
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
    cams, units = load_cameras(build_dir, region_name)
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
