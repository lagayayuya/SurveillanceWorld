"""`lacarte-pages`: the site's written pages (pages.py) and the notice of their changes (notice.py).

lacarte-pages ecrire --region france --site https://<host> [--dist web/dist] [--sans-images]
lacarte-pages prevenir --region france --site https://<host> [--essai]
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

DATA = Path("data")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="lacarte-pages", description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="cmd", required=True)
    write = sub.add_parser("ecrire", help="the pages into the site's build")
    write.add_argument("--dist", type=Path, default=Path("web/dist"))
    write.add_argument("--sans-images", action="store_true", help="no picture (a quick trial)")
    tell = sub.add_parser("prevenir", help="the changed addresses, to the engines (IndexNow)")
    tell.add_argument("--essai", action="store_true", help="say which, send nothing")
    for p in (write, tell):
        p.add_argument("--site", required=True, help="https://<host>")
        p.add_argument("--region", default="france")
        p.add_argument("--work", type=Path, help="kept between two runs (data/pages/<region>)")
    a = parser.parse_args(argv)
    work = a.work or DATA / "pages" / a.region
    if a.cmd == "prevenir":
        from lacarte_pages import notice

        paths = notice.send(work, a.site, a.essai)
        print(f"{len(paths)} addresses changed{', nothing sent' if a.essai else ' and told'}")
        return
    from lacarte_pages import pages

    start = time.monotonic()
    done = pages.run(DATA / "build" / a.region, a.dist, a.site, work, not a.sans_images)
    print(
        f"{done['communes']} communes, {done['departements']} départements, {done['texts']} texts, "
        f"{done['pictures']} pictures, {done['without']} communes without a page "
        f"({done['build_id']}), {time.monotonic() - start:.0f} s"
    )
