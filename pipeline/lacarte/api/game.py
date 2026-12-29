"""Surveillance Go's game on the server (spec section 4, migration 029): what a change is worth,
what an account's tier allows, what a camera's sheet adds for its reader, a name's check, and
the account's screens — its dashboard, its settings, the public profile and the leaderboard.
The rules are rules/game.yaml and rules/names.yaml, computed by the package `lacarte_jeu`
(the browser has the same functions); the tables a rarity needs are the served build's
(lacarte.api.gametables); what an account has earned is read by lacarte.api.score.

The lifecycle (lacarte.api.lifecycle, lacarte.api.state) and post_contribution call the
hooks:
- `award(conn, row)`: once, before a contribution is inserted in `live` mode. Its points
  line by line (lacarte_jeu.points.contribution_points against the camera's effective state
  before the change, times the camera's rarity), less the lines its author was already paid
  for on that camera (correcting one's own answer earns nothing; an add pays its lines
  once), written as `points`; the split, the rarity step and the camera's commune in
  `payload.game`, fixed then (the tables may change, the points written do not). Never NULL
  in `live` mode: NULL is a legacy row.
- `allows(conn, account_id, right)`: the tier from the account's score (legacy points and
  counted new ones), staff included: the team page has its own routes.
- `camera_extras(conn, camera_id, state, who)`: merged into GET /api/camera.
- `check_name(text)`: rules/names.yaml's check; a name perhaps a person's is held for the
  team when its « noms » switch is on (site_thresholds names_hold), else published and
  flagged (payload.name_alert). The team's gesture is lacarte.api.suivi's.
- `score(conn, account_id)`: the account's points (legacy and counted new ones).

Routes (install()): GET /api/me/dashboard, GET and POST /api/me/settings (signed in),
GET /api/profile and GET /api/classement (anyone; the caller's own row when signed in).
"""

import json
import uuid as uuidlib
from datetime import date
from types import ModuleType
from typing import Annotated, Literal

from fastapi import Depends, HTTPException, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from lacarte import participation
from lacarte.api import auth, gametables, live, state, written
from lacarte.api import score as scoring
from lacarte_jeu import names, points, rarity, rules, tiers

# The rights a tier unlocks, as the lifecycle asks them (spec section 1), and their names in
# rules/game.yaml `tiers`.
RIGHTS = ("rename", "move_other", "request_removal")
RIGHT_OF = {"rename": "rename_modified", "move_other": "move_others",
            "request_removal": "request_deletion"}  # fmt: skip
# The line a contribution of a kind answers (a sighting: « toujours là ? »).
LINE_OF = {"add": "position", "move": "position", "shape": "shape", "operator": "owner",
           "height": "height", "direction": "direction", "tilt": "tilt",
           "verify": "still_there"}  # fmt: skip
NO_ANSWER = ("unknown", "not_visible", "unsure")
COMMON = "common"
# What a row that changes a line is, for the rename's condition: a published change of the
# author's on the camera (an add, a move, an information), never a sighting, a name or an
# opinion, nor « je ne sais pas ».
CHANGES = ("add", "move", "shape", "direction", "operator", "height", "tilt")
PAGE = 24  # an inventory's page
PAGE_MAX = 100
TOP = 10  # the leaderboard's page


def threshold_of(right: str) -> int:
    """The points the tier that brings `right` (one of RIGHTS) starts at."""
    want = RIGHT_OF[right]
    return next(t["points"] for t in rules.game()["tiers"] if want in t["rights"])


def score(conn, account_id: str) -> int:
    """The account's points: its legacy ones (the old scale, accepted rows) and its counted
    new ones, never pending ones (lacarte.api.score)."""
    return scoring.score(conn, account_id)


def allows(conn, account_id: str, right: str) -> bool:
    """Whether the account's tier allows `right` (one of RIGHTS): its score (legacy points
    and counted new ones, never pending ones) at the tier's threshold. Staff are not exempt."""
    if right not in RIGHTS:
        raise ValueError(right)
    return tiers.has_right(score(conn, account_id), RIGHT_OF[right])


def changed(conn, camera_id: str, account_id: str) -> bool:
    """Whether the account has a published (not undone) change on the camera: what a rename
    needs besides the tier (« renommer une caméra après l'avoir modifiée »)."""
    return conn.execute(
        "SELECT EXISTS (SELECT FROM contributions WHERE camera_id = %s AND author_id = %s"
        " AND status = 'published' AND kind = ANY(%s)"
        " AND coalesce(answer, '') NOT IN ('unknown', 'not_visible'))",
        (camera_id, account_id, list(CHANGES)),
    ).fetchone()[0]


# --- names -----------------------------------------------------------------------------------


def check_name(text: str) -> names.NameCheck:
    """A hand-written name, checked as rules/names.yaml says (its normalised text, or the
    first failing reason: link, number, characters, too_short, too_long), and whether it may
    be a person's (`maybe_person`: an alert, never a refusal)."""
    return names.check_name(text)


def checked_name(text: str) -> str | None:
    """The name as stored, or None when refused."""
    c = names.check_name(text)
    return c.name if c.ok else None


def names_hold(conn) -> bool:
    """The team's « noms » switch (site_thresholds names_hold, on without its row)."""
    row = conn.execute("SELECT value FROM site_thresholds WHERE key = 'names_hold'").fetchone()
    return row is None or row[0] != 0


# A held name (migration 029): a `name` row received undone, why `alert`, by no one, with
# `payload.held` — not in force, in no history, earning nothing. The team keeps it (restored:
# published, the camera bears it; from then on an ordinary name) or refuses it (an undo
# event of the team's: it stays undone). On `contributions c`: a row put back to decide
# (lacarte.api.lifecycle.wait), and a name that waits, on receipt or again.
# Only a deletion request and a name are decided on: « à trancher » has a place for nothing
# else, and what waited there unseen would be lost. Another row put to wait (before
# 2026-12-26, a line of the old queue reversed) is an undone one, that can be published again.
DECIDED_ON = "(c.kind = 'name' OR (c.kind = 'verify' AND c.answer = 'not_found'))"
WAITS_AGAIN = f"c.status = 'undone' AND {DECIDED_ON} AND coalesce({written.LAST_WAITS}, false)"
HELD_WAITING = written.WAITING
# What the team has to decide on: the pending queue, and what was put back.
OPEN = f"(c.status = 'pending' OR ({WAITS_AGAIN}))"


def held_state(conn, uid: str) -> str | None:
    """A name's state for its sender's resend: held (this text waits for the team on this
    camera), refused (the team refused it here, whichever row says it), or None (its own
    status says it: in force, or taken back by its author)."""
    row = conn.execute(
        "SELECT c.camera_id, c.answer, c.status, c.undone_why = 'author' OR EXISTS (SELECT FROM"
        " contribution_events e WHERE e.uuid = c.uuid AND e.why = 'author')"
        " FROM contributions c WHERE c.uuid = %s AND c.kind = 'name'",
        (uid,)).fetchone()  # fmt: skip
    if row is None:
        return None
    cam, text, status, taken_back = row
    texts = written.of(conn, cam)
    if any(ln.uuid == uid for ln in texts.waiting(text)):
        return "held"
    if not texts.refused(text) or (status == "undone" and taken_back):
        return None
    return "held" if texts.waiting(text) else "refused"


def decide_held(conn, reviewer_id: str, uuids: list[str], keep: bool) -> list[str]:
    """The team's gesture on the rows of one text that wait (« laisser » / « refuser »):
    kept, restored (published: the camera bears it, its author's rename, no points) — the
    only way a text the team refused or withdrew is public again, through every line in
    force that says it —; refused, an undo event of the team's, why alert (they stay
    undone). Those decided."""
    from lacarte.api import lifecycle  # it imports this module

    uuids = [u for (u,) in conn.execute(
        f"SELECT c.uuid::text FROM contributions c WHERE c.uuid = ANY(%s::uuid[])"
        f" AND {HELD_WAITING} ORDER BY c.uuid FOR UPDATE", (sorted(uuids),))]  # fmt: skip
    if keep:
        lifecycle.restore(conn, reviewer_id, uuids, by_team=True, decided=True)
    else:
        lifecycle.events(conn, uuids, "undo", True, "alert")
    return uuids


def hold_added_name(conn, add_uid: str, camera_id: str, author_id: str, name: str,
                    build_id: str, day, x: float, y: float) -> str:  # fmt: skip
    """The name written with an add, held beside it (the add is published with its drawn
    name; one it bears in its own payload says nothing any more, written.ADD_NAME): a `name`
    row of its author's on the added camera, its add as target."""
    uid = new_uuid()
    conn.execute(
        "INSERT INTO contributions (uuid, kind, camera_id, build_id, author_id, day, answer,"
        " target, geom, payload, body_sha256, osm_tags, status, undone_on, undone_why,"
        " points) VALUES (%s, 'name', %s, %s, %s, %s, %s, %s,"
        " ST_SetSRID(ST_MakePoint(%s, %s), 2154), %s, %s, '{}', 'undone', current_date,"
        " 'alert', 0)",
        (uid, camera_id, build_id, author_id, day, name, add_uid, x, y,
         json.dumps({"held": True, "name_alert": True, "origin": "add"}), "held:" + add_uid),
    )  # fmt: skip
    return uid


def cover_added_name(conn, reviewer_id: str, add_uid: str, camera_id: str, build_id: str,
                     x: float, y: float) -> str:  # fmt: skip
    """The name written with the add of a deleted account, taken off for good: a row has an
    author, so nothing can hold it for a decision. The camera's drawn name put over it by the
    team, before any rename made since (written.APPLIED); in no public history. Its event says
    when the add's text was refused here (lacarte.api.written): sent again, it waits."""
    from lacarte.api import lifecycle  # it imports this module

    uid = new_uuid()
    conn.execute(
        "INSERT INTO contributions (uuid, kind, camera_id, build_id, author_id, day, answer,"
        " target, geom, payload, body_sha256, osm_tags, status, points) VALUES (%s, 'name',"
        " %s, %s, %s, current_date, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 2154), %s, %s,"
        " '{}', 'published', 0)",
        (uid, camera_id, build_id, reviewer_id, state.default_name(camera_id), add_uid, x, y,
         json.dumps({"team": "name_refused", "origin": "add"}), "team:" + uid),
    )  # fmt: skip
    lifecycle.events(conn, [uid], "undo", True, "alert")
    return uid


def new_uuid() -> str:
    return str(uuidlib.uuid4())


# --- rarity and points -----------------------------------------------------------------------


def kind_of(st: dict) -> str:
    kinds = rules.game()["rarity"]["kinds"]["values"]
    return st["kind"] if st["kind"] in kinds else "unknown"


def owner_of(st: dict) -> str:
    classes = rules.game()["rarity"]["owner_classes"]["values"]
    value = st["lines"]["owner"]["value"]
    return value if value in classes else "unknown"


def known(st: dict) -> dict[str, bool]:
    """The lines the effective state holds as surveyed (an assumed value is not known; an
    offered line is the kind's, lacarte_jeu decides it)."""
    return {k: st["lines"][k]["status"] == state.SURVEYED for k in state.LINES}


def step_of(tabs, st: dict, code: str | None) -> str | None:
    """The camera's rarity step as its effective state is now: its kind and owner class, its
    commune's figures; an added camera is one more of its kind there. None without tables."""
    if tabs is None:
        return None
    return rarity.commune_rarity(kind_of(st), owner_of(st), code, tabs.tables,
                                 counted=not st["added"])  # fmt: skip


def rarity_answer(step: str | None) -> dict | None:
    return None if step is None else {"step": step, "multiplier_pct": rarity.multiplier_pct(step)}


LEGACY_LINES = {"add": "position", "move": "position", "shape": "shape", "operator": "owner",
                "height": "height", "direction": "direction", "tilt": "tilt",
                "verify": "still_there"}  # fmt: skip


def paid_lines(conn, account_id: str, camera_id: str) -> set[str]:
    """The lines the account was already paid for on the camera: its rows that earn and
    stand (published, or a deletion signal waiting) by their split, its accepted legacy rows
    by their kind."""
    paid: set[str] = set()
    for kind, answer, status, pts, lines in conn.execute(
        "SELECT kind, answer, status, points, payload->'game'->'lines' FROM contributions"
        " WHERE author_id = %s AND camera_id = %s AND kind NOT IN ('agree', 'disagree')"
        " AND (status IN ('published', 'pending') OR (points IS NULL AND status IN"
        " ('validated', 'applied', 'superseded')))",
        (account_id, camera_id),
    ):
        if pts is None:
            if status != "pending" and answer not in NO_ANSWER and kind in LEGACY_LINES:
                paid.add(LEGACY_LINES[kind])
        else:
            paid |= {k for k, v in (lines or {}).items() if v}
    return paid


def award(conn, row: dict) -> int:
    """What the contribution about to be inserted is worth (`row`: its kind, camera, answer,
    author, `state` the camera's effective state before it — None for an add —, `payload`
    the dict about to be stored, `x`, `y` where it stands, `direction_deg`). Writes
    payload.game = {step, lines, commune}: the split as the « après l'envoi » box shows it."""
    kind, answer, cam = row["kind"], row.get("answer"), row["camera_id"]
    payload = row.setdefault("payload", {})
    tabs = gametables.get(conn)
    st = row.get("state")
    split: dict[str, int] = {}
    if kind == "add":
        template = live.add_template(conn) or {"kind": "unknown"}
        k = template["kind"] if template["kind"] in rarity_kinds() else "unknown"
        code = tabs.place(row["x"], row["y"]) if tabs else None
        step = (rarity.commune_rarity(k, "unknown", code, tabs.tables, counted=False)
                if tabs else None)  # fmt: skip
        split = points.contribution_points(k, k, {}, ["position"], step or COMMON, new=True)
    elif st is None:
        code = step = None
    else:
        code = scoring.communes(conn, tabs, [cam]).get(cam)
        step = step_of(tabs, st, code)
        line = LINE_OF.get(kind)
        real = answer not in NO_ANSWER and not (kind == "direction" and
                                               row.get("direction_deg") is None)  # fmt: skip
        if kind == "verify":
            if answer in ("present", "not_found"):
                split = {"still_there": still_there(conn, cam, row.get("author_id"),
                                                    step or COMMON)}  # fmt: skip
        elif line is not None and real:
            old = kind_of(st)
            new = old
            if kind == "shape":
                new = participation.questions()["shape"]["kinds"][answer]
                new = new if new in rarity_kinds() else "unknown"
            split = points.contribution_points(old, new, known(st), [line], step or COMMON)
        if split and row.get("author_id"):
            paid = paid_lines(conn, row["author_id"], cam)
            split = {k: 0 if k in paid else v for k, v in split.items()}
    lines = {k: v for k, v in split.items() if v}
    payload["game"] = {"step": step, "lines": lines, "commune": code}
    return sum(lines.values())


def add_place(conn, x: float, y: float) -> dict | None:
    """What an add at this point is paid from (`award`): the kind a new camera has and the
    commune it counts in, for the browser to say its points and its rarity before the send
    (web/src/go/game/points.ts sendPoints). None without tables (every line at ×1)."""
    tabs = gametables.get(conn)
    if tabs is None:
        return None
    kind = (live.add_template(conn) or {}).get("kind")
    return {"kind": kind if kind in rarity_kinds() else "unknown",
            "commune": place_answer(tabs, tabs.place(x, y))}  # fmt: skip


def rarity_kinds() -> list[str]:
    return rules.game()["rarity"]["kinds"]["values"]


# --- the sheet -------------------------------------------------------------------------------


def added_by(conn, camera_id: str, account_id: str | None) -> bool:
    """Whether the account added this camera."""
    return bool(account_id) and conn.execute(
        "SELECT EXISTS (SELECT FROM contributions WHERE kind = 'add' AND camera_id = %s"
        " AND author_id = %s)", (camera_id, account_id)).fetchone()[0]  # fmt: skip


def own_still_there(step: str) -> int:
    """What « toujours là ? » answered pays who added the camera (rules/game.yaml
    points.own_add), times its rarity."""
    return points.multiply(rules.game()["points"]["own_add"]["value"], step)


def still_there(conn, camera_id: str, account_id: str | None, step: str) -> int:
    """What « toujours là ? » answered pays this account on this camera: said and paid."""
    if added_by(conn, camera_id, account_id):
        return own_still_there(step)
    return points.still_there_points(step)


def rights_of(conn, camera_id: str, account_id: str, st: dict, points_now: int) -> dict:
    """What the reader may do on this camera, and the points still missing when her tier
    does not allow it: rename (after a change of hers), move (her own add, or the tier),
    ask for a deletion."""

    def right(name: str, allowed: bool) -> dict:
        need = threshold_of(name)
        return {"allowed": allowed, "missing": 0 if points_now >= need else need - points_now}

    own = added_by(conn, camera_id, account_id)
    has = {r: tiers.has_right(points_now, RIGHT_OF[r]) for r in RIGHTS}
    did = changed(conn, camera_id, account_id)
    return {
        "rename": {**right("rename", has["rename"] and did), "needs_change": not did},
        "move": {**right("move_other", has["move_other"] or own), "own": own},
        "request_removal": right("request_removal", has["request_removal"]),
    }


def asked_of_team(conn, camera_id: str, account_id: str) -> list[dict]:
    """What the account asked of the team on this camera and that it has not decided yet: the
    camera's deletion (`removal`; `request` for « fausse ou en double », asked for in so many
    words, and not « toujours là ? non ») and the names held (`name`, the newest first), whatever
    they earn. Her own sheet says them, hers to take back (POST /api/contributions/withdraw); no
    other answer does."""
    rows = conn.execute(
        "SELECT c.uuid::text, c.kind, c.answer, c.day::text,"
        " coalesce(c.payload->>'request' = 'remove', false) FROM contributions c"
        " WHERE c.camera_id = %s AND c.author_id = %s"
        f" AND ((c.kind = 'verify' AND c.answer = 'not_found' AND {OPEN})"
        f" OR ({HELD_WAITING}))"
        " ORDER BY c.published_seq DESC NULLS LAST, c.day DESC, c.uuid",
        (camera_id, account_id)).fetchall()  # fmt: skip
    return [{"what": "removal", "uuid": u, "day": d, "request": r} if k == "verify" else
            {"what": "name", "uuid": u, "day": d, "name": a}
            for u, k, a, d, r in rows]  # fmt: skip


def pending_box(conn, items: list[scoring.Earned], camera_id: str,
                asked: list[dict]) -> dict | None:  # fmt: skip
    """« Après l'envoi »: the reader's points still pending on this camera, the day they
    count (the latest of her rows; None when one waits for a confirmation only), the lines
    they answer (none for « toujours là ? »: « modifier » opens the first), and the sends she
    may undo: her later corrections of the same lines too, which earn nothing —
    left out, « annuler » took back the first answer and the second stood for good. A
    deletion she asked for is said on its own (`asked`): no confirmation nor day counts it."""
    apart = {a["uuid"] for a in asked}
    mine = [e for e in items if e.camera == camera_id and not e.counted and e.uuid not in apart]
    if not mine:
        return None
    sent = {e.uuid for e in mine}
    again = conn.execute(
        "SELECT uuid::text FROM contributions WHERE camera_id = %s AND author_id = %s"
        " AND status = 'published' AND kind = ANY(%s) AND coalesce(points, 0) = 0"
        " AND published_seq > (SELECT min(published_seq) FROM contributions"
        " WHERE uuid = ANY(%s::uuid[]))",
        (camera_id, mine[0].account, sorted({e.kind for e in mine}), sorted(sent)),
    ).fetchall()
    days = [e.day for e in mine]
    lines = {"position" if e.kind == "add" else state.LINE_OF.get(e.kind) for e in mine}
    return {
        "points": sum(e.points for e in mine),
        "lines": [k for k in state.LINES if k in lines],
        "counts_on": None if None in days else max(days).isoformat(),
        "waits": sorted({e.waits for e in mine}),
        "uuids": sorted(sent | {r[0] for r in again}),
        "undo": any(e.published_on is not None for e in mine),
    }


def camera_extras(conn, camera_id: str, st: dict, who) -> dict:
    """What GET /api/camera adds for its reader (`who`: the session's account or None): the
    camera's rarity (step, multiplier) and commune, the points each line and « toujours
    là ? » are worth now (to anyone not signed in; to the reader, 0 on a line she was already
    paid for), her rights here, her pending points box, and what she asked of the team that
    waits (`asked`, her answer alone), and whether « toujours là ? » is put to her (`still`:
    lacarte.api.asked)."""
    from lacarte.api import asked  # it imports this module

    tabs = gametables.get(conn)
    code = scoring.communes(conn, tabs, [camera_id]).get(camera_id)
    step = step_of(tabs, st, code)
    sheet = points.sheet_points(points.line_states(kind_of(st), known(st)), step or COMMON)
    out = {
        "rarity": rarity_answer(step),
        "commune": place_answer(tabs, code),
        "points": sheet,
        "paid": [],
        "rights": None,
        "pending_points": None,
        "asked": [],
        "still": asked.asked(conn, camera_id, who.id if who else None,
                              added_by(conn, camera_id, who.id if who else None)),
    }  # fmt: skip
    if who is None:
        return out
    paid = paid_lines(conn, who.id, camera_id)
    out["points"] = {k: 0 if k in paid else v for k, v in sheet.items()}
    if added_by(conn, camera_id, who.id):
        out["points"]["still_there"] = own_still_there(step or COMMON)
    out["paid"] = sorted(paid)
    items = scoring.earned(conn, date.today(), who.id)
    out["rights"] = rights_of(conn, camera_id, who.id, st, scoring.total(items))
    out["asked"] = asked_of_team(conn, camera_id, who.id)
    out["pending_points"] = pending_box(conn, items, camera_id, out["asked"])
    return out


def place_answer(tabs, code: str | None) -> dict | None:
    if code is None or tabs is None:
        return None
    town = tabs.town(code)
    return {"code": code, "name": tabs.name(code), "town": town, "town_name": tabs.name(town)}


def sent_answer(conn, uid: str, who) -> dict:
    """What « après l'envoi » shows of one contribution just sent: its points and their
    split, its rarity, pending or counted and the day it counts, the camera's name and its
    n / 6 now, and the account's score and pending total."""
    row = conn.execute(
        "SELECT camera_id, points, payload->'game' FROM contributions WHERE uuid = %s", (uid,)
    ).fetchone()
    if row is None or row[1] is None:
        return {}
    cam, pts, g = row
    items = scoring.earned(conn, date.today(), who.id)
    mine = next((e for e in items if e.uuid == uid), None)
    st = state.effective(conn, cam)
    return {"game": {
        "points": pts, "lines": (g or {}).get("lines", {}),
        "rarity": rarity_answer((g or {}).get("step")),
        "pending": mine is not None and not mine.counted,
        "counts_on": mine.day.isoformat() if mine and not mine.counted and mine.day else None,
        "camera": {"name": st["name"]["value"] if st else None,
                   "surveyed": {"n": st["surveyed"], "of": len(state.LINES)} if st else None},
        "account": {"points": scoring.total(items),
                    "pending": sum(e.points for e in items if not e.counted)},
    }}  # fmt: skip


# --- the account's cameras -------------------------------------------------------------------

INVENTORY_SQL = """
SELECT c.camera_id, bool_or(c.kind = 'add'), min(c.day)
FROM contributions c
WHERE c.author_id = %s
  AND c.kind IN ('add', 'move', 'shape', 'direction', 'operator', 'height', 'tilt')
  AND coalesce(c.answer, '') NOT IN ('unknown', 'not_visible')
  AND (c.status = 'published'
       OR (c.points IS NULL AND c.status IN ('validated', 'applied', 'superseded')))
  AND NOT EXISTS (SELECT FROM hidden_cameras h WHERE h.camera_id = c.camera_id)
  AND NOT EXISTS (SELECT FROM contributions d WHERE d.camera_id = c.camera_id
                  AND (d.status = 'published' AND d.kind = 'verify' AND d.answer = 'not_found'
                       OR d.status = 'undone' AND d.kind = 'add'))
GROUP BY c.camera_id
"""
# To its owner, the last she added first: the day of her first change of it that counts, then the
# order they were published in. To anyone else, the last changed first, as it always was: her
# order of adding is hers to know. Both end on the id, so that no page repeats nor skips one.
ADDED_ORDER = "ORDER BY 3 DESC, min(c.published_seq) DESC NULLS LAST, 1"
CHANGED_ORDER = "ORDER BY max(coalesce(c.published_on, c.decided_on, c.day)) DESC, 1"


def inventory(conn, tabs, account_id: str, which: str, offset: int, limit: int,
              where: dict | None = None, *, with_at: bool = False,
              own: bool = False) -> dict:  # fmt: skip
    """The account's cameras: those it created (its add stands) and those it modified (a
    published or accepted change of a line, not its own add) — disjoint —, how many of each,
    and a page of `which` (all, created, modified): name, kind, rarity step, commune, n / 6.
    Never an address. `own` (the account's page, never a public profile): the last added
    first, each with the day it was, `added`; else the last changed first, and no day.
    `with_at` (the plan of the account's page, and of the public profile of an account that
    chose so): each camera's point as the map draws it, `at` [lon, lat]. A camera taken off
    the map, or whose add is undone, is neither listed nor counted."""
    order = ADDED_ORDER if own else CHANGED_ORDER
    rows = conn.execute(INVENTORY_SQL + order, (account_id,)).fetchall()
    added = {c: day for c, _, day in rows}
    created = [c for c, add, _ in rows if add]
    chosen = [c for c, add, _ in rows if which == "all" or add == (which == "created")]
    page = chosen[offset : offset + limit]
    states = state.effective_many(conn, page)
    where = where if where is not None else scoring.communes(conn, tabs, page)
    items = []
    for cam in page:
        st = states.get(cam)
        if st is None:
            continue
        code = where.get(cam)
        items.append({
            "camera": cam, "name": st["name"]["value"], "kind": st["kind"],
            "rarity": step_of(tabs, st, code), "commune": place_answer(tabs, code),
            "surveyed": {"n": st["surveyed"], "of": len(state.LINES)},
            "created": cam in created,
        })  # fmt: skip
        if with_at:
            items[-1]["at"] = list(live.to_lonlat(*st["lines"]["position"]["value"]))
        if own:
            items[-1]["added"] = added[cam].isoformat()
    return {
        "counts": {"all": len(rows), "created": len(created), "modified": len(rows) - len(created)},
        "which": which, "offset": offset, "limit": limit, "cameras": items,
        "ids": [c for c, _, _ in rows],
    }  # fmt: skip


def places_of(tabs, where: dict, cameras: list[str]) -> tuple[list[dict], list[dict]]:
    """The units (communes, arrondissements) and the towns (Paris, Lyon, Marseille whole) of
    these cameras, with how many each, most first."""
    units, towns = {}, {}
    for cam in cameras:
        code = where.get(cam)
        if code is None or tabs is None:
            continue
        units[code] = units.get(code, 0) + 1
        town = tabs.town(code)
        towns[town] = towns.get(town, 0) + 1

    def listed(counts):
        return [{"code": c, "name": tabs.name(c), "cameras": n}
                for c, n in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))]  # fmt: skip

    return listed(units), listed(towns)


def board_of(conn, tabs, account_id: str, today: date, items_all: list[scoring.Earned],
             names_ranked: dict[str, str]) -> dict:  # fmt: skip
    """The figures the dashboard and the profile share: points (counted in total and this
    month, pending), ranks (overall and this month), tier, badges."""
    month = scoring.this_month(today)
    mine = [e for e in items_all if e.account == account_id]
    totals: dict[str, int] = {}
    monthly: dict[str, int] = {}
    for e in items_all:
        if e.counted:
            totals[e.account] = totals.get(e.account, 0) + e.points
            if e.month == month:
                monthly[e.account] = monthly.get(e.account, 0) + e.points
    sc = totals.get(account_id, 0)
    cams = {e.camera for e in mine}
    where = scoring.communes(conn, tabs, cams)
    states = state.effective_many(conn, [e.camera for e in mine if e.counted])
    counts, shapes = scoring.counters(conn, tabs, account_id, mine, where, states)
    tier = tiers.tier_of(sc)
    return {
        "points": {"total": sc, "month": monthly.get(account_id, 0),
                   "legacy": scoring.total([e for e in mine if e.legacy]),
                   "pending": sum(e.points for e in mine if not e.counted)},
        "rank": {"month": scoring.rank_of(account_id, monthly, names_ranked),
                 "all": scoring.rank_of(account_id, totals, names_ranked), "period": month,
                 "listed": account_id in names_ranked},
        "tier": tier,
        "badges": scoring.badge_board(counts, shapes),
        "mine": mine,
        "where": where,
    }  # fmt: skip


def pending_rows(conn, tabs, mine: list[scoring.Earned]) -> list[dict]:
    """The rows whose points are pending, newest first: the camera's name, the line, the
    points, the day it was published and the day it counts (None: a confirmation, or the
    team's decision, is waited for)."""
    waiting = sorted((e for e in mine if not e.counted),
                     key=lambda e: (e.published_on or date.max, e.uuid), reverse=True)  # fmt: skip
    states = state.effective_many(conn, [e.camera for e in waiting])
    out = []
    for e in waiting:
        st = states.get(e.camera)
        out.append({
            "uuid": e.uuid, "camera": e.camera,
            "name": st["name"]["value"] if st and not st["removed"] else None,
            "kind": e.kind, "line": LINE_OF.get(e.kind), "lines": (e.game or {}).get("lines", {}),
            "points": e.points,
            "published_on": e.published_on.isoformat() if e.published_on else None,
            "counts_on": e.day.isoformat() if e.day else None, "waits": e.waits,
        })  # fmt: skip
    return out


# --- routes ----------------------------------------------------------------------------------

AREA = r"^(\d[\dAB]|97\d|\d[\dAB]\d{3})$"  # a département's code, or a commune's


class SettingsIn(BaseModel):
    pseudonym: str | None = Field(default=None, max_length=64)
    public: bool | None = None
    history_pseudonym: bool | None = None
    leaderboard: bool | None = None
    # The page had beside « public » the sentence that says a public profile has the plan of the
    # cameras (go/compte/reglages.ts, go/connexion): without it, no point for that plan.
    places_said: bool = False
    # « montrer le plan », of an account public since before that sentence: the places shown without
    # going private, so without leaving the leaderboard. Sent by that button alone.
    show_places: bool = False


def settings_of(conn, account_id: str) -> dict:
    """What GET /api/me/settings answers; 401 session, the account deleted since it was read."""
    row = conn.execute(
        "SELECT pseudonym, public, history_pseudonym, leaderboard, places_public_on IS NOT NULL"
        " FROM accounts WHERE id = %s",
        (account_id,),
    ).fetchone()
    if row is None:
        raise HTTPException(401, "session")
    pseudonym, public, signs, board, places = row
    return {"pseudonym": pseudonym, "public": public, "history_pseudonym": signs,
            "leaderboard": board, "places": places}  # fmt: skip


def install(api: ModuleType) -> None:
    """The game's routes on the API's app (lacarte.api.app calls this at its end)."""
    r = api.app
    pool = lambda: api.pool  # noqa: E731 — the pool is opened by the app's lifespan

    def page(offset: int, limit: int) -> tuple[int, int]:
        return max(offset, 0), min(max(limit, 1), PAGE_MAX)

    @r.get("/api/me/dashboard")
    def dashboard(
        who: Annotated[object, Depends(api.author)],
        which: Literal["all", "created", "modified"] = "all",
        offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
        limit: Annotated[int, Query(ge=1, le=PAGE_MAX)] = PAGE,
    ):
        """« Mon compte »: points (counted overall and this month, pending apart), ranks,
        tier and the next one, the pending rows with the day each counts, how many changes
        of the old queue the team has yet to read (`reviewing`: in no list nor count until
        then), badges, the account's cameras (a page) and their communes. Signed in."""
        today = date.today()
        with pool().connection() as conn:
            tabs = gametables.get(conn)
            items = scoring.earned(conn, today)
            b = board_of(conn, tabs, who.id, today, items, scoring.ranked_accounts(conn))
            inv = inventory(conn, tabs, who.id, which, *page(offset, limit), with_at=True,
                            own=True)  # fmt: skip
            where = scoring.communes(conn, tabs, inv["ids"])
            units, towns = places_of(tabs, where, inv["ids"])
            pending = pending_rows(conn, tabs, b["mine"])
            since = conn.execute("SELECT to_char(created_month, 'YYYY-MM') FROM accounts"
                                 " WHERE id = %s", (who.id,)).fetchone()[0]  # fmt: skip
            reviewing = conn.execute(
                "SELECT count(*) FROM contributions WHERE author_id = %s AND status = 'pending'"
                " AND points IS NULL AND kind NOT IN ('agree', 'disagree')",
                (who.id,)).fetchone()[0]  # fmt: skip
        inv.pop("ids")
        return JSONResponse({
            "pseudonym": who.pseudonym, "since": since, "reviewing": reviewing,
            "points": b["points"], "rank": b["rank"], "tier": b["tier"],
            "cameras": inv["counts"]["all"], "communes": units, "towns": towns,
            "pending": pending, "badges": b["badges"], "inventory": inv,
        }, headers={"Cache-Control": "no-store"})  # fmt: skip

    @r.get("/api/cameras/recent")
    def recent_cameras(_who: Annotated[object, Depends(api.author)]):
        """The cameras added, changed or confirmed here in the last `asked_again.days` days
        (lacarte.api.asked), whose « toujours là ? » is put to nobody: « à faire tout près »
        reads the whole list, so that what is around the reader stays on her device. Ids alone,
        as their public histories say; OpenStreetMap's edits are in the tiles. Signed in
        (the account's page alone reads it)."""
        from lacarte.api import asked, hidden  # the first imports this module

        with pool().connection() as conn:
            cams = hidden.told(conn, asked.changed(conn))
        return JSONResponse({"cameras": sorted(cams)},
                            headers={"Cache-Control": "no-store"})  # fmt: skip

    @r.get("/api/profile")
    def profile(
        pseudonym: Annotated[str, Query(max_length=64)],
        which: Literal["all", "created", "modified"] = "all",
        offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
        limit: Annotated[int, Query(ge=1, le=PAGE_MAX)] = PAGE,
    ):
        """A public account's profile (accounts.public: its owner's choice, off by default):
        since when, its points and rank this month, its badges earned, its towns and
        communes with their counts, its cameras (name, kind, rarity, commune; never an
        address nor a day). Where they stand (`at`, and `places`: true) only when the account
        chose « public » having been told (accounts.places_public_on, migration 037). 404 for
        an unknown, private, test, disabled or unclaimed account alike. Anyone."""
        if not auth.PSEUDONYM_RE.fullmatch(pseudonym):
            api.fail(404, "unknown_profile")
        today = date.today()
        with pool().connection() as conn:
            row = conn.execute(
                "SELECT a.id::text, a.pseudonym, to_char(a.created_month, 'YYYY-MM'),"
                " a.places_public_on IS NOT NULL"
                f" FROM accounts a WHERE lower(a.pseudonym) = lower(%s) AND {scoring.PUBLIC}",
                (pseudonym,),
            ).fetchone()
            if row is None:
                api.fail(404, "unknown_profile")
            account, name, since, places = row
            tabs = gametables.get(conn)
            items = scoring.earned(conn, today)
            b = board_of(conn, tabs, account, today, items, scoring.ranked_accounts(conn))
            inv = inventory(conn, tabs, account, which, *page(offset, limit), with_at=places)
            where = scoring.communes(conn, tabs, inv["ids"])
            units, towns = places_of(tabs, where, inv["ids"])
        inv.pop("ids")
        earned_badges = {f: v["level"] for f, v in b["badges"]["families"].items() if v["level"]}
        return JSONResponse({
            "pseudonym": name, "since": since,
            "points": {"total": b["points"]["total"], "month": b["points"]["month"]},
            "rank": {k: b["rank"][k] for k in ("month", "all", "period")}
            if b["rank"]["listed"] else None,
            "badges": earned_badges, "cameras": inv["counts"]["all"],
            "towns": towns, "communes": units, "inventory": inv,
            **({"places": True} if places else {}),
        }, headers={"Cache-Control": "no-store"})  # fmt: skip

    @r.get("/api/classement")
    def classement(
        who: Annotated[object, Depends(api.visitor)],
        period: Literal["month", "all"] = "month",
        area: Annotated[str | None, Query(pattern=AREA)] = None,
        offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
        limit: Annotated[int, Query(ge=1, le=PAGE_MAX)] = TOP,
    ):
        """The leaderboard: the public accounts that keep « au classement » on, by counted
        points this month or since the beginning, in a département or a commune or
        everywhere: rank, pseudonym, its main town, cameras, towns, points. The caller's own
        row (and rank, as if she were listed) even below the page, to her only. Anyone."""
        today = date.today()
        month = scoring.this_month(today) if period == "month" else None
        with pool().connection() as conn:
            tabs = gametables.get(conn)
            names_ranked = scoring.ranked_accounts(conn)
            items = scoring.earned(conn, today)
            keep = set(names_ranked) | ({who.id} if who else set())
            items = [e for e in items if e.account in keep]
            where = scoring.communes(conn, tabs, {e.camera for e in items if e.counted})
            per = scoring.lines(items, tabs, where, month, area)
        pts = {a: ln.points for a, ln in per.items()}
        ranked = scoring.ranking(pts, names_ranked)

        def line(rank, account, p):
            ln = per[account]
            town = ln.towns.most_common(1)[0][0] if ln.towns else None
            return {"rank": rank, "pseudonym": names_ranked.get(account) or who.pseudonym,
                    "town": place_answer(tabs, town), "cameras": len(ln.cameras),
                    "towns": len(ln.towns), "points": p,
                    "me": who is not None and account == who.id}  # fmt: skip

        o, n = page(offset, limit)
        rows = [line(*t) for t in ranked[o : o + n]]
        me = None
        if who is not None and who.id in per:
            me = {**line(scoring.rank_of(who.id, pts, names_ranked), who.id, pts[who.id]),
                  "listed": who.id in names_ranked}  # fmt: skip
        return JSONResponse({
            "period": period, "month": scoring.this_month(today), "area": area,
            "total": len(ranked), "offset": o, "limit": n, "rows": rows, "me": me,
        }, headers={"Cache-Control": "no-store"})  # fmt: skip

    @r.get("/api/me/settings")
    def my_settings(who: Annotated[object, Depends(api.author)]):
        """« Réglages »: the pseudonym, public or private, sign my cameras, in the
        leaderboard. Signed in."""
        with pool().connection() as conn:
            return settings_of(conn, who.id)

    @r.post("/api/me/settings")
    def change_settings(body: SettingsIn, who: Annotated[object, Depends(api.author)]):
        """What changes (the others as they are), answered as GET. A pseudonym follows the
        sign-up's rule (2 to 32 of A-Z a-z 0-9 . _ -; 422 pseudonym_invalid) and is free
        whatever its case, and none of the team's (409 pseudonym_taken); the history reads
        the account, so every signed camera shows the new one at once. A private account made
        public is out of the leaderboard unless `leaderboard` comes with it, and its profile
        has the plan of its cameras only if `places_said` does; `show_places` says so later, of
        a public account that was not told. Signed in."""
        with pool().connection() as conn, conn.transaction():
            if body.pseudonym is not None and body.pseudonym != who.pseudonym:
                if not auth.PSEUDONYM_RE.fullmatch(body.pseudonym):
                    api.fail(422, "pseudonym_invalid")
                if names.reserved(body.pseudonym):
                    api.fail(409, "pseudonym_taken")
                taken = conn.execute(
                    "SELECT EXISTS (SELECT FROM accounts WHERE lower(pseudonym) = lower(%s)"
                    " AND id <> %s)", (body.pseudonym, who.id)).fetchone()[0]  # fmt: skip
                if taken:
                    api.fail(409, "pseudonym_taken")
                conn.execute("UPDATE accounts SET pseudonym = %s WHERE id = %s",
                             (body.pseudonym, who.id))  # fmt: skip
            # The page shows a private account out of the leaderboard, whatever was chosen
            # before: made public, it stays out unless the same request says otherwise.
            if body.public and body.leaderboard is None:
                conn.execute("UPDATE accounts SET leaderboard = false"
                             " WHERE id = %s AND NOT public", (who.id,))  # fmt: skip
            # Told, and passing to public: the day is kept, with « public » in one write (the
            # database drops a day without it, migration 037).
            if body.public and body.places_said:
                conn.execute("UPDATE accounts SET public = true, places_public_on = current_date"
                             " WHERE id = %s AND NOT public", (who.id,))  # fmt: skip
            for key in ("public", "history_pseudonym", "leaderboard"):
                value = getattr(body, key)
                if value is not None:
                    conn.execute(f"UPDATE accounts SET {key} = %s WHERE id = %s", (value, who.id))
            if body.show_places:  # after `public`: a private account sets no day
                conn.execute("UPDATE accounts SET places_public_on = current_date WHERE id = %s"
                             " AND public AND places_public_on IS NULL", (who.id,))  # fmt: skip
            return settings_of(conn, who.id)
