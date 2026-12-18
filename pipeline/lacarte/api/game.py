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
  team when its « noms » switch is on (site_thresholds names_held), else published and
  flagged (payload.name_alert).

Routes (install()): GET /api/me/dashboard, GET and POST /api/me/settings (signed in),
GET /api/profile and GET /api/classement (anyone; the caller's own row when signed in),
and the team's GET /api/review/suivi/names, POST /api/review/suivi/name (as /api/review/*).
"""

import json
import uuid as uuidlib
from datetime import date
from types import ModuleType
from typing import Annotated, Literal

from fastapi import Depends, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from lacarte import participation
from lacarte.api import auth, gametables, live, score, state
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


def allows(conn, account_id: str, right: str) -> bool:
    """Whether the account's tier allows `right` (one of RIGHTS): its score (legacy points
    and counted new ones, never pending ones) at the tier's threshold. Staff are not exempt."""
    if right not in RIGHTS:
        raise ValueError(right)
    return tiers.has_right(score.score(conn, account_id), RIGHT_OF[right])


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


def names_held(conn) -> bool:
    """The team's « noms » switch (site_thresholds names_held, on without its row)."""
    row = conn.execute("SELECT value FROM site_thresholds WHERE key = 'names_held'").fetchone()
    return row is None or row[0] != 0


def hold(conn, uid: str, camera_id: str, author_id: str | None, name: str, origin: str,
         digest: str | None = None) -> None:  # fmt: skip
    conn.execute(
        "INSERT INTO name_holds (uuid, camera_id, author_id, name, origin, body_sha256)"
        " VALUES (%s, %s, %s, %s, %s, %s)",
        (uid, camera_id, author_id, name, origin, digest),
    )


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
        code = score.communes(conn, tabs, [cam]).get(cam)
        step = step_of(tabs, st, code)
        line = LINE_OF.get(kind)
        real = answer not in NO_ANSWER and not (kind == "direction" and
                                               row.get("direction_deg") is None)  # fmt: skip
        if kind == "verify":
            if answer in ("present", "not_found"):
                split = {"still_there": points.still_there_points(step or COMMON)}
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


def rarity_kinds() -> list[str]:
    return rules.game()["rarity"]["kinds"]["values"]


# --- the sheet -------------------------------------------------------------------------------


def rights_of(conn, camera_id: str, account_id: str, st: dict, points_now: int) -> dict:
    """What the reader may do on this camera, and the points still missing when her tier
    does not allow it: rename (after a change of hers), move (her own add, or the tier),
    ask for a deletion."""

    def right(name: str, allowed: bool) -> dict:
        need = threshold_of(name)
        return {"allowed": allowed, "missing": 0 if points_now >= need else need - points_now}

    own = conn.execute(
        "SELECT EXISTS (SELECT FROM contributions WHERE kind = 'add' AND camera_id = %s"
        " AND author_id = %s)", (camera_id, account_id)).fetchone()[0]  # fmt: skip
    has = {r: tiers.has_right(points_now, RIGHT_OF[r]) for r in RIGHTS}
    did = changed(conn, camera_id, account_id)
    return {
        "rename": {**right("rename", has["rename"] and did), "needs_change": not did},
        "move": {**right("move_other", has["move_other"] or own), "own": own},
        "request_removal": right("request_removal", has["request_removal"]),
    }


def pending_box(items: list[score.Earned], camera_id: str) -> dict | None:
    """« Après l'envoi »: the reader's points still pending on this camera, the day they
    count (the latest of her rows; None when one waits for a confirmation only), and the
    sends she may undo."""
    mine = [e for e in items if e.camera == camera_id and not e.counted]
    if not mine:
        return None
    days = [e.day for e in mine]
    return {
        "points": sum(e.points for e in mine),
        "counts_on": None if None in days else max(days).isoformat(),
        "waits": sorted({e.waits for e in mine}),
        "uuids": sorted(e.uuid for e in mine),
        "undo": any(e.published_on is not None for e in mine),
    }


def camera_extras(conn, camera_id: str, st: dict, who) -> dict:
    """What GET /api/camera adds for its reader (`who`: the session's account or None): the
    camera's rarity (step, multiplier) and commune, the points each line and « toujours
    là ? » are worth now (to anyone not signed in; to the reader, 0 on a line she was already
    paid for), her rights here, and her pending points box."""
    tabs = gametables.get(conn)
    code = score.communes(conn, tabs, [camera_id]).get(camera_id)
    step = step_of(tabs, st, code)
    sheet = points.sheet_points(points.line_states(kind_of(st), known(st)), step or COMMON)
    out = {
        "rarity": rarity_answer(step),
        "commune": place_answer(tabs, code),
        "points": sheet,
        "rights": None,
        "pending_points": None,
    }
    if who is None:
        return out
    paid = paid_lines(conn, who.id, camera_id)
    out["points"] = {k: 0 if k in paid else v for k, v in sheet.items()}
    items = score.earned(conn, date.today(), who.id)
    out["rights"] = rights_of(conn, camera_id, who.id, st, score.total(items))
    out["pending_points"] = pending_box(items, camera_id)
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
    items = score.earned(conn, date.today(), who.id)
    mine = next((e for e in items if e.uuid == uid), None)
    st = state.effective(conn, cam)
    return {"game": {
        "points": pts, "lines": (g or {}).get("lines", {}),
        "rarity": rarity_answer((g or {}).get("step")),
        "pending": mine is not None and not mine.counted,
        "counts_on": mine.day.isoformat() if mine and not mine.counted and mine.day else None,
        "camera": {"name": st["name"]["value"] if st else None,
                   "surveyed": {"n": st["surveyed"], "of": len(state.LINES)} if st else None},
        "account": {"points": score.total(items),
                    "pending": sum(e.points for e in items if not e.counted)},
    }}  # fmt: skip


# --- the account's cameras -------------------------------------------------------------------

INVENTORY_SQL = """
SELECT c.camera_id, bool_or(c.kind = 'add'),
       max(coalesce(c.published_on, c.decided_on, c.day))
FROM contributions c
WHERE c.author_id = %s
  AND c.kind IN ('add', 'move', 'shape', 'direction', 'operator', 'height', 'tilt')
  AND coalesce(c.answer, '') NOT IN ('unknown', 'not_visible')
  AND (c.status = 'published'
       OR (c.points IS NULL AND c.status IN ('validated', 'applied', 'superseded')))
  AND NOT EXISTS (SELECT FROM hidden_cameras h WHERE h.camera_id = c.camera_id)
  AND NOT EXISTS (SELECT FROM contributions d WHERE d.camera_id = c.camera_id
                  AND d.status = 'published' AND d.kind = 'verify' AND d.answer = 'not_found')
GROUP BY c.camera_id
ORDER BY 3 DESC, 1
"""


def inventory(conn, tabs, account_id: str, which: str, offset: int, limit: int,
              where: dict | None = None) -> dict:  # fmt: skip
    """The account's cameras, newest first: those it created (its add stands) and those it
    modified (a published or accepted change of a line, not its own add) — disjoint —, how
    many of each, and a page of `which` (all, created, modified): name, kind, rarity step,
    commune, n / 6. Never an address nor a day."""
    rows = conn.execute(INVENTORY_SQL, (account_id,)).fetchall()
    created = [c for c, add, _ in rows if add]
    chosen = [c for c, add, _ in rows if which == "all" or add == (which == "created")]
    page = chosen[offset : offset + limit]
    states = state.effective_many(conn, page)
    where = where if where is not None else score.communes(conn, tabs, page)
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


def board_of(conn, tabs, account_id: str, today: date, items_all: list[score.Earned],
             names_ranked: dict[str, str]) -> dict:  # fmt: skip
    """The figures the dashboard and the profile share: points (counted in total and this
    month, pending), ranks (overall and this month), tier, badges."""
    month = score.this_month(today)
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
    where = score.communes(conn, tabs, cams)
    states = state.effective_many(conn, [e.camera for e in mine if e.counted])
    counts, shapes = score.counters(conn, tabs, account_id, mine, where, states)
    tier = tiers.tier_of(sc)
    return {
        "points": {"total": sc, "month": monthly.get(account_id, 0),
                   "legacy": score.total([e for e in mine if e.legacy]),
                   "pending": sum(e.points for e in mine if not e.counted)},
        "rank": {"month": score.rank_of(account_id, monthly, names_ranked),
                 "all": score.rank_of(account_id, totals, names_ranked), "period": month,
                 "listed": account_id in names_ranked},
        "tier": tier,
        "badges": score.badge_board(counts, shapes),
        "mine": mine,
        "where": where,
    }  # fmt: skip


def pending_rows(conn, tabs, mine: list[score.Earned]) -> list[dict]:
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
            "uuid": e.uuid, "camera": e.camera, "name": st["name"]["value"] if st else None,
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


class NameDecisionIn(BaseModel):
    uuid: str = Field(max_length=36)
    decision: Literal["accept", "refuse"]


def settings_of(conn, account_id: str) -> dict:
    pseudonym, public, signs, board = conn.execute(
        "SELECT pseudonym, public, history_pseudonym, leaderboard FROM accounts WHERE id = %s",
        (account_id,),
    ).fetchone()
    return {"pseudonym": pseudonym, "public": public, "history_pseudonym": signs,
            "leaderboard": board}  # fmt: skip


def decide_hold(conn, reviewer_id: str, uid: str, accept: bool) -> dict | None:
    """A held name accepted (a published `name` row, its author's, with the hold's uuid: the
    camera bears it at once) or refused; None when no name waits under that uuid."""
    row = conn.execute(
        "SELECT camera_id, author_id::text, name, received_on, body_sha256 FROM name_holds"
        " WHERE uuid = %s AND decision IS NULL FOR UPDATE", (uid,)).fetchone()  # fmt: skip
    if row is None:
        return None
    cam, author, name, received, digest = row
    conn.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (cam,))
    conn.execute(
        "UPDATE name_holds SET decision = %s, decided_on = current_date, decided_by_id = %s"
        " WHERE uuid = %s", ("accepted" if accept else "refused", reviewer_id, uid))  # fmt: skip
    if not accept:
        return {"uuid": uid, "camera": cam, "decision": "refused"}
    st = state.effective(conn, cam)
    if st is None or st["removed"]:
        return {"uuid": uid, "camera": cam, "decision": "accepted", "published": False}
    x, y = st["lines"]["position"]["value"]
    payload = {"held": True}
    pts = award(conn, {"kind": "name", "camera_id": cam, "answer": name, "author_id": author,
                       "state": st, "payload": payload})  # fmt: skip
    # As the send would have been written (lacarte.api.app): the camera's OSM element and
    # tags, or, for an added camera, its add as the target. Its send's digest (a rename):
    # the same send again answers published, not a conflict.
    conn.execute(
        "INSERT INTO contributions (uuid, kind, camera_id, osm_type, osm_id, osm_version,"
        " osm_timestamp, build_id, author_id, day, answer, target, geom, payload, body_sha256,"
        " osm_tags, status, prior, points) SELECT %(u)s, 'name', %(c)s, c.osm_type, c.osm_id,"
        " c.osm_version, c.osm_timestamp, (SELECT build_id FROM meta), %(a)s, %(d)s, %(n)s,"
        " CASE WHEN c.osm_type IS NULL THEN (SELECT uuid FROM contributions"
        " WHERE kind = 'add' AND camera_id = %(c)s) END,"
        " ST_SetSRID(ST_MakePoint(%(x)s, %(y)s), 2154), %(p)s, %(s)s,"
        " coalesce(c.tags, '{}'), 'published', %(prior)s, %(pts)s"
        " FROM (SELECT 1) one LEFT JOIN cameras c ON c.camera_id = %(c)s",
        {"u": uid, "c": cam, "a": author, "d": received, "n": name, "x": x, "y": y,
         "p": json.dumps(payload), "s": digest or "held",
         "prior": json.dumps(state.prior(st, "name")), "pts": pts},
    )  # fmt: skip
    return {"uuid": uid, "camera": cam, "decision": "accepted", "published": True}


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
        tier and the next one, the pending rows with the day each counts, badges, the
        account's cameras (a page) and their communes. Signed in."""
        today = date.today()
        with pool().connection() as conn:
            tabs = gametables.get(conn)
            items = score.earned(conn, today)
            b = board_of(conn, tabs, who.id, today, items, score.ranked_accounts(conn))
            inv = inventory(conn, tabs, who.id, which, *page(offset, limit))
            where = score.communes(conn, tabs, inv["ids"])
            units, towns = places_of(tabs, where, inv["ids"])
            pending = pending_rows(conn, tabs, b["mine"])
            since = conn.execute("SELECT to_char(created_month, 'YYYY-MM') FROM accounts"
                                 " WHERE id = %s", (who.id,)).fetchone()[0]  # fmt: skip
        inv.pop("ids")
        return JSONResponse({
            "pseudonym": who.pseudonym, "since": since,
            "points": b["points"], "rank": b["rank"], "tier": b["tier"],
            "cameras": inv["counts"]["all"], "communes": units, "towns": towns,
            "pending": pending, "badges": b["badges"], "inventory": inv,
        }, headers={"Cache-Control": "no-store"})  # fmt: skip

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
        address nor a day). 404 for an unknown, private, test, disabled or unclaimed
        account alike. Anyone."""
        if not auth.PSEUDONYM_RE.fullmatch(pseudonym):
            api.fail(404, "unknown_profile")
        today = date.today()
        with pool().connection() as conn:
            row = conn.execute(
                "SELECT a.id::text, a.pseudonym, to_char(a.created_month, 'YYYY-MM')"
                f" FROM accounts a WHERE lower(a.pseudonym) = lower(%s) AND {score.PUBLIC}",
                (pseudonym,),
            ).fetchone()
            if row is None:
                api.fail(404, "unknown_profile")
            account, name, since = row
            tabs = gametables.get(conn)
            items = score.earned(conn, today)
            b = board_of(conn, tabs, account, today, items, score.ranked_accounts(conn))
            inv = inventory(conn, tabs, account, which, *page(offset, limit))
            where = score.communes(conn, tabs, inv["ids"])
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
        month = score.this_month(today) if period == "month" else None
        with pool().connection() as conn:
            tabs = gametables.get(conn)
            names_ranked = score.ranked_accounts(conn)
            items = score.earned(conn, today)
            keep = set(names_ranked) | ({who.id} if who else set())
            items = [e for e in items if e.account in keep]
            where = score.communes(conn, tabs, {e.camera for e in items if e.counted})
            per = score.lines(items, tabs, where, month, area)
        pts = {a: ln.points for a, ln in per.items()}
        ranked = score.ranking(pts, names_ranked)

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
            me = {**line(score.rank_of(who.id, pts, names_ranked), who.id, pts[who.id]),
                  "listed": who.id in names_ranked}  # fmt: skip
        return JSONResponse({
            "period": period, "month": score.this_month(today), "area": area,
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
        whatever its case (409 pseudonym_taken); the history reads the account, so every
        signed camera shows the new one at once. Signed in."""
        with pool().connection() as conn, conn.transaction():
            if body.pseudonym is not None and body.pseudonym != who.pseudonym:
                if not auth.PSEUDONYM_RE.fullmatch(body.pseudonym):
                    api.fail(422, "pseudonym_invalid")
                taken = conn.execute(
                    "SELECT EXISTS (SELECT FROM accounts WHERE lower(pseudonym) = lower(%s)"
                    " AND id <> %s)", (body.pseudonym, who.id)).fetchone()[0]  # fmt: skip
                if taken:
                    api.fail(409, "pseudonym_taken")
                conn.execute("UPDATE accounts SET pseudonym = %s WHERE id = %s",
                             (body.pseudonym, who.id))  # fmt: skip
            for key in ("public", "history_pseudonym", "leaderboard"):
                value = getattr(body, key)
                if value is not None:
                    conn.execute(f"UPDATE accounts SET {key} = %s WHERE id = %s", (value, who.id))
            return settings_of(conn, who.id)

    @r.get("/api/review/suivi/names")
    def team_names(who: Annotated[object, Depends(api.staff)]):
        """The names held for the team (« nom retenu »), oldest first: the camera, the name,
        at creation or a rename, the day, its author's pseudonym."""
        with pool().connection() as conn:
            rows = conn.execute(
                "SELECT h.uuid::text, h.camera_id, h.name, h.origin, h.received_on::text,"
                " a.pseudonym FROM name_holds h LEFT JOIN accounts a ON a.id = h.author_id"
                " WHERE h.decision IS NULL ORDER BY h.received_on, h.uuid"
            ).fetchall()
        keys = ("uuid", "camera", "name", "origin", "day", "author")
        return {"names": [dict(zip(keys, r, strict=True)) for r in rows]}

    @r.post("/api/review/suivi/name")
    def team_name(body: NameDecisionIn, who: Annotated[object, Depends(api.staff)]):
        """A held name accepted (the camera bears it at once, its author's rename) or
        refused (the camera keeps its name). 409 not_held when none waits."""
        uid = api.v4(body.uuid)
        api.review_rate(who)
        with pool().connection() as conn, conn.transaction():
            done = decide_hold(conn, who.id, uid, body.decision == "accept")
            if done is None:
                api.fail(409, "not_held")
            api.journal(conn, who, "publish" if body.decision == "accept" else "refuse",
                        target=uid, detail={"what": "name", "camera": done["camera"]})  # fmt: skip
        return done
