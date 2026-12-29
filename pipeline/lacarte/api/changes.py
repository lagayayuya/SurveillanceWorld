"""« Changements », on the team page: everything that appeared on the map, the newest first, one
line per person, camera and day; what came since a member's last visit; a line's sheet, its
camera before and after.

What appeared: every change once published (undone since or not) and the old review's accepted
ones; never a request nor a name still waiting for the team (« à trancher » has them). A
change a merge took to another camera (lacarte.api.merging) is a line of the camera it is on,
at its author's day; the line of the camera it left says so.

An information, against what the camera said before (`prior`, written when it was received):
- `add`: it was missing, or assumed otherwise;
- `change`: another value was surveyed;
- `confirm`: the same value, surveyed or assumed.

« Depuis votre passage » is kept per member in numbers, never a time (suivi_marks,
suivi_looked, migration 031): everything up to a published number is seen, and above it the
lines she opened. Reading a list marks nothing: the page says what was looked at (POST
/api/review/suivi/seen). Her first reading starts her mark at yesterday's changes."""

import json
import re
from collections import Counter
from datetime import date, timedelta
from types import ModuleType
from typing import Annotated, Literal

from fastapi import Depends, Query
from pydantic import BaseModel, Field

from lacarte.api import (
    game,
    gametables,
    lifecycle,
    live,
    merging,
    moves,
    places,
    state,
    suivi,
    views,
    written,
)
from lacarte.api import score as scoring
from lacarte.regions import CAMERA_ID

PAGE = 50
WHATS = ("all", "adds", "edits", "removals", "team")
PARTS = ("all", "new", "seen")
NEAR_M = 200  # « la plus proche »: no farther
TEAM_KEY = r"^t[0-9]{1,15}$"  # a line of the team, by the number of one of its gestures
ANSWERS_MAX = 400  # lines one gesture of the page marks as looked at

# What appeared, on `contributions c`: its number is that of the change it is a copy of.
APPEARED = (
    "c.kind NOT IN ('agree', 'disagree')"
    " AND coalesce(c.answer, '') NOT IN ('unknown', 'not_visible', 'unsure')"
    " AND c.status IN ('published', 'undone', 'validated', 'applied', 'superseded')"
    f" AND {merging.SAID} AND NOT (c.kind = 'name' AND c.payload ? 'team')"
    " AND NOT (c.kind = 'name' AND c.status = 'undone' AND c.payload ? 'held' AND NOT EXISTS"
    " (SELECT FROM contribution_events e WHERE e.uuid = c.uuid AND e.action = 'restore'))"
)
NUMBER = (
    "coalesce((SELECT s.published_seq FROM contributions s WHERE s.uuid = c.merged_from),"
    " c.published_seq, 0)"
)
# An account, or none: joined and kept unique as any other (the index of suivi_looked).
NOBODY = "coalesce({}, '00000000-0000-0000-0000-000000000000')"
LINES_SQL = f"""
WITH g AS (
  SELECT c.author_id, c.camera_id, {suivi.SEEN} AS day, max({NUMBER}) AS num,
         bool_or(c.kind = 'add') AS adds,
         bool_or(c.kind = 'verify' AND c.answer = 'not_found') AS removals,
         bool_or(c.kind NOT IN ('add', 'verify')) AS edits,
         array_agg(c.uuid::text) AS uuids,
         'change:' || coalesce(c.author_id::text, '-') || ':' || c.camera_id || ':'
           || {suivi.SEEN} AS key
  FROM contributions c WHERE {APPEARED} {{rows}}
  GROUP BY c.author_id, c.camera_id, {suivi.SEEN}
), n AS (
  SELECT g.*, g.num > %(mark)s AND coalesce(l.published, 0) < g.num AS new
  FROM g LEFT JOIN suivi_looked l ON l.account_id = %(me)s
    AND {NOBODY.format("l.author_id")} = {NOBODY.format("g.author_id")}
    AND l.line = g.camera_id || ':' || g.day
)
"""
WHAT_SQL = {"all": "true", "adds": "adds", "edits": "edits AND NOT adds", "removals": "removals",
            "team": "false"}  # fmt: skip
PART_SQL = {"all": "true", "new": "new", "seen": "NOT new"}


# --- since her last visit --------------------------------------------------------------------


def marks(conn, account_id: str) -> tuple[int, int]:
    """Where she has got to: (published number, journal's number). Her first reading writes
    it: what came before yesterday is seen."""
    row = conn.execute("SELECT published, gesture FROM suivi_marks WHERE account_id = %s",
                       (account_id,)).fetchone()  # fmt: skip
    if row is not None:
        return row
    since = date.today() - timedelta(days=1)
    return conn.execute(
        "INSERT INTO suivi_marks (account_id, published, gesture) VALUES (%(who)s,"
        " coalesce((SELECT max(published_seq) FROM contributions WHERE published_on < %(d)s"
        "  AND merged_from IS NULL), 0),"
        " coalesce((SELECT max(seq) FROM admin_log WHERE day < %(d)s), 0))"
        " ON CONFLICT (account_id) DO UPDATE SET published = suivi_marks.published"
        " RETURNING published, gesture", {"who": account_id, "d": since}).fetchone()  # fmt: skip


def started(conn, who) -> None:
    """Her mark is there before the page is read at one moment (suivi.snapshot): two first
    readings at once write it once."""
    with conn.transaction():
        marks(conn, who.id)


def news(conn, account_id: str) -> dict:
    """How many lines of « changements » came since: {changes, gestures} (the others')."""
    published, gesture = marks(conn, account_id)
    [n] = conn.execute(
        LINES_SQL.format(rows="AND c.published_seq > %(mark)s")
        + " SELECT count(*) FROM n WHERE new", {"mark": published, "me": account_id}
    ).fetchone()  # fmt: skip
    [start] = conn.execute("SELECT min(day) FROM admin_log WHERE seq > %s", (gesture,)).fetchone()
    lines = suivi.team_lines(conn, start, date.today()) if start else []
    is_new = unread(conn, account_id)
    return {"changes": n, "gestures": sum(map(is_new, lines))}


def unread(conn, account_id: str):
    """Whether a line of the team (suivi.team_lines) is new to her: another's, since her mark,
    not opened. Known by the number of its last gesture: one more makes it new again."""
    seen = marks(conn, account_id)[1]
    opened = {ln for (ln,) in conn.execute(
        "SELECT line FROM suivi_looked WHERE account_id = %s AND line ~ %s", (account_id, TEAM_KEY))
    }  # fmt: skip

    def is_new(entry: dict) -> bool:
        last = entry["_lines"][0]
        return last[0] > seen and last[2] != account_id and f"t{last[0]}" not in opened

    return is_new


def looked(conn, account_id: str, lines: list[tuple[str, int]]) -> None:
    """Lines she opened, up to the number each showed (a team's: that of its last gesture),
    never past what exists. The account a line is of is written as one (deleted, its lines go
    with it), and not at all once it is gone."""
    lifecycle.accounts_stay(conn)
    published, gesture = marks(conn, account_id)
    top, last = tops(conn)
    for key, num in sorted(lines):
        team = key[0] == "t"
        num = min(num, last if team else top)
        if num <= (gesture if team else published):
            continue
        author, cam, day = (None, None, None) if team else read_key(key)
        conn.execute(
            "INSERT INTO suivi_looked (account_id, author_id, line, published)"
            " SELECT %(me)s, a.id, %(line)s, %(num)s FROM (SELECT 1) one"
            " LEFT JOIN accounts a ON a.id = %(author)s::uuid"
            " WHERE a.id IS NOT NULL OR %(author)s::uuid IS NULL"
            f" ON CONFLICT (account_id, ({NOBODY.format('author_id')}), line) DO UPDATE SET"
            " published = greatest(suivi_looked.published, EXCLUDED.published)",
            {"me": account_id, "author": author, "num": num,
             "line": key if team else f"{cam}:{day.isoformat()}"})  # fmt: skip


def tops(conn) -> tuple[int, int]:
    """The last numbers there are: (published, the journal's)."""
    return conn.execute(
        "SELECT (SELECT coalesce(max(published_seq), 0) FROM contributions),"
        " (SELECT coalesce(max(seq), 0) FROM admin_log)").fetchone()  # fmt: skip


def all_seen(conn, account_id: str, published: int, gesture: int) -> None:
    """Everything up to what a page showed is seen: never back, never past what exists."""
    marks(conn, account_id)
    top, last = tops(conn)
    conn.execute("UPDATE suivi_marks SET published = greatest(published, least(%s, %s)),"
                 " gesture = greatest(gesture, least(%s, %s)) WHERE account_id = %s",
                 (published, top, gesture, last, account_id))  # fmt: skip
    conn.execute("DELETE FROM suivi_looked l USING suivi_marks m WHERE l.account_id = %s"
                 " AND m.account_id = l.account_id AND l.published <="
                 " CASE WHEN l.line ~ %s THEN m.gesture ELSE m.published END",
                 (account_id, TEAM_KEY))  # fmt: skip


# --- what an information says ----------------------------------------------------------------


def same(line: str, value, before) -> bool:
    if before is None or value is None:
        return False
    if line == "owner":
        return value["class"] == before
    if line == "direction":
        return [round(v) for v in value] == [round(v) for v in before]
    return value == before


def said(line: str | None, value, prior: dict | None) -> str | None:
    """`add` (the line was empty or assumed, even as what is said of it now), `change` or
    `confirm`; None when nothing says what was there (the old review's rows), or for what is
    no line (an add, a sighting, a deletion)."""
    if line is None or prior is None:
        return None
    if line == "name":
        return "add" if prior.get("drawn") else "change"
    if prior.get("status") != state.SURVEYED:
        return "add"
    return "confirm" if same(line, value, prior.get("value")) else "change"


INFOS_SQL = f"""
SELECT c.uuid::text, c.kind, c.answer, c.direction_deg, c.operator_name, ST_X(c.geom),
       ST_Y(c.geom), c.prior, CASE WHEN {lifecycle.WAITS} THEN 'waiting' ELSE c.status END,
       c.undone_why, c.on_site IS TRUE, c.payload->>'name',
       c.payload->>'request' = 'remove',
       (SELECT s.camera_id FROM contributions s WHERE s.uuid = c.merged_from),
       (SELECT k.camera_id FROM contributions k WHERE k.merged_from = coalesce(c.merged_from,
         c.uuid) AND k.status = 'published' AND k.uuid <> c.uuid LIMIT 1),
       (SELECT m.detail->>'kept' FROM admin_log m WHERE c.undone_why = 'merge' AND m.action =
         'merge' AND m.detail->>'dropped' = c.camera_id ORDER BY m.seq DESC LIMIT 1)
FROM contributions c WHERE c.uuid = ANY(%s::uuid[])
ORDER BY c.kind <> 'add', {NUMBER}, c.uuid
"""
INFO_OF = {"add": "added", "verify": "seen"}


def infos(conn, uuids: list[str]) -> dict[str, dict]:
    """uuid -> what it says: `line` (one of the six, `name`; None for an add, a sighting, a
    deletion), `what` (added, seen, removed, or add / change / confirm), `value`, `before` and
    `before_status`, `m` for a move, its `status` (published, undone, waiting, accepted: the
    old review's, that no gesture undoes) and `undone_by`, `on_site`; `request` on a deletion asked
    for (« fausse ou en double »), not a camera said gone; `from` the camera a merge
    took it from, `to` the one it went to."""
    out = {}
    for (uid, kind, answer, deg, op, x, y, prior, status, why, on_site, given, request,
         source, there, into) in conn.execute(INFOS_SQL, (uuids,)):  # fmt: skip
        ln, value = state.change_value(kind, answer, deg, op, x, y)
        if kind == "add":
            ln, value = None, None
        what = said(ln, value, prior)
        if kind in INFO_OF:
            what = "removed" if state.removal(kind, answer) else INFO_OF[kind]
        i = {"uuid": uid, "what": what, "line": ln, "value": value,
             "before": (prior or {}).get("value"), "before_status": (prior or {}).get("status"),
             "status": status if status in ("published", "undone", "waiting") else "accepted",
             "on_site": on_site}  # fmt: skip
        if status in ("undone", "waiting"):
            i["undone_by"] = why
        if request:
            i["request"] = True
        if kind == "add" and given:
            i["name"] = given
        if ln == "position" and i["before"]:
            a, b = live.to_metres(*i["before"]), live.to_metres(*value)
            i["m"] = round(((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5, 1)
        if source:
            i["from"] = source
        if status == "undone" and (there or into):
            i["to"] = there or into
        out[uid] = i
    erasable(conn, out)
    return out


def erasable(conn, told: dict[str, dict]) -> None:
    """`erasable` on an add whose written name still stands: « refuser » (POST suivi/name, its
    uuid) then writes it nowhere public, the camera staying."""
    named = [uid for uid, i in told.items() if "name" in i]
    if not named:
        return
    cams = dict(conn.execute("SELECT uuid::text, camera_id FROM contributions"
                             " WHERE uuid = ANY(%s::uuid[])", (named,)))  # fmt: skip
    texts = written.of_many(conn, cams.values())
    for uid in named:
        said = texts[cams[uid]]
        stands = any(ln.uuid == uid and ln.status == "published" for ln in said.lines)
        if stands and not said.refused(told[uid]["name"]):
            told[uid]["erasable"] = True


# --- the list --------------------------------------------------------------------------------


def cameras_in(conn, area: str) -> list[str]:
    """The cameras something was said of, in a département (its code), a commune or an
    arrondissement (theirs)."""
    ids = [c for (c,) in conn.execute("SELECT DISTINCT camera_id FROM contributions")]
    tabs = gametables.get(conn)
    where = places.communes(conn, tabs, ids)
    return [c for c in ids if scoring.in_area(tabs, where.get(c), area)]


def areas(conn) -> dict:
    """« Où » and « qui »: the départements, the towns and the people something appeared by,
    the most lines first. A département by its code alone: its name is the page's."""
    rows = conn.execute(
        f"SELECT c.camera_id, count(DISTINCT (c.author_id, {suivi.SEEN}))"
        f" FROM contributions c WHERE {APPEARED} GROUP BY 1").fetchall()  # fmt: skip
    tabs = gametables.get(conn)
    where = places.communes(conn, tabs, [c for c, _ in rows])
    deps, towns = Counter(), Counter()
    for cam, n in rows:
        if (code := where.get(cam)) is not None:
            deps[scoring.departement(code)] += n
            towns[tabs.town(code)] += n
    return {"departements": [{"code": c, "n": n} for c, n in deps.most_common()],
            "communes": [{"code": c, "name": tabs.name(c), "n": n}
                         for c, n in towns.most_common()],
            "people": [{"id": a, "pseudonym": p, "n": n} for a, p, n in conn.execute(
                f"SELECT a.id::text, a.pseudonym, count(DISTINCT (c.camera_id, {suivi.SEEN})) AS n"
                " FROM contributions c JOIN accounts a ON a.id = c.author_id"
                f" WHERE {APPEARED} GROUP BY a.id ORDER BY n DESC, a.pseudonym")]}  # fmt: skip


def people(conn, ids) -> dict[str, dict]:
    """Accounts as the page writes them; `public`: whether her profile may be linked. A
    deleted one: None (« anonyme »)."""
    return {a: {"id": a, "pseudonym": p, "public": pub} for a, p, pub in conn.execute(
        f"SELECT a.id::text, a.pseudonym, {scoring.PUBLIC} FROM accounts a"
        " WHERE a.id = ANY(%s::uuid[])", (sorted({i for i in ids if i}),))}  # fmt: skip


def cursor_of(entry: dict) -> str:
    return json.dumps(entry["_at"], separators=(",", ":"))


def read_cursor(raw: str) -> tuple | None:
    try:
        day, group, num, key = json.loads(raw)
        at = date.fromisoformat(day), int(group), int(num), str(key)
    except (ValueError, TypeError, OverflowError):
        return None
    return at if 0 <= at[2] < 2**63 and "\0" not in at[3] else None


def change_lines(conn, who, which: str, part: str, area: str | None, account: str | None,
                 after: tuple | None, limit: int) -> tuple[list[dict], int]:  # fmt: skip
    """The lines after a place in the list, and how many the filters keep in all."""
    rows, args = "", {"mark": marks(conn, who.id)[0], "me": who.id, "limit": limit}
    if area is not None:
        rows, args["cameras"] = " AND c.camera_id = ANY(%(cameras)s)", cameras_in(conn, area)
    if account is not None:
        rows, args["account"] = rows + " AND c.author_id = %(account)s", account
    kept = f"{WHAT_SQL[which]} AND {PART_SQL[part]}"
    where = kept
    if after is not None:
        day, group, num, key = after
        args |= {"day": day, "num": num, "key": key}
        where += " AND (day < %(day)s"
        where += ("" if group else " OR (day = %(day)s AND (num < %(num)s OR (num = %(num)s"
                  " AND key > %(key)s)))") + ")"  # fmt: skip
    sql = LINES_SQL.format(rows=rows)
    [total] = conn.execute(sql + f" SELECT count(*) FROM n WHERE {kept}", args).fetchone()
    found = conn.execute(
        sql + " SELECT author_id::text, camera_id, day, num, new, uuids, key FROM n"
        f" WHERE {where} ORDER BY day DESC, num DESC, key LIMIT %(limit)s", args
    ).fetchall()  # fmt: skip
    return [{"type": "change", "key": key, "day": day.isoformat(), "camera": cam, "new": new,
             "number": num, "_who": aid, "_uuids": uuids,
             "_at": (day.isoformat(), 0, num, key)}
            for aid, cam, day, num, new, uuids, key in found], total  # fmt: skip


def described(conn, api: ModuleType, lines: list[dict]) -> None:
    """What each line says, in place: who, the camera's name and street, what it is (`add`,
    `edit`, `removal`, `seen`), its informations, on site, and whether it stands."""
    every = [u for e in lines for u in e["_uuids"]]
    told, who = infos(conn, every), people(conn, [e["_who"] for e in lines])
    states = views.states(conn, {e["key"]: {"camera": e["camera"], "with": e["_uuids"]}
                                 for e in lines})  # fmt: skip
    labels = api.labels(conn, sorted({e["camera"] for e in lines}))
    order = {u: n for n, u in enumerate(told)}
    for e in lines:
        uuids = sorted(e.pop("_uuids"), key=order.__getitem__)
        e["infos"] = [told[u] for u in uuids]
        st = states[e["key"]]
        whats = {i["what"] for i in e["infos"]}
        e.update(
            what="add" if "added" in whats else "removal" if "removed" in whats
            else "seen" if whats == {"seen"} else "edit",
            account=who.get(e.pop("_who")), name=st and st["name"]["value"], kind=st and st["kind"],
            label=suivi.label(labels, e["camera"]),
            on_site=all(i["on_site"] for i in e["infos"]),
            standing=sum(i["status"] != "undone" for i in e["infos"]),
        )  # fmt: skip


def listed(conn, api: ModuleType, who, which: str, part: str, area: str | None,
           account: str | None, after: tuple | None) -> dict:  # fmt: skip
    """A page of « changements »: PAGE lines, with the team's gestures (its own filter, or
    `all` without a place nor a person), a day's changes first then its gestures; `total` the
    changes (the gestures when only they are asked for), `gestures` the team's; `next` the
    `cursor` of the page after it; `mark`: what « tout est vu » sends back."""
    lines, total = change_lines(conn, who, which, part, area, account, after, PAGE + 1)
    entries, theirs = lines[:], 0
    if which == "team" or (which == "all" and area is None and account is None):
        theirs = len(gestures(conn, api, who, part, date.min, None))
        last = date.fromisoformat(lines[-1]["day"]) if len(lines) > PAGE else date.min
        entries += gestures(conn, api, who, part, last, after)
    if which == "team":
        total = theirs
    entries.sort(key=lambda e: (e["_at"][1], -e["_at"][2], e["_at"][3]))
    entries.sort(key=lambda e: e["day"], reverse=True)
    page = entries[:PAGE]
    described(conn, api, [e for e in page if e["type"] == "change"])
    suivi.describe_team(conn, api, who, [e for e in page if e["type"] == "team"])
    following = cursor_of(page[-1]) if len(entries) > PAGE else None
    for e in page:
        e.pop("_at")
    published, _ = suivi.mark(conn)
    [gesture] = conn.execute("SELECT coalesce(max(seq), 0) FROM admin_log").fetchone()
    return {"what": which, "part": part, "entries": page, "total": total, "gestures": theirs,
            "next": following, "new": news(conn, who.id),
            "mark": f"{published}.{gesture}"}  # fmt: skip


def gestures(conn, api: ModuleType, who, part: str, start: date, after: tuple | None) -> list[dict]:
    """The team's gestures from `start` on, after a place in the list."""
    is_new = unread(conn, who.id)
    out = []
    for e in suivi.team_lines(conn, start, after[0] if after else date.today()):
        last = e["_lines"][0]
        new = is_new(e)
        at = (e["day"], 1, last[0], "")  # its number is its own
        if after and e["day"] == after[0].isoformat() and after[1] and at[2] >= after[2]:
            continue
        if part == "all" or new == (part == "new"):
            out.append({**e, "new": new, "_at": at})
    return out


# --- a line's sheet --------------------------------------------------------------------------


def nearest(conn, camera_id: str, x: float, y: float) -> dict | None:
    """The camera nearest to a point, on the map: another of the build, or an add in force."""
    row = conn.execute(
        "SELECT q.camera_id, q.m FROM ("
        " (SELECT k.camera_id, ST_Distance(k.geom, p.g) AS m FROM cameras k,"
        "   (SELECT ST_SetSRID(ST_MakePoint(%(x)s, %(y)s), 2154) AS g) p"
        "   WHERE ST_DWithin(k.geom, p.g, %(r)s) AND k.camera_id <> %(cam)s)"
        " UNION ALL (SELECT c.camera_id, ST_Distance(c.geom, p.g) FROM contributions c,"
        "   (SELECT ST_SetSRID(ST_MakePoint(%(x)s, %(y)s), 2154) AS g) p"
        "   WHERE c.kind = 'add' AND c.status = 'published' AND ST_DWithin(c.geom, p.g, %(r)s)"
        "   AND c.camera_id <> %(cam)s)) q"
        " WHERE q.camera_id NOT IN (SELECT camera_id FROM hidden_cameras)"
        f" AND NOT {suivi.REMOVED.format(cam='q.camera_id')} ORDER BY q.m, q.camera_id LIMIT 1",
        {"x": x, "y": y, "r": NEAR_M, "cam": camera_id}).fetchone()  # fmt: skip
    if row is None:
        return None
    st = state.effective(conn, row[0])
    return st and {"m": round(row[1], 1), **views.view(conn, st, drawn=False)}


def read_key(key: str) -> tuple[str | None, str, date] | None:
    try:
        head, account, camera, day = key.split(":")
        if head != "change" or not CAMERA_ID.fullmatch(camera):
            return None
        return None if account == "-" else account, camera, date.fromisoformat(day)
    except ValueError:
        return None


def sheet(conn, api: ModuleType, who, key: str) -> dict | None:
    """A line of « changements », opened: the camera `before` and `after` it (the same view
    twice when only its name or its owner changed; no `before` for an add), what did not
    change, the nearest camera for an add, and what « annuler » and « rétablir » would touch:
    `undo` and `restore`, {uuids, effect}. `now`: the camera as it is today, when it is not as
    `after`; `since`: whether someone changed it since — undoing this line is no such change."""
    account, cam, day = read_key(key)
    found = conn.execute(
        LINES_SQL.format(rows="AND c.camera_id = %(cam)s AND c.author_id IS NOT DISTINCT FROM"
                              f" %(account)s AND {suivi.SEEN} = %(day)s")
        + " SELECT author_id::text, num, new, uuids FROM n",
        {"cam": cam, "account": account, "day": day, "me": who.id,
         "mark": marks(conn, who.id)[0]}).fetchone()  # fmt: skip
    if found is None:
        return None
    aid, num, new, uuids = found
    e = {"type": "change", "key": key, "day": day.isoformat(), "camera": cam, "new": new,
         "number": num, "_who": aid, "_uuids": uuids}  # fmt: skip
    described(conn, api, [e])
    # Their own numbers: a copy applies where it was put, not at its author's day.
    [first, last] = conn.execute("SELECT min(published_seq), max(published_seq) FROM contributions"
                                 " WHERE uuid = ANY(%s::uuid[])", (uuids,)).fetchone()  # fmt: skip
    shown = [u for u in uuids]
    then = views.states(conn, {
        "before": {"camera": cam, "without": shown, "before": first or 0},
        "after": {"camera": cam, "with": shown, "before": (last or 0) + 1},
        # What this line left there, whatever of it was undone since: the camera untouched.
        "left": {"camera": cam, "before": (last or 0) + 1,
                 "with": [i["uuid"] for i in e["infos"] if i["status"] == "published"]},
        "now": {"camera": cam},
    })  # fmt: skip
    if e["what"] == "add":
        then["before"] = None
    e["before"], e["after"] = views.view(conn, then["before"]), views.view(conn, then["after"])
    now = then["now"]
    e["now"] = None if now == then["after"] else views.view(conn, now)
    e["since"] = now != then["left"]
    e["gone"] = now is None
    off = suivi.deleted(conn, [cam]).get(cam)
    # Off the map by the hidden list: the gesture « remettre la caméra » reverses, and why;
    # `admin`: hers alone, the password for it. Not a merge's, which its own line undoes.
    e["deleted"] = None if off is None or off.action == "merge" else {
        "gesture": f"t{off.seq}", "seq": off.seq, "why": off.why,
        **({"admin": True} if off.older else {})}  # fmt: skip
    touched = {i["line"] for i in e["infos"]}
    lines = (e["after"] or e["before"] or {}).get("lines", {})
    e["unchanged"] = [k for k in state.LINES if k not in touched and k in lines]
    if e["what"] == "add" and then["after"]:
        x, y = then["after"]["lines"]["position"]["value"]
        e["nearest"] = nearest(conn, cam, x, y)
        e["said_distinct"] = conn.execute(
            "SELECT payload->'near' FROM contributions WHERE camera_id = %s AND kind = 'add'",
            (cam,)).fetchone()[0] or []  # fmt: skip
    e["undo"] = gesture_of(conn, who, "undo", [i for i in e["infos"] if i["status"] == "published"])
    e["restore"] = gesture_of(conn, who, "restore",
                              [i for i in e["infos"] if i["status"] == "undone"])  # fmt: skip
    if e["account"]:
        e["account"] |= conn.execute(
            f"SELECT json_build_object('since', to_char(a.created_month, 'YYYY-MM'), 'changes',"
            f" (SELECT count(*) FROM contributions c WHERE c.author_id = a.id AND {suivi.COUNTED}))"
            " FROM accounts a WHERE a.id = %s", (aid,)).fetchone()[0]  # fmt: skip
    return e


def gesture_sheet(conn, api: ModuleType, who, seq: int) -> dict | None:
    """A line of the team, opened by the number of one of its gestures: the line, and where it
    was. One camera: its `view` as it is today (none once it left the map, but by a deletion that
    stands: what it bore, and by whom it `arrived`; left out by a build since, what the line kept
    of it, `bore`, and whether the `next_data` bring it back); for a merge the one
    `dropped`, as it was. Several: their `points` (MAP_MAX at most, `left` the others)."""
    row = conn.execute(
        "SELECT day FROM admin_log WHERE seq = %s"
        f" AND action NOT IN {suivi.NOT_GESTURES}", (seq,)).fetchone()  # fmt: skip
    if row is None:
        return None
    [e] = [e for e in suivi.team_lines(conn, row[0], row[0])
           if any(ln[0] == seq for ln in e["_lines"])]  # fmt: skip
    ls = e["_lines"]
    new = unread(conn, who.id)(e)
    said = [ln[8] or {} for ln in ls]
    uuids = {u for d in said for k in ("undone", "lines") if isinstance(d.get(k), list)
             for u in d[k] if isinstance(u, str)}  # fmt: skip
    uuids |= {ln[7] for ln in ls if ln[4] in suivi.PER_CONTRIBUTION and ln[7]}
    suivi.describe_team(conn, api, who, [e])
    cameras = {e["camera"]} if e["camera"] else {c for (c,) in conn.execute(
        "SELECT DISTINCT camera_id FROM contributions WHERE uuid::text = ANY(%s)",
        (sorted(uuids),))}  # fmt: skip
    e |= {"new": new, "view": None, "points": [], "left": 0}
    if len(cameras) == 1:
        st = state.effective(conn, *cameras)
        if suivi.deletes(e["action"], said[0]) and not e["reversed"]:
            st = views.states(conn, {"it": {"camera": e["camera"], "without": uuids}})["it"]
            e["arrived"], e["named_by"] = origin(conn, st)
        e["view"] = views.view(conn, st)
    if e["view"] is None:
        found = suivi.map_features(conn, sorted(cameras))["features"]
        e["points"] = [{"camera": f["properties"]["camera"], "at": f["geometry"]["coordinates"],
                        "undone": not f["properties"]["exists"]} for f in found]  # fmt: skip
        e["left"] = max(0, len(cameras) - suivi.MAP_MAX)
    if e["action"] == "merge" and (drop := said[0].get("dropped")):
        then = views.states(conn, {"d": {"camera": drop, "with": uuids}})["d"]
        e["dropped"] = views.view(conn, then, drawn=False)
        if e["undoable"]:
            e["leaves"] = leaves(conn, e["camera"], said[0], ls[0][7])
    return e


def origin(conn, st: dict | None) -> tuple[dict | None, dict | None]:
    """How a camera came on the map ({osm, by}: who added it, None once the account is gone)
    and who gave it its name, None for a drawn one."""
    if st is None:
        return None, None
    from lacarte.api import tranche  # it reads this module

    add = conn.execute("SELECT uuid::text FROM contributions WHERE kind = 'add'"
                       " AND camera_id = %s", (st["camera"],)).fetchone()  # fmt: skip
    named = st["name"]["by"]
    says = tranche.sayers(conn, [add and add[0], named])
    return ({"osm": bool(st["osm"]), "by": says.get(add[0]) if add else None},
            says.get(named) if named else None)  # fmt: skip


def leaves(conn, camera: str, detail: dict, target: str | None) -> dict:
    """What a merge undone takes off the camera kept, that goes back to the other: the `lines`,
    and the name it bears again (`renamed`) when it had taken another with its shape."""
    steps = moves.plan("merge", detail, target)
    m = moves.moves(steps, moves.Facts(conn, {u for _, us in steps for u in us}))
    gone = [r.uuid for r in (*m.moved, *m.undo) if r.camera == camera]
    lines = [state.LINE_OF[k] for (k,) in conn.execute(
        "SELECT DISTINCT kind FROM contributions WHERE uuid = ANY(%s::uuid[])", (gone,))
        if k in state.LINE_OF]  # fmt: skip
    st = views.states(conn, {"now": {"camera": camera},
                             "then": {"camera": camera, "without": gone}})  # fmt: skip
    names = [st[k] and st[k]["name"]["value"] for k in ("now", "then")]
    return {"lines": [ln for ln in state.LINES if ln in lines],
            "renamed": names[1] if names[0] != names[1] else None}  # fmt: skip


def gesture_of(conn, who, action: str, told: list[dict]) -> dict:
    """What « annuler » or « rétablir » would touch, as POST undo and restore take it, and
    what it would do (moves.effect). Not what its author undid herself (`own`), nor what an
    administrator's whole sweep undid (`locked`: hers to put back)."""
    uuids = [i["uuid"] for i in told]
    out = {}
    if action == "restore":
        own, swept = lifecycle.taken_back(conn, uuids), suivi.swept(conn, uuids)
        uuids = [u for u in uuids if u not in own]
        out = {"own": len(own), "locked": bool(swept) and not who.admin}
        # What a merge took away: it is on the camera kept, or comes back with « défaire ».
        away = {i["uuid"] for i in told if i.get("undone_by") == merging.WHY}
        uuids = [u for u in uuids if u not in away]
        out["merged"] = len(away)
    steps = [(action, uuids)]
    return {"uuids": sorted(uuids), "effect": moves.effect(steps, moves.Facts(conn, uuids)), **out}


# --- routes ----------------------------------------------------------------------------------


class LookedIn(BaseModel):
    key: str = Field(max_length=120)
    number: int = Field(ge=0, lt=2**63)


class SeenIn(BaseModel):
    lines: list[LookedIn] = Field(default=[], max_length=ANSWERS_MAX)  # those opened
    mark: str | None = Field(default=None, max_length=40)  # or all a page showed


def install(api: ModuleType) -> None:
    r = api.app
    Staff = Annotated[object, Depends(api.staff)]  # noqa: N806 — a type

    @r.get("/api/review/suivi/changes")
    def suivi_changes(
        who: Staff,
        what: Literal[WHATS] = "all",
        part: Literal[PARTS] = "all",
        area: Annotated[str | None, Query(pattern=game.AREA)] = None,
        account: Annotated[str | None, Query(max_length=36)] = None,
        cursor: Annotated[str | None, Query(max_length=300)] = None,
    ):
        """« Changements »: a page of lines (listed()), without a field."""
        after = None
        if cursor is not None and (after := read_cursor(cursor)) is None:
            api.fail(422, "cursor")
        aid = api.v4(account) if account else None
        with api.pool.connection() as conn:
            started(conn, who)
            with conn.transaction():
                suivi.snapshot(conn)
                return listed(conn, api, who, what, part, area, aid, after)

    @r.get("/api/review/suivi/change")
    def suivi_change(who: Staff, key: Annotated[str, Query(max_length=120)]):
        """A line's sheet, with the fields before and after; a team's line (`t26`) with where
        it was. 404 when nothing of it is left."""
        team = re.match(TEAM_KEY, key)
        if not team and (asked := read_key(key)) is None:
            api.fail(422, "key")
        if not team and asked[0]:
            api.v4(asked[0])
        with api.pool.connection() as conn:
            started(conn, who)
            with conn.transaction():
                suivi.snapshot(conn)
                out = (gesture_sheet(conn, api, who, int(key[1:])) if team
                       else sheet(conn, api, who, key))  # fmt: skip
        return api.fail(404, "unknown_change") if out is None else out

    @r.get("/api/review/suivi/areas")
    def suivi_areas(who: Staff):
        """« Où » and « qui »: the places something changed in, and who changed it."""
        with api.pool.connection() as conn:
            return areas(conn)

    @r.post("/api/review/suivi/seen")
    def suivi_seen(body: SeenIn, who: Staff):
        """What she looked at: some lines (`lines`, as the list gave them), or everything a
        page's `mark` stands for. {changes, gestures}: what is still new."""
        with api.pool.connection() as conn, conn.transaction():
            looked(conn, who.id, [
                (ln.key, int(ln.key[1:]) if team else ln.number) for ln in body.lines
                if (team := re.match(TEAM_KEY, ln.key)) or read_key(ln.key)])  # fmt: skip
            if body.mark is not None:
                if not re.fullmatch(r"[0-9]{1,18}\.[0-9]{1,18}", body.mark):
                    api.fail(422, "mark")
                all_seen(conn, who.id, *map(int, body.mark.split(".")))
            return news(conn, who.id)
