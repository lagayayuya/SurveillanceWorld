"""What an account has earned (Surveillance Go, rules/game.yaml `points`, `pending`, `tiers`,
`badges`), computed on read from days: nothing about a row's state is stored.

A row that earns is a contribution received in `live` mode (`points` > 0, written at
publish by lacarte.api.game.award; NULL on every legacy row). Its points are:
- pending while it waits: a deletion signal before the team grants it; a published row until
  another account confirms the camera — a published « toujours là ? oui », or the same
  answer on the same line, on or after its day — or until `pending.days` days have passed
  without a contest (counts_on: its day + 7);
- counted from the first of those days (counted_on, its month the month it counts in);
- nothing once undone, refused or withdrawn.
A contest freezes the clock: another account's later published row giving another value to
the same line, or a pending deletion signal on the camera, received by the day it would
count. Only a confirmation counts it then. A contest that comes after that day changes
nothing: a counted point is never taken back but by an undo.

Legacy rows (points NULL) keep the old scale (rules/leaderboard.yaml through
lacarte.api.leaderboard.awards), counted once accepted (validated, applied, superseded; an
old queue's row the team published since counts as accepted, in the month decided).
Score = legacy points + counted new points; pending ones are shown apart and count for
nothing else (tier, badges, ranking).
"""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, replace
from datetime import date, timedelta

from lacarte.api import auth, leaderboard, state
from lacarte.api.places import communes
from lacarte_jeu import badges, rules

LINE_KINDS = ("move", "shape", "direction", "operator", "height", "tilt")
NO_ANSWER = ("unknown", "not_visible", "unsure")
CONTESTED_KINDS = ("shape", "operator", "height", "tilt", "direction")


def pending_days() -> int:
    return int(rules.game()["pending"]["days"])


# A row that earns, with its confirmation's day and whether a contest froze it. {f}: more
# conditions on c (an author, or there being one: a deleted account's row earns nobody anything,
# and lacarte.api.asked alone reads it, anyone's confirmation then being someone else's).
ROWS_SQL = """
SELECT c.uuid::text, c.author_id::text, c.camera_id, c.kind, c.answer, c.status,
       c.published_on, c.points, c.payload->'game',
       least(
        (SELECT min(o.published_on) FROM contributions o
         WHERE o.camera_id = c.camera_id AND o.kind = 'verify' AND o.status = 'published'
           AND o.published_on >= c.published_on AND o.answer = 'present'
           AND (o.author_id IS DISTINCT FROM c.author_id OR c.author_id IS NULL)),
        (SELECT min(o.published_on) FROM contributions o
         WHERE c.kind IN ('shape', 'operator', 'height', 'tilt', 'direction')
           AND o.camera_id = c.camera_id AND o.kind = c.kind AND o.status = 'published'
           AND o.published_on >= c.published_on
           AND (o.author_id IS DISTINCT FROM c.author_id OR c.author_id IS NULL)
           AND o.answer IS NOT DISTINCT FROM c.answer
           AND o.direction_deg IS NOT DISTINCT FROM c.direction_deg),
        -- What a merge brought (lacarte.api.merging): counted already, it stays so.
        (c.payload->'merged'->>'counted')::date),
       EXISTS (SELECT FROM contributions o
        WHERE o.camera_id = c.camera_id AND o.status = 'published'
          AND o.published_on BETWEEN c.published_on AND c.published_on + %(days)s
          AND o.published_seq > c.published_seq
          AND o.author_id IS DISTINCT FROM c.author_id
          AND o.kind = (CASE c.kind WHEN 'add' THEN 'move' ELSE c.kind END)
          AND o.kind IN ('move', 'shape', 'operator', 'height', 'tilt', 'direction')
          AND coalesce(o.answer, '') NOT IN ('unknown', 'not_visible')
          AND (o.kind = 'move' OR (o.answer, o.direction_deg)
                                  IS DISTINCT FROM (c.answer, c.direction_deg)))
       OR EXISTS (SELECT FROM contributions o
        WHERE o.camera_id = c.camera_id AND o.status = 'pending' AND o.kind = 'verify'
          AND o.answer = 'not_found' AND o.author_id IS DISTINCT FROM c.author_id
          AND o.received_on <= coalesce(c.published_on + %(days)s, current_date))
       -- Deleted by the team meanwhile (018), or by a request it granted: it waits as long as its
       -- camera is off the map, but for the request itself. Counted the last of these days, it
       -- stays, deleted that same day or not. A camera whose add is undone was not taken off: the
       -- list, whatever it says of it, changes nothing.
       OR (NOT (c.kind = 'verify' AND c.answer IS NOT DISTINCT FROM 'not_found') AND (EXISTS (
          SELECT FROM hidden_cameras h WHERE h.camera_id = c.camera_id
          AND h.added_on < coalesce(c.published_on + %(days)s, current_date + 1)
          AND NOT EXISTS (SELECT FROM contributions a WHERE a.camera_id = c.camera_id
                          AND a.kind = 'add' AND a.status = 'undone'))
        OR EXISTS (SELECT FROM contributions o WHERE o.camera_id = c.camera_id
          AND o.status = 'published' AND o.kind = 'verify' AND o.answer = 'not_found'
          AND o.published_on < coalesce(c.published_on + %(days)s, current_date + 1)))),
       coalesce(c.published_seq, 0)
FROM contributions c
WHERE c.points > 0 AND c.status IN ('published', 'pending') {f}
"""


@dataclass(frozen=True)
class Earned:
    """What one row earns (or one legacy award): `counted` with its day, or pending with the
    day it will count (None: it waits for a confirmation or the team)."""

    uuid: str
    account: str
    camera: str
    kind: str
    answer: str | None
    points: int
    counted: bool
    day: date | None  # counted: the day it counted; pending: the day it will (or None)
    month: str | None  # counted: YYYY-MM
    legacy: bool = False
    published_on: date | None = None
    waits: str | None = None  # pending: confirmation, contest or team
    game: dict | None = None  # payload.game: step, lines, commune


def judged(row: tuple, today: date) -> Earned:
    (uid, account, cam, kind, answer, status, published_on, pts, game, confirmed_on,
     contested, _) = row  # fmt: skip
    if status == "pending":
        return Earned(uid, account, cam, kind, answer, pts, False, None, None,
                      waits="team", game=game)  # fmt: skip
    due = published_on + timedelta(days=pending_days())
    days = [d for d in (confirmed_on, None if contested else due) if d is not None and d <= today]
    if days:
        on = min(days)
        return Earned(uid, account, cam, kind, answer, pts, True, on, on.strftime("%Y-%m"),
                      published_on=published_on, game=game)  # fmt: skip
    return Earned(uid, account, cam, kind, answer, pts, False, None if contested else due,
                  None, published_on=published_on,
                  waits="contest" if contested else "confirmation", game=game)  # fmt: skip


def new_rows(conn, today: date, account: str | None = None) -> list[Earned]:
    f, args = "AND c.author_id IS NOT NULL", {}
    if account:
        f, args = "AND c.author_id = %(who)s", {"who": account}
    rows = conn.execute(ROWS_SQL.format(f=f), {"days": pending_days(), **args}).fetchall()
    return once(sorted(((judged(r, today), r[-1]) for r in rows),
                       key=lambda p: (not p[0].counted, p[1])))  # fmt: skip


def once(items: list[tuple[Earned, int]]) -> list[Earned]:
    """A line of a camera pays its author once (lacarte.api.game.paid_lines says it at the
    send): when an answer taken back and sent again is published again, or a merge brings it
    back, beside the one paid since, the first counted keeps the points."""
    paid: dict[tuple[str, str], set[str]] = defaultdict(set)
    out = []
    for e, _ in items:
        lines = {k: v for k, v in ((e.game or {}).get("lines") or {}).items() if v}
        had = paid[(e.account, e.camera)]
        points = e.points - sum(v for k, v in lines.items() if k in had)
        had |= set(lines)
        if points > 0:
            out.append(e if points == e.points else replace(e, points=points))
    return out


def counted_on(conn, uuids: list[str], today: date | None = None) -> dict[str, date]:
    """uuid -> the day its points counted, for those of these changes whose points do."""
    rows = conn.execute(ROWS_SQL.format(f="AND c.author_id IS NOT NULL"
                                        " AND c.uuid = ANY(%(uuids)s::uuid[])"),
                        {"days": pending_days(), "uuids": uuids}).fetchall()  # fmt: skip
    judges = [judged(r, today or date.today()) for r in rows]
    return {e.uuid: e.day for e in judges if e.counted}


# The legacy rows as the old scale reads them: an old queue's row the team published since
# (028) is accepted, in the month decided.
LEGACY_SQL = (
    "SELECT uuid::text, kind, camera_id, author_id::text,"
    " CASE status WHEN 'published' THEN 'validated' ELSE status END, answer, on_site,"
    " target::text, decided_on, day, osm_tags, decided_by_id::text FROM contributions"
    " WHERE author_id IS NOT NULL AND points IS NULL AND kind NOT IN ('agree', 'disagree') {f}"
    " ORDER BY day, uuid"
)


def legacy_rows(conn, account: str | None = None) -> list[leaderboard.Row]:
    f, args = ("AND author_id = %s", (account,)) if account else ("", ())
    return [leaderboard.Row(*r) for r in conn.execute(LEGACY_SQL.format(f=f), args)]


def legacy_earned(conn, account: str | None = None) -> list[Earned]:
    """The legacy rows' accepted awards (the old scale, an add's bonus included): an
    account's own awards depend on its own rows only, so one account's are read alone."""
    rows = legacy_rows(conn, account)
    by_uuid = {r.uuid: r for r in rows}
    out = []
    for a in leaderboard.awards(rows):
        if not a.accepted:
            continue
        r = by_uuid[a.uuid]
        out.append(Earned(a.uuid, a.account, a.camera_id, "bonus" if a.bonus else r.kind,
                          r.answer, a.points, True, r.decided_on or r.day, a.month,
                          legacy=True))  # fmt: skip
    return out


# What everyone's earned items depend on, read in one cheap pass: a new publication, an undo
# or « rétablir » (an event), a deletion signal received or decided, a decision, a camera
# deleted by the team or put back, an account deleted (its rows without author) change it.
# Everyone's items are kept for the last one (per process), so the leaderboard, the dashboards
# and the profiles read them once per change, not once per request.
FINGERPRINT_SQL = (
    "SELECT max(published_seq), count(*), count(author_id),"
    " count(*) FILTER (WHERE status = 'pending'), count(*) FILTER (WHERE status = 'undone'),"
    " count(*) FILTER (WHERE status IN ('validated', 'applied', 'superseded')),"
    " max(decision_seq), sum(published_on - DATE '2000-01-01'),"
    " sum(received_on - DATE '2000-01-01'), (SELECT max(seq) FROM contribution_events),"
    " (SELECT md5(string_agg(camera_id || added_on, ' ' ORDER BY camera_id)) FROM hidden_cameras)"
    " FROM contributions"
)
_everyone: list = [None]  # (key, items), replaced whole


def earned(conn, today: date, account: str | None = None) -> list[Earned]:
    if account is not None:
        return [*legacy_earned(conn, account), *new_rows(conn, today, account)]
    key = (today, pending_days(), *conn.execute(FINGERPRINT_SQL).fetchone())
    cached = _everyone[0]
    if cached is None or cached[0] != key:
        cached = (key, [*legacy_earned(conn), *new_rows(conn, today)])
        _everyone[0] = cached
    return list(cached[1])


def this_month(today: date) -> str:
    return today.strftime("%Y-%m")


def total(items: list[Earned], month: str | None = None) -> int:
    return sum(e.points for e in items if e.counted and (month is None or e.month == month))


def score(conn, account: str, today: date | None = None) -> int:
    """Legacy points and counted new points: what the tier reads."""
    return total(earned(conn, today or date.today(), account))


# --- where a camera stands -------------------------------------------------------------------


def departement(code: str) -> str:
    return code[:3] if code.startswith("97") else code[:2]


def in_area(tabs, code: str | None, area: str | None) -> bool:
    """A unit in an area: a département's code (2 or 3 signs) or a commune's (its own, or its
    arrondissements' when it is Paris, Lyon or Marseille)."""
    if area is None:
        return True
    if code is None:
        return False
    if len(area) <= 3:
        return departement(code) == area
    return code == area or (tabs is not None and tabs.town(code) == area)


# --- the leaderboard -------------------------------------------------------------------------

# Who may be shown (auth.PUBLIC) and, keeping `leaderboard` on, ranked.
PUBLIC = auth.PUBLIC


def ranked_accounts(conn) -> dict[str, str]:
    return dict(conn.execute(
        f"SELECT a.id::text, a.pseudonym FROM accounts a WHERE a.leaderboard AND {PUBLIC}"
    ).fetchall())  # fmt: skip


@dataclass
class Line:
    account: str
    points: int = 0
    cameras: set = None
    towns: Counter = None

    def __post_init__(self):
        self.cameras, self.towns = set(), Counter()


def lines(items: list[Earned], tabs, where: dict, month: str | None,
          area: str | None) -> dict[str, Line]:  # fmt: skip
    """Per account: its counted points in the period (and the area), the cameras and the
    towns they were earned on."""
    out: dict[str, Line] = {}
    for e in items:
        if not e.counted or (month is not None and e.month != month):
            continue
        code = where.get(e.camera)
        if not in_area(tabs, code, area):
            continue
        ln = out.setdefault(e.account, Line(e.account))
        ln.points += e.points
        if e.kind != "bonus":
            ln.cameras.add(e.camera)
            town = tabs.town(code) if tabs else None
            if town:
                ln.towns[town] += 1
    return out


def ranking(points: dict[str, int], names: dict[str, str]) -> list[tuple[int, str, int]]:
    """(rank, account, points) of the ranked accounts with points, best first then by
    pseudonym; equal points share a rank (1, 1, 3)."""
    rows = sorted(((p, names[a], a) for a, p in points.items() if a in names and p > 0),
                  key=lambda t: (-t[0], t[1].lower(), t[1]))  # fmt: skip
    out, rank = [], 0
    for i, (p, _, a) in enumerate(rows):
        if i == 0 or p != rows[i - 1][0]:
            rank = i + 1
        out.append((rank, a, p))
    return out


def rank_of(account: str, points: dict[str, int], names: dict[str, str]) -> int | None:
    """The account's rank among the ranked ones, as if it were one of them (its own row,
    shown to itself only); None without points."""
    mine = points.get(account, 0)
    if mine <= 0:
        return None
    return 1 + sum(1 for a, p in points.items() if a in names and a != account and p > mine)


# --- badges ----------------------------------------------------------------------------------


def counters(conn, tabs, account: str, items: list[Earned], where: dict,
             states: dict) -> tuple[dict[str, int], list[str]]:  # fmt: skip
    """rules/game.yaml `badges`' seven counters for the account, from its counted rows
    (legacy accepted ones too), and the shapes it met. `states`: the effective state of
    every camera of `items` (removed, kind, owner now)."""
    mine = [e for e in items if e.account == account and e.counted and e.kind != "bonus"]

    def standing(cam):
        st = states.get(cam)
        return st is not None and not st["removed"]

    hers = {e.camera for e in mine if e.kind == "add"}
    added = {c for c in hers if standing(c)}
    updated = {e.camera for e in mine if e.kind in LINE_KINDS and e.answer not in NO_ANSWER
               and e.camera not in hers}  # fmt: skip
    public = {c for c in added if states[c]["lines"]["owner"]["value"] == "public"}
    towns = {tabs.town(where.get(e.camera)) for e in mine} - {None} if tabs else set()
    confirmed = {e.camera for e in mine if e.kind == "verify" and e.answer == "present"}
    shapes = next(b for b in rules.game()["badges"] if b["family"] == "cameraphile")["shapes"]
    met = {
        states[e.camera]["kind"]
        for e in mine
        if standing(e.camera) and (e.kind in ("add", "verify") or e.kind in LINE_KINDS)
    }
    met &= set(shapes)
    return {
        "cameras_added": len(added),
        "cameras_updated": len(updated),
        "public_cameras_added": len(public),
        "towns_discovered": len(towns),
        "cameras_confirmed": len(confirmed),
        "communes_pioneered": pioneered(conn, tabs, account, mine, where, states),
        "shapes_met": len(met),
    }, [s for s in shapes if s in met]


def pioneered(conn, tabs, account: str, mine: list[Earned], where: dict, states: dict) -> int:
    """The communes the account opened: its counted adds placed in a unit where the served
    build has no camera and no standing add came before (a legacy add first, then by
    publication)."""
    if tabs is None:
        return 0
    candidates = {where.get(e.camera) for e in mine if e.kind == "add"}
    candidates = {c for c in candidates if c is not None and not tabs.mapped(c)}
    if not candidates:
        return 0
    adds = conn.execute(
        "SELECT camera_id, author_id::text FROM contributions WHERE kind = 'add'"
        " AND (status = 'published' OR (points IS NULL AND status IN ('validated', 'applied',"
        " 'superseded'))) ORDER BY published_seq NULLS FIRST, day, uuid"
    ).fetchall()
    placed = communes(conn, tabs, [c for c, _ in adds])
    alive = state.effective_many(conn, [c for c, _ in adds if placed.get(c) in candidates])
    first: dict[str, str] = {}
    for cam, author in adds:
        code = placed.get(cam)
        if code in candidates and cam in alive and not alive[cam]["removed"]:
            first.setdefault(code, author)
    return sum(1 for code, author in first.items() if author == account)


def badge_board(counts: dict[str, int], shapes: list[str]) -> dict:
    out = badges.badges(counts)
    return {"earned": badges.earned(counts), "of": len(out), "families": out, "shapes": shapes}
