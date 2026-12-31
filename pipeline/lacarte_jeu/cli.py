"""`lacarte-jeu` (`python -m lacarte_jeu.cli`):

- `tables --region R [--build DIR] [--out DIR] [--places-source FILE]`: the rarity tables
  of a region's build (read only; default data/build/<R>), written as DIR/tables.json
  (default data/build/<R>/jeu/), the API's cameras.json and units.wkb beside it (each
  camera's commune, the communes' outlines: lacarte_jeu.tables.camera_index; the names and
  postal codes the search knows, those codes from data/src/laposte-hexasmal: none when absent,
  lacarte_jeu.postcodes), and the
  commune and département panels' figures as
  DIR/places/<département>.json, with the population and intercommunalities of FILE
  (default data/registre/national/communes.json; skipped when absent) and the municipal
  arrondissements' population of data/src/admin-express-* (« non lu » when absent), what each
  commune weighs once kept on a device (lacarte_jeu.kept, with the region's basemap), and the
  communes' outlines the account's page draws as DIR/places/<département>-outlines.json
  (lacarte_jeu.outlines), and where each camera stands, for the filters, as
  DIR/places/positions.json (lacarte_jeu.positions), and the country as the map draws it from
  afar, its communes' classes, its départements and its towns, as DIR/places/france.json and
  france-public.json, its land border as border.json (lacarte_jeu.france), and the cameras that
  colour no street of the map, as DIR/places/streetless.json (lacarte_jeu.streetless), and what is
  filmed of the ways it does not measure, as DIR/places/<département>-lanes(-prudent).json
  (lacarte_jeu.lanes), and every named street, for the search, as DIR/streets.tsv.gz
  (lacarte_jeu.streets; kept when it is this build's already).
- `rules-json [--check]`: web/src/go/game/rules.json, the browser's copy of rules/game.yaml
  and rules/names.yaml; `--check` fails when it differs.
- `fields-json [--check]`: web/src/go/modifier/{optics,operators}.json, what the browser draws a
  camera's field from by itself, and the operators' names it proposes (lacarte_jeu.fields).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from lacarte_jeu import rules


def rules_json(check: bool) -> int:
    text = rules.format_json(rules.browser_rules()) + "\n"
    path = rules.BROWSER_JSON
    if check:
        same = path.exists() and json.loads(path.read_text()) == json.loads(text)
        print(f"{path}: {'up to date' if same else 'out of date, run lacarte-jeu rules-json'}")
        return 0 if same else 1
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    print(path)
    return 0


def tables(
    region: str, build: Path | None, out: Path | None, places_source: Path | None = None
) -> int:
    import pandas as pd

    from lacarte import regions
    from lacarte_jeu import (
        france,
        kept,
        lanes,
        outlines,
        positions,
        postcodes,
        streetless,
        streets,
    )
    from lacarte_jeu import tables as t

    build_dir = build or regions.load(region).build_dir
    result, index, shapes = t.compute_all(build_dir, region)
    codes = regions.ROOT / postcodes.SOURCE
    if codes.exists():
        known = index["names"].keys() | index["parent_names"].keys()
        index["postcodes"] = postcodes.read(codes, known)
    path = t.write(result, out or build_dir / "jeu")
    t.write_index(index, shapes, out or build_dir / "jeu")
    s = result["summary"]
    print(
        f"{path}: {path.stat().st_size:,} bytes, {result['cameras']:,} cameras, "
        f"{len(result['communes']):,} communes, {s['communes_little_surveyed']:,} little "
        f"surveyed ({s['cameras_in_little_surveyed']:,} cameras), unplaced {s['unplaced']}"
    )
    print(f"index: {len(index['index']):,} communes' outlines, {len(shapes):,} bytes")
    print(f"postal codes: {len(index.get('postcodes', {})):,}" + ("" if codes.exists() else
          f" (no {codes})"))  # fmt: skip
    print("per step:", json.dumps(s["cameras_per_step"]))
    print("per pair step:", json.dumps(s["cameras_per_pair_step"]))
    n, size = outlines.write_outlines(build_dir, result["build_id"], out or build_dir / "jeu")
    print(f"outlines: {n} départements, {size:,} bytes")
    size = positions.write_positions(build_dir, result["build_id"], out or build_dir / "jeu")
    print(f"positions: {size:,} bytes")
    source = places_source or regions.ROOT / t.PLACES_SOURCE
    sizes = france.write_france(build_dir, result["build_id"], out or build_dir / "jeu", source)
    print("france: " + ", ".join(f"{name} {n:,} bytes" for name, n in sizes.items()))
    r = regions.load(region)
    parts = [p.build_dir for p in regions.parts(r)] if build is None else []
    parts = parts or [build_dir]
    areas = pd.read_parquet(build_dir / "areas.parquet", columns=["code", "dep"])
    beside = lanes.write_lanes(
        build_dir, result["build_id"], out or build_dir / "jeu", parts, index["communes"],
        dict(zip(areas.code, areas.dep, strict=True)))  # fmt: skip
    print(f"lanes: {len(beside.boxes)} départements, {beside.size:,} bytes")
    size = streetless.write_streetless(
        build_dir, result["build_id"], out or build_dir / "jeu", parts,
        index["communes"], beside)  # fmt: skip
    print("streetless: " + (f"{size:,} bytes" if size else "no filmed portions, not written"))
    n, size, made = streets.write_streets(
        result["build_id"], out or build_dir / "jeu", parts, index, shapes)  # fmt: skip
    print(f"streets: {n:,} named, {size:,} bytes" + ("" if made else ", made already")
          if size else "streets: no ways, not written")  # fmt: skip
    if not source.exists():
        print(f"places: no {source}, the panels' files are not written")
        return 0
    arrondissements = t.arrondissements_source(regions.ROOT)
    places = t.compute_places(build_dir, result, source, arrondissements)
    basemap = kept.basemap_of(region, regions.ROOT)
    if basemap and (build_dir / "tiles" / "streets.pmtiles").exists():
        held = kept.archives(build_dir / "tiles", basemap)
        n = kept.weigh(places, held, out or build_dir / "jeu")
        print(f"kept without network: {n:,} communes weighed, {basemap.name} read")
    else:
        print("kept without network: no basemap or tiles, « garder hors ligne » is not offered")
    size = t.write_places(places, out or build_dir / "jeu")
    print(f"places: {len(places)} départements, {size:,} bytes")
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(
        prog="lacarte-jeu",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    sub = p.add_subparsers(dest="cmd", required=True)
    tp = sub.add_parser("tables", help="rarity tables of a region's build")
    tp.add_argument("--region", required=True)
    tp.add_argument("--build", type=Path, help="the build directory (default data/build/R)")
    tp.add_argument("--out", type=Path, help="output directory (default <build>/jeu)")
    tp.add_argument("--places-source", type=Path, help="the communes file (population, EPCI)")
    rp = sub.add_parser("rules-json", help="write web/src/go/game/rules.json")
    rp.add_argument("--check", action="store_true")
    fp = sub.add_parser("fields-json", help="write web/src/go/modifier/{optics,operators}.json")
    fp.add_argument("--check", action="store_true")
    a = p.parse_args(argv)
    if a.cmd == "tables":
        return tables(a.region, a.build, a.out, a.places_source)
    if a.cmd == "fields-json":
        from lacarte_jeu import fields

        return fields.fields_json(a.check)
    return rules_json(a.check)


if __name__ == "__main__":
    sys.exit(main())
