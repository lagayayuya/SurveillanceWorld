"""Hidden cameras, by hand: the owner adds a camera to the list the build leaves out of
every output, removes it, lists them (an administrator does the same in /revue's
« Retraits », lot 2, journalled; this CLI is not). On the server, as the deploy user (the
tables' owner), from the API release, as the accounts CLI:

    cd /srv/preview/api/current
    PYTHONPATH=pipeline .venv/bin/python -m lacarte.api.hidden list

Locally: `lacarte hidden …` (the same commands). The database: --dsn, else DB_DSN, else
`dbname=preview`. A camera's id is an OSM element's (n123, w456, r789) or an added
camera's (c and 12 hex), as the map's sheet links it. The table (migrations 018, 038) keeps the
id, the day it was added and why, nothing else, of who asked above all: added here, someone
asked for it (`asked`), whatever the team had said (`wrong`: its own « supprimer la caméra »).
The rule of a camera someone asked to take off is here, for every path of the API (ask(),
put_back()).
`lacarte contrib export` writes the list for the build, which leaves those cameras out from its
first stage: the camera goes at the next build and deploy. The API serves the list to
administrators only (GET /api/review/hidden), and leaves those cameras out of the proposals it
shows and of « À publier ».
"""

from __future__ import annotations

import argparse
import os
import sys

import psycopg

from lacarte.regions import CAMERA_ID

# --- the rule --------------------------------------------------------------------------------
#
# A camera off the map, whatever took it off (« supprimer », a request granted, a merge, its add
# undone), may be said taken off at someone's request: ask() puts it on this list, `asked`. The
# list holds it off by itself: nothing done to what was said of the camera — a request taken
# back, a change undone or published again, an account swept, a merge undone — brings it back.
# One door does, put_back(), and it opens for an `asked` camera only once the question was
# answered (`read`), else Asked. No other code takes a camera off the list
# (tests/test_asked_back.py).
#
# Outside the team nothing tells one way of leaving from another, or the reason would be read
# there: told() says of which cameras anything is told at all, for every public reading and every
# gesture of who added, changed or reported them (tests/test_off_the_map_alike.py).

ASKED_SQL = (
    "INSERT INTO hidden_cameras (camera_id, why) VALUES (%s, 'asked')"
    " ON CONFLICT (camera_id) DO UPDATE SET why = 'asked' WHERE hidden_cameras.why <> 'asked'"
)
# A line of the journal that no « défaire » reversed.
STANDS = (
    "NOT EXISTS (SELECT FROM admin_log r WHERE r.action = 'reverse'"
    " AND r.detail->'of' @> to_jsonb({line}.seq))"
)


class Asked(Exception):
    """One of these cameras was taken off at someone's request: the question comes first."""


# In SQL, of a camera ({c}): there to be shown, in the served build or by an add that stands; on
# the map; gone into another by a merge, the last word on its add.
THERE = (
    "(EXISTS (SELECT FROM cameras k WHERE k.camera_id = {c}) OR EXISTS (SELECT"
    " FROM contributions t WHERE t.camera_id = {c} AND t.kind = 'add'"
    " AND t.status NOT IN ('undone', 'rejected', 'withdrawn')))"
)
OFF = (
    "(EXISTS (SELECT FROM hidden_cameras h WHERE h.camera_id = {c}) OR EXISTS (SELECT"
    " FROM contributions g WHERE g.camera_id = {c} AND g.kind = 'verify'"
    " AND g.answer = 'not_found' AND g.status = 'published'))"
)
ON_MAP = f"({THERE} AND NOT {OFF})"
ABSORBED = (
    "EXISTS (SELECT FROM contributions t WHERE t.camera_id = {c} AND t.kind = 'add'"
    " AND t.status = 'undone' AND (SELECT e.why FROM contribution_events e"
    " WHERE e.uuid = t.uuid ORDER BY e.seq DESC LIMIT 1) = 'merge')"
)
# From each camera to the one a merge made it a part of, and on ({first}: from the first).
KEEPERS = (
    "WITH RECURSIVE up (camera, last) AS (SELECT c, c FROM unnest(%s::text[]) c UNION"
    " SELECT up.camera, l.detail->>'kept' FROM up JOIN admin_log l ON l.action = 'merge'"
    f" AND l.detail->>'dropped' = up.last AND {STANDS.format(line='l')}"
    f" AND ({{first}} OR {ABSORBED.format(c='up.last')}))"
)
KEPT_BY = KEEPERS.format(first="false")


def told(conn, cameras) -> set[str]:
    """Those of these cameras of which anything is told outside the team: on the map, or merged
    into one that is. Of the others nothing is, however they left; one merged into another is
    told of as that other is, whatever the list says of it."""
    return {c for (c,) in conn.execute(
        f"{KEPT_BY} SELECT camera FROM up GROUP BY 1 HAVING bool_or({ON_MAP.format(c='last')})",
        (sorted(set(cameras)),))}  # fmt: skip


def gone(conn, camera: str) -> bool:
    """A camera there would be, itself or the one it was merged into, but for having been taken
    off the map: « supprimée », where one that never was, or whose add was undone, is unknown."""
    return conn.execute(
        f"{KEPT_BY} SELECT NOT bool_or({ON_MAP.format(c='last')})"
        f" AND bool_or({THERE.format(c='last')}) FROM up", ([camera],)).fetchone()[0]  # fmt: skip


def merged_into(conn, cameras) -> list[str]:
    """The cameras merges made one with these (lacarte.api.merging), whichever of them stayed,
    from one to the next, and that are not on the map: the same camera, that a merge undone or
    « remettre » would show again."""
    return [c for (c,) in conn.execute(
        "WITH RECURSIVE same (camera) AS (SELECT unnest(%s::text[]) UNION"
        " SELECT CASE s.camera WHEN l.detail->>'kept' THEN l.detail->>'dropped'"
        " ELSE l.detail->>'kept' END FROM same s JOIN admin_log l ON l.action = 'merge'"
        " AND s.camera IN (l.detail->>'kept', l.detail->>'dropped')"
        f" AND {STANDS.format(line='l')})"
        f" SELECT s.camera FROM same s WHERE s.camera <> ALL(%s)"
        f" AND NOT {ON_MAP.format(c='s.camera')} ORDER BY 1",
        (list(cameras), list(cameras)))]  # fmt: skip


def hold(conn, cameras) -> None:
    """Of these cameras whose author just published their add again, those merged into one that
    was taken off the map since: they stay off with it, on the list for the same reason."""
    conn.execute(
        f"{KEEPERS.format(first='up.last = up.camera')}"
        " INSERT INTO hidden_cameras (camera_id, why) SELECT camera,"
        " CASE WHEN bool_or(EXISTS (SELECT FROM hidden_cameras h WHERE h.camera_id = last"
        " AND h.why = 'asked')) THEN 'asked' ELSE 'wrong' END FROM up WHERE last <> camera"
        f" GROUP BY 1 HAVING NOT bool_or({ON_MAP.format(c='last')})"
        " ON CONFLICT (camera_id) DO NOTHING", (sorted(set(cameras)),))  # fmt: skip


def ask(conn, cameras) -> list[str]:
    """These cameras, and those merged into them, taken off at someone's request: those the list
    did not say so of. The caller knows they are off the map, or takes them off by this."""
    return [c for c in sorted({*cameras, *merged_into(conn, cameras)})
            if conn.execute(ASKED_SQL, (c,)).rowcount]  # fmt: skip


def put_back(conn, cameras, read: bool) -> list[str]:
    """These cameras off the list. Asked, and nothing done, when someone asked to take one of
    them off and that was not `read`."""
    now = dict(conn.execute("SELECT camera_id, why FROM hidden_cameras WHERE camera_id = ANY(%s)",
                            (list(cameras),)).fetchall())  # fmt: skip
    if not read and "asked" in now.values():
        raise Asked
    conn.execute("DELETE FROM hidden_cameras WHERE camera_id = ANY(%s)", (list(now),))
    return sorted(now)


# --- the command -----------------------------------------------------------------------------


def connect(dsn: str):
    return psycopg.connect(dsn, autocommit=True)


def checked(camera_id: str) -> str:
    camera_id = camera_id.strip()
    if not CAMERA_ID.fullmatch(camera_id):
        raise SystemExit("refused: a camera id is n123, w456, r789 or c and 12 hex")
    return camera_id


def where(conn, camera_id: str) -> str:
    """What the database knows of the camera: in the served build, an add, or neither (a
    typo, or a camera of another build)."""
    if conn.execute("SELECT 1 FROM cameras WHERE camera_id = %s", (camera_id,)).fetchone():
        return "in the served build"
    if conn.execute("SELECT 1 FROM contributions WHERE camera_id = %s AND kind = 'add'",
                    (camera_id,)).fetchone():  # fmt: skip
        return "an added camera, not in the served build"
    return "unknown to the served build and to the contributions: check the id"


def add(conn, camera_id: str) -> None:
    camera_id = checked(camera_id)
    state = "hidden" if camera_id in ask(conn, [camera_id]) else "already hidden"
    print(f"{camera_id} {state} ({where(conn, camera_id)}); gone from the map at the next"
          " build and deploy")  # fmt: skip


def remove(conn, camera_id: str) -> None:
    camera_id = checked(camera_id)
    if not put_back(conn, [camera_id], read=True):
        raise SystemExit(f"{camera_id} is not hidden")
    print(f"{camera_id} no longer hidden; back on the map at the next build and deploy")


def listing(conn) -> None:
    rows = conn.execute(
        "SELECT camera_id, added_on::text, why FROM hidden_cameras ORDER BY added_on, camera_id"
    ).fetchall()
    for camera_id, added_on, why in rows:
        print(f"{camera_id}  {added_on}  {why}")
    print(f"{len(rows)} hidden camera(s)")


def parser(prog: str) -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog=prog, description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)  # fmt: skip
    p.add_argument("--dsn", help="libpq connection string (default: DB_DSN, else dbname=preview)")
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("add", help="hide a camera from the next build on").add_argument("camera_id")
    sub.add_parser("remove", help="show it again from the next build on").add_argument("camera_id")
    sub.add_parser("list", help="the hidden cameras, the day each was added and why")
    return p


def main(argv: list[str] | None = None, prog: str = "python -m lacarte.api.hidden") -> int:
    args = parser(prog).parse_args(argv)
    dsn = args.dsn or os.environ.get("DB_DSN") or "dbname=preview"
    with connect(dsn) as conn:
        if args.command == "add":
            add(conn, args.camera_id)
        elif args.command == "remove":
            remove(conn, args.camera_id)
        else:
            listing(conn)
    return 0


if __name__ == "__main__":
    sys.exit(main())
