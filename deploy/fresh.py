"""Whether the build in hand may be sent (deploy/deploy.sh), before anything is.

    python deploy/fresh.py --region R --build BUILD_ID [--dsn DSN]

What the database would export now is what the build read (lacarte.contrib.check_fresh): sent.
A validated contribution the build does not hold: refused, the map would lose it. Cameras
deleted, or put back, since the build read their list (user decision, 2026-12-28): sent when
it is the build online already, whose map does not change, the API masking each of them as it
does now (lacarte.api.state) until a build leaves them out — how many of them someone asked to
take off (migration 038) is said, to rebuild, and stops nothing; refused for another build, which
would show them again. An export made again without a build is not seen here (the files are the
database's): deploy.sh stops it before, the build's id worked out again no longer being the
tiles'. The database: --dsn, else DB_DSN on DEPLOY_TARGET.
"""

from __future__ import annotations

import argparse
import os

from lacarte import contrib, regions

REBUILD = "lacarte contrib export, then build"
# Those of the hidden list someone asked for that the build online still holds. A deploy asks
# before it migrates: a database without the reason yet (038) counts none.
ASKED_SQL = ("SELECT count(*) FROM hidden_cameras h JOIN cameras USING (camera_id)"
             " WHERE to_jsonb(h)->>'why' = 'asked';")  # fmt: skip


def verdict(region: regions.Region, build: str, dsn: str | None, ssh: str | None = None) -> str:
    """What the deploy says as it goes on; SystemExit, with what to do, when it must not."""
    stale = contrib.check_fresh(region, dsn, ssh)
    if not stale:
        return "the export is the database's: contributions and hidden cameras current"
    if stale != [region.hidden_file.name]:
        raise SystemExit("the database's validated contributions or hidden cameras differ from"
                         f" the export the build read ({', '.join(stale)}): {REBUILD}")  # fmt: skip
    online = contrib._psql_lines(dsn, ssh, "SELECT build_id FROM meta;")
    if online != [build]:
        raise SystemExit("cameras were deleted or put back since the build read their list, and"
                         f" it is not the one online: {REBUILD}")  # fmt: skip
    now = set(contrib._psql_lines(dsn, ssh, contrib.HIDDEN_SQL))
    read = regions.hidden(region)
    [asked] = contrib._psql_lines(dsn, ssh, ASKED_SQL)
    return (
        f"same build as online: {len(now - read)} camera(s) deleted since it was made,"
        f" masked by the API as now, {len(read - now)} put back, there with the next build"
        + (f"\n  {asked} taken off at someone's request still in the served data: to rebuild"
           f" ({REBUILD})" if asked != "0" else "")
    )  # fmt: skip


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--region", required=True)
    p.add_argument("--build", required=True, help="the build about to be sent (tiles/meta.json)")
    p.add_argument("--dsn", help="a local database (default: DB_DSN over ssh DEPLOY_TARGET)")
    a = p.parse_args()
    ssh = None if a.dsn else os.environ.get("DEPLOY_TARGET")
    if not a.dsn and not ssh:
        p.error("--dsn or DEPLOY_TARGET (deploy/deploy.env)")
    dsn = a.dsn or os.environ.get("DB_DSN", "dbname=preview")
    print(verdict(regions.load(a.region), a.build, dsn, ssh))


if __name__ == "__main__":
    main()
