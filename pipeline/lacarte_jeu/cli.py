"""`lacarte-jeu` (`python -m lacarte_jeu.cli`):

- `tables --region R [--build DIR] [--out DIR]`: the rarity tables of a region's build
  (read only; default data/build/<R>), written as DIR/tables.json (default
  data/build/<R>/jeu/).
- `rules-json [--check]`: web/src/go/game/rules.json, the browser's copy of rules/game.yaml
  and rules/names.yaml; `--check` fails when it differs.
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


def tables(region: str, build: Path | None, out: Path | None) -> int:
    from lacarte import regions
    from lacarte_jeu import tables as t

    build_dir = build or regions.load(region).build_dir
    result = t.compute(build_dir, region)
    path = t.write(result, out or build_dir / "jeu")
    s = result["summary"]
    print(
        f"{path}: {path.stat().st_size:,} bytes, {result['cameras']:,} cameras, "
        f"{len(result['communes']):,} communes, {s['communes_little_surveyed']:,} little "
        f"surveyed ({s['cameras_in_little_surveyed']:,} cameras), unplaced {s['unplaced']}"
    )
    print("per step:", json.dumps(s["cameras_per_step"]))
    print("per pair step:", json.dumps(s["cameras_per_pair_step"]))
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
    rp = sub.add_parser("rules-json", help="write web/src/go/game/rules.json")
    rp.add_argument("--check", action="store_true")
    a = p.parse_args(argv)
    if a.cmd == "tables":
        return tables(a.region, a.build, a.out)
    return rules_json(a.check)


if __name__ == "__main__":
    sys.exit(main())
