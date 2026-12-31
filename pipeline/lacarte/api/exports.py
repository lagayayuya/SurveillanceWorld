"""« Réglages », « exporter »: the four files an administrator takes away in one click, each
after her password (lacarte.api.app.proved) and journalled. The cameras as the map shows them
now (adds in, deleted ones out), the contributions without the accounts, the days and months
of the statistics.

Nothing in them says who: no account, pseudonym nor identifier of a contribution, no hour, no
order within a day; a name the team holds or refused, or an operator that reads as a person
(rules/names.yaml), is left out, as on the site. A CSV is made for a French spreadsheet: `;`
between the cells, a decimal comma, UTF-8 with its mark. The map's data is under the ODbL:
the cameras' files carry their licence.

Read CHUNK rows at a time and sent by packets of PACKET bytes: a file is never whole in memory,
nor sent line by line (a browser puts the pieces together one by one, WebKit in minutes). It is
written whole to a file without a name first, one export at a time, then sent with no connection
held: the pool has four for the whole site, and a browser may stop reading for ever."""

import json
import logging
import tempfile
import threading
import time
from collections.abc import AsyncIterator, Callable, Iterable, Iterator
from datetime import date
from types import ModuleType
from typing import IO, Annotated, Literal

import anyio
from fastapi import Depends, Request
from fastapi.responses import StreamingResponse
from psycopg.errors import QueryCanceled

from lacarte.api import live, places, state, stats, written
from lacarte_jeu import names

log = logging.getLogger("lacarte.api")

CHUNK = 1000
PACKET = 64 * 1024
WAIT_S = 10.0  # for the export being written, before saying so (409 export_busy)
STATEMENT_S = 30.0  # the longest statement of one
WRITE_S = 120.0  # one written, all in all (France: 4 to 15 s)
SEND_S = 300.0  # one sent: what the page waits for it (suivi.ts EXPORT_PATIENCE)
# On the disk, the service's own (PrivateTmp): on Debian 13 /tmp is memory, the service's.
FOLDER = "/var/tmp"
LICENCE = "ODbL 1.0, © OpenStreetMap contributors"
File = Literal["cameras.csv", "cameras.geojson", "contributions.csv", "statistics.csv"]

# --- a cell --------------------------------------------------------------------------------

FORMULA = ("=", "+", "-", "@", "\t", "\r")


def cell(v) -> str:
    """A value as a spreadsheet reads it: a number with a decimal comma, a text never read as
    a formula (its first sign neutralised by an apostrophe)."""
    if v is None:
        return ""
    if isinstance(v, bool):
        return "1" if v else "0"
    if isinstance(v, (int, float)):
        return str(v).replace(".", ",")
    text = str(v)
    if text.startswith(FORMULA):
        text = "'" + text
    if any(c in text for c in ';"\n\r'):
        text = '"' + text.replace('"', '""') + '"'
    return text


def sheet(columns: Iterable[str], rows: Iterable[Iterable]) -> Iterator[str]:
    yield "\ufeff" + ";".join(columns) + "\r\n"
    for row in rows:
        yield ";".join(map(cell, row)) + "\r\n"


def packets(lines: Iterable[str]) -> Iterator[bytes]:
    """The same text, PACKET bytes at least at a time (the last one: what is left)."""
    held = bytearray()
    for line in lines:
        held += line.encode()
        if len(held) >= PACKET:
            yield bytes(held)
            held.clear()
    if held:
        yield bytes(held)


# --- the cameras ---------------------------------------------------------------------------

# The hidden list (018): deleted by the team, or taken off at someone's request.
SHOWN = "NOT EXISTS (SELECT FROM hidden_cameras h WHERE h.camera_id = {of}.camera_id)"
# What the map draws: the build's cameras and the published adds, but the hidden ones and those
# confirmed gone (state.fold), in force or taken in by a build since.
ON_MAP = f"""
FROM (SELECT camera_id FROM cameras
      UNION SELECT camera_id FROM contributions WHERE kind = 'add' AND status = 'published') m
WHERE {SHOWN.format(of="m")}
AND NOT EXISTS (SELECT FROM contributions g WHERE g.camera_id = m.camera_id
                AND g.kind = 'verify' AND g.answer = 'not_found' AND g.status IN {written.STANDING})
"""
COLUMNS = ("camera_id", "name", "lon", "lat", "kind", "kind_status", "owner", "owner_status",
           "operator", "height_m", "height_status", "direction_deg", "direction_status",
           "tilt_deg", "tilt_status", "surveyed", "street", "commune", "origin",
           "licence")  # fmt: skip


def count_cameras(conn) -> int:
    return conn.execute(f"SELECT count(*) {ON_MAP}").fetchone()[0]


def camera(st: dict, place) -> dict:
    """COLUMNS of a camera: each value with its status, as its sheet gives it."""
    ln = st["lines"]
    lon, lat = live.to_lonlat(*ln["position"]["value"])
    dirs = [round(d) for d in ln["direction"]["value"] or []]
    return {
        "camera_id": st["camera"], "name": st["name"]["value"],
        "lon": round(lon, 6), "lat": round(lat, 6),
        "kind": st["kind"], "kind_status": ln["shape"]["status"],
        "owner": ln["owner"]["value"] or "unknown", "owner_status": ln["owner"]["status"],
        "operator": operator(ln["owner"].get("name")),
        "height_m": ln["height"]["value"], "height_status": ln["height"]["status"],
        "direction_deg": ";".join(map(str, dirs)) or None,  # as OSM writes it
        "direction_status": ln["direction"]["status"],
        "tilt_deg": ln["tilt"]["value"], "tilt_status": ln["tilt"]["status"],
        "surveyed": st["surveyed"], "street": place and place.street,
        "commune": place and place.commune,
        "origin": "osm" if st["osm"] else "surveillance-go", "licence": LICENCE,
    }  # fmt: skip


def operator(name: str | None) -> str | None:
    return None if name and names.person_operator(name) else name


def cameras(conn) -> Iterator[dict]:
    """Every camera of the map, by id."""
    last = ""
    while ids := [c for (c,) in conn.execute(
            f"SELECT m.camera_id {ON_MAP} AND m.camera_id > %s ORDER BY 1 LIMIT %s",
            (last, CHUNK))]:  # fmt: skip
        states, where = state.effective_many(conn, ids), places.of(conn, ids)
        for c in ids:
            if c in states:
                yield camera(states[c], where.get(c))
        last = ids[-1]


def cameras_csv(conn) -> Iterator[str]:
    return sheet(COLUMNS, (c.values() for c in cameras(conn)))


def cameras_geojson(conn) -> Iterator[str]:
    head = {"type": "FeatureCollection", "name": "cameras", "licence": LICENCE}
    yield json.dumps(head, ensure_ascii=False)[:-1] + ', "features": ['
    sep = "\n"
    for c in cameras(conn):
        at = [c.pop("lon"), c.pop("lat")]
        c.pop("licence")
        yield sep + json.dumps(
            {"type": "Feature", "geometry": {"type": "Point", "coordinates": at},
             "properties": c}, ensure_ascii=False)  # fmt: skip
        sep = ",\n"
    yield "\n]}\n"


# --- the contributions ---------------------------------------------------------------------

# Neither the test accounts' nor what its author took back, nor anything of a hidden camera:
# whoever asked for it to go would find its place here. One confirmed gone has nothing to hide.
SENT = f"""
FROM contributions c LEFT JOIN accounts a ON a.id = c.author_id
WHERE NOT coalesce(a.test, false) AND c.status <> 'withdrawn' AND {SHOWN.format(of="c")}
"""


def count_contributions(conn) -> int:
    return conn.execute(f"SELECT count(*) {SENT}").fetchone()[0]


def contributions_csv(conn) -> Iterator[str]:
    """One line each, by day then camera: never in the order they came. A written name only
    while it is in force, and not refused on that camera whatever row says it."""
    columns = ("day", "camera_id", "kind", "answer", "direction_deg", "operator", "lon", "lat",
               "on_site", "status")  # fmt: skip

    def rows() -> Iterator[tuple]:
        with conn.cursor(name="export_contributions") as cur:
            cur.execute(
                "SELECT c.day, c.camera_id, c.kind, CASE WHEN c.kind <> 'name'"
                " OR c.status = 'published' THEN c.answer END, c.direction_deg, c.operator_name,"
                f" ST_X(c.geom), ST_Y(c.geom), c.on_site, c.status {SENT}"
                " ORDER BY c.day, c.camera_id, c.kind, c.answer, c.status")  # fmt: skip
            while found := cur.fetchmany(CHUNK):
                said = written.of_many(conn, [r[1] for r in found if r[2] == "name"])
                for day, cam, kind, answer, deg, op, x, y, on_site, status in found:
                    if kind == "name" and answer and said[cam].refused(answer):
                        answer = None
                    lon, lat = live.to_lonlat(x, y) if x is not None else (None, None)
                    yield (day.isoformat(), cam, kind, answer, deg, operator(op),
                           lon and round(lon, 6), lat and round(lat, 6), on_site,
                           status)  # fmt: skip

    return sheet(columns, rows())


# --- the statistics ------------------------------------------------------------------------


def statistics(conn, today: date, decidable: str) -> tuple[tuple[str, ...], list[tuple]]:
    """The columns, then the days and the months of « statistiques », oldest first. A day
    says its openings, its changes and its sign-ins; what splits the openings (device,
    source, step, département) is by the month only, said as the screen says it
    (stats.said): « <10 » under the floor (rules/stats.yaml min_openings) and for a whole
    month under it, else to the nearest ten. The adds received are a total, as counted. A
    counter is blank before its counting began, never 0."""
    conf = stats.rules()
    floor = conf["min_openings"]
    under = f"<{floor}"
    window = stats.months_back(today, conf["blocks"]["months"]["months"])
    first = window[0]
    daily = stats.every_day(conn, first, today)
    kept = stats.folded_months(conn, first)
    since = {g: day for g, (day, _) in stats.counting_since(conn).items()}
    old = [(c, c) for c in stats.COUNTERS]
    new = [
        ("phone", "phone"),
        ("computer", "computer"),
        ("sheet_opened", "sheet"),
        ("add_pressed", "add"),
        ("send_pressed", "send"),
        ("add_received", None),  # read in the contributions (stats.adds_received)
    ]
    words = ("direct", "search", "assistant", *conf["sources"], "other")
    new += [(f"from_{s}", f"from:{s}") for s in words]
    received, decided = stats.activity(conn, first, today, decidable)
    signups = {r["month"]: r["signups"] for r in stats.months(
        conn, today, conf["blocks"]["months"])["rows"]}  # fmt: skip

    by_month: dict[date, dict[str, int]] = {m: dict(kept.get(m, {})) for m in window}
    for d, counts in daily.items():
        for counter, n in counts.items():
            month = by_month[d.replace(day=1)]
            month[counter] = month.get(counter, 0) + n

    def figures(counts: dict, start: date, began: date | None) -> list:
        return [None if began is None or start < began else counts.get(c, 0) for _, c in old]

    of = {d: (figures(daily.get(d, {}), d, since[stats.MAP]), received.get(d, 0),
              decided.get(d, 0))
          for d in stats.days_back(today, today.toordinal() - first.toordinal() + 1)}  # fmt: skip
    # A day before the first figure says nothing.
    known = [d for d, (a, r, c) in of.items() if any(a) or r or c]

    added = since[stats.ADDED_GROUP]
    # A département has its column once a month names it.
    deps = sorted({c for counts in by_month.values()
                   if counts.get("phone", 0) + counts.get("computer", 0) >= floor
                   for c, n in counts.items() if c.startswith("dep:") and n >= floor})  # fmt: skip
    split = [*new, *((f"dep_{c[4:]}", c) for c in deps)]

    def parts(m: date) -> list:
        if added is None or m < added.replace(day=1):
            return [None] * len(split)
        counts = by_month[m]
        last = date.fromordinal(stats.months_back(date.fromordinal(m.toordinal() + 31), 1)[0]
                                .toordinal() - 1)  # fmt: skip
        received_ = stats.adds_received(conn, max(m, added), last)
        few = counts.get("phone", 0) + counts.get("computer", 0) < floor

        def cell(counter: str | None):
            if counter is None:
                return received_
            n = under if few else stats.said(counts.get(counter, 0), conf)
            return under if n == "few" else n

        return [cell(c) for _, c in split]

    days = [("day", d.isoformat(), *a, r, c, None, *[None] * len(split))
            for d, (a, r, c) in of.items() if known and d >= known[0]]  # fmt: skip
    months = []
    for m in window:
        inside = [v for d, v in of.items() if (d.year, d.month) == (m.year, m.month)]
        began = since[stats.MAP] and since[stats.MAP].replace(day=1)
        months.append(("month", stats.month_of(m), *figures(by_month[m], m, began),
                       sum(v[1] for v in inside), sum(v[2] for v in inside),
                       signups[stats.month_of(m)], *parts(m)))  # fmt: skip
    columns = ("period", "date", *(n for n, _ in old), "contributions", "decisions",
               "signups", *(n for n, _ in split))  # fmt: skip
    return columns, days + months


# --- written, then sent --------------------------------------------------------------------


class Sent(StreamingResponse):
    """A file already written, sent as fast as its browser reads and SEND_S at most, then closed
    (it has no name: nothing is left of it) whatever happened. Its length is said: cut short,
    no browser takes it for the whole file."""

    def __init__(self, file: IO[bytes], **more) -> None:
        self.file = file
        length = file.tell()
        file.seek(0)
        super().__init__(self.pieces(), **more)
        self.headers["Content-Length"] = str(length)

    async def pieces(self) -> AsyncIterator[bytes]:
        while piece := self.file.read(PACKET):
            yield piece

    async def __call__(self, scope, receive, send) -> None:
        try:
            with anyio.fail_after(SEND_S):
                await super().__call__(scope, receive, send)
        finally:
            self.file.close()


class Busy(Exception):
    """Another file is being written, this one takes too long, or the disk will not have it."""


_writing = threading.Lock()


def write_whole(api: ModuleType, lines: Callable, journal: Callable) -> IO[bytes]:
    """The file, read at one moment and `journal`ed, in a temporary file: the connection is
    back in the pool when this returns."""
    if not _writing.acquire(timeout=WAIT_S):
        raise Busy
    file = None
    try:
        end = time.monotonic() + WRITE_S
        file = tempfile.TemporaryFile(dir=FOLDER)  # noqa: SIM115 — closed once sent
        with api.pool.connection() as conn, conn.transaction():
            conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            conn.execute(f"SET LOCAL statement_timeout = {round(STATEMENT_S * 1000)}")
            for piece in packets(lines(conn)):
                if time.monotonic() > end:
                    raise Busy
                file.write(piece)
            journal(conn)
        return file
    except BaseException as e:
        if file:
            file.close()
        if isinstance(e, QueryCanceled):
            raise Busy from None
        if isinstance(e, OSError):  # the folder is full, or not ours: the site itself is well
            log.error("an export could not be written: %s", e.strerror)
            raise Busy from None
        raise
    finally:
        _writing.release()


# --- the routes ----------------------------------------------------------------------------


def install(api: ModuleType) -> None:
    """The export's route on the API's app (lacarte.api.app calls this at its end)."""
    Admin = Annotated[object, Depends(api.admin)]  # noqa: N806 — a type

    @api.app.get("/api/review/suivi/export")
    def suivi_export(file: File, request: Request, who: Admin):
        """One of the four files, after the password for it (403 reauth); journalled, with its
        number of lines. 409 export_busy: another is being written, or it takes too long."""
        api.proved(request, who, f"export:{file}")
        api.review_rate(who)
        write, media = {
            "cameras.csv": (cameras_csv, "text/csv"),
            "cameras.geojson": (cameras_geojson, "application/geo+json"),
            "contributions.csv": (contributions_csv, "text/csv"),
            "statistics.csv": (lambda conn: sheet(
                *statistics(conn, stats.paris_day(), api.DECIDABLE)), "text/csv"),
        }[file]  # fmt: skip

        def journal(conn) -> None:
            rows = (count_cameras(conn) if file.startswith("cameras")
                    else count_contributions(conn) if file.startswith("contributions")
                    else len(statistics(conn, stats.paris_day(), api.DECIDABLE)[1]))  # fmt: skip
            api.journal(conn, who, "export_csv", detail={"rows": rows, "file": file})

        try:
            whole = write_whole(api, write, journal)
        except Busy:
            api.fail(409, "export_busy")
        return Sent(whole, media_type=f"{media}; charset=utf-8", headers={
            "Content-Disposition": f'attachment; filename="{file}"',
            "Cache-Control": "no-store"})  # fmt: skip
