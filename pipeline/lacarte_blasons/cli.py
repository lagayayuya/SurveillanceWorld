"""`lacarte-blasons fetch|build|check` (`python -m lacarte_blasons.cli`): see __init__.py."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import lacarte_blasons as blasons
from lacarte import regions


def _log(line: str) -> None:
    print(line, flush=True)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="lacarte-blasons")
    sub = ap.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fetch", help="Wikidata, Commons and the kept rasters, into raw/")
    f.add_argument("--region", required=True)
    f.add_argument("--build-dir", type=Path, help="the built region (default data/build/<r>)")
    f.add_argument("--root", type=Path, default=blasons.ROOT)
    f.add_argument("--no-images", action="store_true", help="stop before the rasters")
    f.add_argument("--hours", type=float, help="stop the rasters after this long")
    m = sub.add_parser("armorial", help="Armorial de France, for what the built site/ lacks")
    m.add_argument("--region", required=True)
    m.add_argument("--build-dir", type=Path, help="the built region (default data/build/<r>)")
    m.add_argument("--root", type=Path, default=blasons.ROOT)
    m.add_argument("--minutes", type=float, help="stop asking after this long")
    b = sub.add_parser("build", help="pixelate the cache into site/")
    b.add_argument("--root", type=Path, default=blasons.ROOT)
    b.add_argument("--sheet", action="store_true", help="also draw planche.png")
    c = sub.add_parser("check", help="verify a site folder")
    c.add_argument("site", type=Path, nargs="?", default=blasons.ROOT / "site")
    a = ap.parse_args(argv)

    if a.cmd == "fetch":
        from lacarte_blasons import fetch, net

        build_dir = a.build_dir or regions.BUILD_ROOT / a.region
        return fetch.run(
            a.root / "raw",
            build_dir,
            net.Polite(log=_log),
            images=not a.no_images,
            hours=a.hours,
            log=_log,
        )
    if a.cmd == "armorial":
        from lacarte_blasons import armorial

        build_dir = a.build_dir or regions.BUILD_ROOT / a.region
        return armorial.run(a.root, build_dir, minutes=a.minutes, log=_log)
    if a.cmd == "build":
        from lacarte_blasons import site

        sheet = a.root / "planche.png" if a.sheet else None
        site.build(a.root / "raw", a.root / "site", sheet=sheet)
        return 0
    from lacarte_blasons import site

    faults = site.check(a.site)
    for fault in faults:
        print(fault, file=sys.stderr)
    print(f"{a.site}: {'ok' if not faults else f'{len(faults)} faults'}")
    return 1 if faults else 0


if __name__ == "__main__":
    sys.exit(main())
