"""The « suivi », Surveillance Go's team page (migration 030): what the team needs to watch a
site where nothing is reviewed before it shows. Four tabs under one header, at /revue's
address and behind its protection (every route under /api/review/suivi/, a privileged
session: lacarte.api.app.staff).

Who sees what (roles, migration 020): a reviewer the header, « à trancher » and the
journal, with every gesture they offer (undo, restore, remove a camera or keep it, settle,
merge, a name, a day's sweep, a daily limit, « c'est normal »); an
administrator besides « comptes » and « réglages » (accounts, roles, blocking, an account's
whole sweep, deleting, the switches and thresholds), the wholesale and destructive ones
after the password again (lacarte.api.app.reauthed), as in /revue.

Definitions (days only, never a time of day; a test account's rows out of the figures):
- a change: a contribution that is no opinion (agree, disagree), no « je ne sais pas »
  (unknown, not_visible, unsure), neither withdrawn nor refused; its day the server's
  (received_on), the phone's for the rows before 028 (CHANGE, SEEN);
- the header: to look at = the items of « à trancher » (requests: deletions, held names,
  alerts: bursts, disagreements, duplicates, published names); changes since
  yesterday (yesterday and today) and the share undone; the share made on site over the
  last WINDOW_DAYS days (today included); the active accounts (a change in those days, not
  disabled, not a test account) and those of them created today;
- the alerts, computed on read from the thresholds (site_thresholds, migration 028):
  « rafale », an account younger than YOUNG_DAYS days on the day it made more than
  burst_per_day changes still published or pending (the latest such day of the last
  YOUNG_DAYS days); « désaccord », one line of a camera published at least
  disagreement_changes times with at least two values in the last DISAGREEMENT_DAYS days;
  « doublon », a published add closer than duplicate_m metres (where it was placed) to
  another camera of the tiles or another published add, neither removed nor hidden;
  « nom retenu », a camera's current name, published or held, that the names' rule flags
  as maybe a person's (lacarte_jeu.names.maybe_person). « C'est normal » dismisses one
  (suivi_dismissals): keyed by its type, its subject and its own day, it comes back only
  with a newer day (a new burst, a new change, a newer add).
- the requests: a camera's pending deletion signals, together; a held name; and what a
  decision undone put back to decide (lifecycle.wait).

Each gesture is one transaction and one line of the journal (admin_log), and the journal
reverses it where the board offers « défaire » (reverse()), to who may make it (whole_sweep).
What it does and what the page says it will do are one computation (lacarte.api.moves). The
gestures on several changes (a journal group, a sweep, a disagreement) touch only those the
page showed (`seen`, as_seen()) and answer how many came since (`arrived`).
A written name the team refused is refused on that camera whatever row bears it
(lacarte.api.written): it waits in « à trancher », where « laisser » alone publishes it.
"""

import base64
import hashlib
import json
from collections import Counter, defaultdict
from datetime import date, timedelta
from types import ModuleType
from typing import Annotated, Literal, NamedTuple

from fastapi import Depends, Query, Request
from pydantic import BaseModel, Field

from lacarte import participation
from lacarte.api import (
    exports,
    game,
    lifecycle,
    live,
    merging,
    moves,
    places,
    state,
    views,
    written,
)
from lacarte.api import hidden as offlist
from lacarte.api import score as scoring
from lacarte.api.moves import REMOVAL, WHAT
from lacarte.regions import CAMERA_ID
from lacarte_jeu import names as jeu_names
from lacarte_jeu import rules as jeu_rules

YOUNG_DAYS = lifecycle.YOUNG_DAYS  # « un compte de moins de 7 jours »
DISAGREEMENT_DAYS = 7  # « la même information changée N fois en 7 jours »
WINDOW_DAYS = 30  # the on-site share and the active accounts; the journal's longest view
JOURNAL_DAYS = (7, 30)
JOURNAL_PAGE = 60  # entries a page holds at least, whole days
GROUP_MIN = 3  # one account's changes of one kind in one commune on one day: grouped from 3
MAP_MAX = 2000  # cameras « voir » draws at most
ACCOUNTS_PAGE = 50
GROUP_MAX = 5000  # a journal group undone or restored at once
# The thresholds (migration 028's and 030's) and what a key without its row counts as.
THRESHOLDS = {**lifecycle.THRESHOLDS, "names_hold": 1}
# What « réglages » accepts (inclusive): a threshold out of them is 422 bounds.
BOUNDS = {"brake_per_day": (1, 1000), "burst_per_day": (1, 1000),
          "disagreement_changes": (2, 50), "duplicate_m": (1, 100),
          "names_hold": (0, 1)}  # fmt: skip
SWITCHES = ("contributions_open", "signups_open", "morning_mail")
SWITCH_DEFAULTS = {"contributions_open": True, "signups_open": True, "morning_mail": False}
ALERTS = ("burst", "disagreement", "duplicate", "name")
TYPES = ("burst", "removal", "disagreement", "duplicate", "name")  # the list's order
WHATS = ("add", "change", "seen", "removal")
FILTERS = {"all": WHATS, "adds": ("add",), "changes": ("change",), "removals": ("removal",),
           "team": ()}  # fmt: skip
# The lines a disagreement is about: the six of the effective state, and the name.
LINE_KINDS = {**{v: k for k, v in state.LINE_OF.items()}, "name": "name"}
# The team's lines made one per contribution (lacarte.api.app.journal_decisions): the
# journal shows them by day, actor, action and account.
PER_CONTRIBUTION = ("decide", "undo", "on_site", "publish", "refuse", "revert", "restore")
PROVED_OVER = 10  # changes undone in one gesture without the password (DECISIONS 2026-12-27)
PARTS_MAX = 60  # the gestures of one journal line listed one by one, the latest
REVERSIBLE = ("publish", "refuse", "revert", "restore", "sweep", "settle", "merge", "name",
              "limit", "dismiss", "removal", "hide")  # fmt: skip

CHANGE = (
    "c.kind NOT IN ('agree', 'disagree')"
    " AND coalesce(c.answer, '') NOT IN ('unknown', 'not_visible', 'unsure')"
    " AND c.status NOT IN ('withdrawn', 'rejected')"
)
# Counted: once each, whatever camera a merge took it to (lacarte.api.merging); undone, but by
# a merge, which blames nobody.
COUNTED = f"{CHANGE} AND c.merged_from IS NULL"
UNDONE = "c.status = 'undone' AND c.undone_why <> 'merge'"
SEEN = "coalesce(c.received_on, c.day)"
# What a change says of its line, comparable: a move to the metre, a direction to the degree.
VALUE = (
    "CASE c.kind WHEN 'move' THEN ST_AsText(ST_SnapToGrid(c.geom, 1))"
    " WHEN 'direction' THEN coalesce(round(c.direction_deg)::text, c.answer)"
    " ELSE c.answer END"
)
AUTHOR_KEY = "coalesce(c.author_id::text, 'gone:' || c.uuid::text)"
REMOVED = (
    "EXISTS (SELECT FROM contributions r WHERE r.camera_id = {cam} AND r.status = 'published'"
    " AND r.kind = 'verify' AND r.answer = 'not_found')"
)


def pct(part: int, whole: int) -> int:
    """A share in whole percents, half up; 0 of nothing."""
    return (200 * part + whole) // (2 * whole) if whole else 0


def thresholds(conn) -> dict[str, int]:
    read = dict(conn.execute("SELECT key, value FROM site_thresholds").fetchall())
    return {k: read.get(k, d) for k, d in THRESHOLDS.items()}


def dismissed(conn) -> dict[tuple[str, str], date]:
    """(alert, subject) -> the latest day dismissed."""
    return {(a, s): d for a, s, d in conn.execute(
        "SELECT alert, subject, max(day) FROM suivi_dismissals GROUP BY 1, 2")}  # fmt: skip


def hidden(gone: dict, alert: str, subject: str, day: date) -> bool:
    d = gone.get((alert, subject))
    return d is not None and d >= day


def label(names: dict, cam: str | None) -> dict | None:
    """How the suivi names a camera: its street, its commune, its kind, whether it is an
    add (lacarte.api.app.labels)."""
    if cam is None or cam not in names:
        return None
    n = names[cam]
    return {"street": n["street"], "commune": n["commune"], "kind": n["kind"], "added": n["add"]}


def account_of(row) -> dict | None:
    """(id, pseudonym, created_on, created_month, test) -> the item's account; None for a
    deleted one (« anonyme »)."""
    aid, pseudonym, created_on, month, test = row
    if aid is None:
        return None
    return {"id": aid, "pseudonym": pseudonym,
            "created_on": created_on.isoformat() if created_on else None,
            "since": month.strftime("%Y-%m") if month else None, "test": bool(test)}  # fmt: skip


ACCOUNT_COLS = "a.id::text, a.pseudonym, a.created_on, a.created_month, a.test"


# --- the header ------------------------------------------------------------------------------


def figures(conn, today: date) -> dict:
    """The header's figures but « à trancher » (watch() counts it)."""
    since, month = today - timedelta(days=1), today - timedelta(days=WINDOW_DAYS - 1)
    n_day, undone, n_month, on_site = conn.execute(
        f"SELECT count(*) FILTER (WHERE {SEEN} >= %(since)s),"
        f" count(*) FILTER (WHERE {SEEN} >= %(since)s AND {UNDONE}),"
        f" count(*), count(*) FILTER (WHERE c.on_site IS TRUE)"
        " FROM contributions c LEFT JOIN accounts a ON a.id = c.author_id"
        f" WHERE {SEEN} >= %(month)s AND {COUNTED} AND NOT coalesce(a.test, false)",
        {"since": since, "month": month}).fetchone()  # fmt: skip
    active, arrived = conn.execute(
        "SELECT count(*), count(*) FILTER (WHERE a.created_on = %s) FROM accounts a"
        " WHERE NOT a.test AND NOT a.disabled AND a.id IN (SELECT c.author_id"
        f" FROM contributions c WHERE {SEEN} >= %s AND {CHANGE})",
        (today, month)).fetchone()  # fmt: skip
    return {
        "changes": {"since": since.isoformat(), "n": n_day, "undone": undone,
                    "undone_pct": pct(undone, n_day)},
        "on_site": {"days": WINDOW_DAYS, "n": n_month, "on_site": on_site,
                    "pct": pct(on_site, n_month)},
        "accounts": {"days": WINDOW_DAYS, "active": active, "arrived_today": arrived,
                     "total": conn.execute("SELECT count(*) FROM accounts").fetchone()[0]},
    }  # fmt: skip


# --- « à trancher » ---------------------------------------------------------------------------


def item(kind: str, day: date, *, camera=None, account=None, facts=None, detail=None,
         dismiss=None, key=None, **extra) -> dict:  # fmt: skip
    return {"type": kind, "group": "alert" if dismiss else "request",
            "key": key or f"{kind}:{camera or (account or {}).get('id')}", "day": day.isoformat(),
            "camera": camera, "label": None, "account": account, "facts": facts or {},
            "detail": detail, "dismiss": dismiss, **extra}  # fmt: skip


def dismiss_key(alert: str, subject: str, day: date) -> dict:
    return {"alert": alert, "subject": subject, "day": day.isoformat()}


def confirmed(conn, uuids: list[str]) -> set[str]:
    """Those of these published changes another account confirmed on or after their day: a
    published « toujours là ? oui », or the same answer on the same line (a move within
    confirm.move_within_m, a direction within confirm.direction_within_deg; as spec section
    4 says « confirmée »)."""
    if not uuids:
        return set()
    rules = participation.rules()["confirm"]
    return {r[0] for r in conn.execute(
        "SELECT c.uuid::text FROM contributions c WHERE c.uuid = ANY(%s::uuid[])"
        " AND c.published_on IS NOT NULL AND EXISTS (SELECT FROM contributions o"
        "  WHERE o.camera_id = c.camera_id AND o.status = 'published' AND o.uuid <> c.uuid"
        "  AND o.author_id IS DISTINCT FROM c.author_id AND o.published_on >= c.published_on"
        "  AND ((o.kind = 'verify' AND o.answer = 'present')"
        "   OR (o.kind = c.kind AND o.kind = 'move' AND ST_DWithin(o.geom, c.geom, %s))"
        "   OR (o.kind = c.kind AND o.kind = 'direction' AND o.direction_deg IS NOT NULL"
        "       AND c.direction_deg IS NOT NULL AND abs(mod((o.direction_deg - c.direction_deg"
        "       + 540)::numeric, 360) - 180) <= %s)"
        "   OR (o.kind = c.kind AND o.kind NOT IN ('add', 'move', 'direction', 'verify')"
        "       AND o.answer = c.answer)))",
        (sorted(uuids), rules["move_within_m"], rules["direction_within_deg"]))}  # fmt: skip


def asks_over() -> int:
    return jeu_rules.game()["removal_requests"]["alert_over"]


# Deletion requests an account's « tout annuler » sets aside: those still to decide on.
ASKS = f"({lifecycle.OPEN} AND {REMOVAL})"


def bursts(conn, th: dict, gone: dict, today: date, api: ModuleType) -> list[dict]:
    """« Rafale »: per account, its latest day of the last YOUNG_DAYS, not dismissed, with more
    than burst_per_day changes still published or pending when the account is young (`only`
    None); else, whatever its age, more than rules/game.yaml `removal_requests.alert_over`
    deletion requests waiting, whichever days they were asked (`only` removal: those requests
    alone, on the latest one's day; its other changes are none of this)."""
    rows = conn.execute(
        f"SELECT {ACCOUNT_COLS}, {SEEN} AS d, count(*), count(*) FILTER (WHERE c.kind = 'add'),"
        " count(*) FILTER (WHERE c.on_site IS TRUE), NULL"
        " FROM contributions c JOIN accounts a ON a.id = c.author_id"
        f" WHERE {SEEN} >= %(start)s AND {CHANGE} AND (c.status IN ('published', 'pending')"
        f" OR {ASKS})"
        f" AND a.created_on > %(oldest)s AND {SEEN} < a.created_on + {YOUNG_DAYS}"
        " GROUP BY a.id, d HAVING count(*) > %(n)s ORDER BY d DESC",
        {"oldest": today - timedelta(days=2 * YOUNG_DAYS), "n": th["burst_per_day"],
         "start": today - timedelta(days=YOUNG_DAYS - 1)}).fetchall()  # fmt: skip
    rows += conn.execute(
        f"SELECT {ACCOUNT_COLS}, max({SEEN}) AS d, count(*), 0,"
        " count(*) FILTER (WHERE c.on_site IS TRUE), 'removal'"
        " FROM contributions c JOIN accounts a ON a.id = c.author_id"
        f" WHERE {ASKS} GROUP BY a.id HAVING count(*) > %s ORDER BY d DESC",
        (asks_over(),)).fetchall()  # fmt: skip
    out, met, at = [], set(), mark(conn)
    for *acc, day, n, adds, on_site, only in rows:
        if acc[0] in met or hidden(gone, "burst", acc[0], day):
            continue
        met.add(acc[0])
        detail = burst_detail(conn, acc[0], day, api, only=bool(only))
        facts = {"changes": n, "adds": adds, "on_site": on_site}
        out.append(item("burst", day, account=account_of(acc), key=f"burst:{acc[0]}",
                        facts=facts, only=only,
                        detail=detail, seen=seen(at, detail["published"], detail["asked"]),
                        dismiss=dismiss_key("burst", acc[0], day)))  # fmt: skip
    return out


def burst_detail(conn, account_id: str, day: date, api: ModuleType, only: bool = False) -> dict:
    """The burst's detail: its changes by kind, the share on site, its communes and streets
    (counts, most first), how many another account already confirmed; `asked`, the deletion
    requests waiting among them (`only` those, whichever day)."""
    rows = conn.execute(
        f"SELECT c.uuid::text, c.camera_id, {WHAT}, c.on_site IS TRUE, c.status, {ASKS}"
        " FROM contributions c WHERE c.author_id = %(who)s"
        + (f" AND {ASKS}" if only else f" AND {SEEN} = %(day)s AND {CHANGE}"
           f" AND (c.status IN ('published', 'pending') OR {ASKS})"),
        {"who": account_id, "day": day}).fetchall()  # fmt: skip
    names = api.labels(conn, sorted({r[1] for r in rows}))
    streets = Counter(names[r[1]]["street"] for r in rows)
    communes = Counter(names[r[1]]["commune"] for r in rows)
    published = [r[0] for r in rows if r[4] == "published"]
    return {
        "changes": len(rows),
        "by_what": dict(Counter(r[2] for r in rows)),
        "on_site": sum(r[3] for r in rows), "on_site_pct": pct(sum(r[3] for r in rows), len(rows)),
        "communes": [{"commune": c, "n": n} for c, n in communes.most_common()],
        "streets": [{"street": s, "n": n} for s, n in streets.most_common()],
        "confirmed": len(confirmed(conn, published)),
        "published": len(published), "asked": sum(r[5] for r in rows),
    }  # fmt: skip


def removals(conn) -> list[dict]:
    """« Suppression »: per camera, its deletion signals to decide on (« toujours là ? non »
    and the explicit requests), how many people asked; on site or from afar, those who no longer
    saw it: where one stands is not asked of who says it wrong. Not of one the team deleted: they
    wait for it to be put back."""
    out, wrong = [], "coalesce(c.payload->>'request' = 'remove', false)"
    for cam, people, on_site, remote, explicit, n, first, last in conn.execute(
        f"SELECT c.camera_id, count(DISTINCT {AUTHOR_KEY}),"
        f" count(DISTINCT {AUTHOR_KEY}) FILTER (WHERE c.on_site IS TRUE AND NOT {wrong}),"
        f" count(DISTINCT {AUTHOR_KEY}) FILTER (WHERE c.on_site IS NOT TRUE AND NOT {wrong}),"
        f" count(*) FILTER (WHERE {wrong}), count(*),"
        f" min({SEEN}), max({SEEN})"
        f" FROM contributions c WHERE {lifecycle.OPEN} AND {REMOVAL}"
        " AND c.camera_id NOT IN (SELECT camera_id FROM hidden_cameras) GROUP BY 1"
    ).fetchall():  # fmt: skip
        out.append(item("removal", last, camera=cam, facts={
            "people": people, "on_site": on_site, "remote": remote, "requests": explicit,
            "signals": n, "first_day": first.isoformat()}))  # fmt: skip
    return out


def disagreements(conn, th: dict, gone: dict, today: date) -> list[dict]:
    """« Désaccord »: a camera's line published disagreement_changes times or more in the
    last DISAGREEMENT_DAYS days, with two values at least; its changes in order."""
    start = today - timedelta(days=DISAGREEMENT_DAYS - 1)
    groups = conn.execute(
        "SELECT c.camera_id, c.kind, max(c.published_on) FROM contributions c"
        " WHERE c.status = 'published' AND c.published_on >= %s"
        f" AND c.kind = ANY(%s) AND coalesce(c.answer, '') NOT IN ('unknown', 'not_visible')"
        " AND c.camera_id NOT IN (SELECT camera_id FROM hidden_cameras)"
        f" GROUP BY 1, 2 HAVING count(*) >= %s AND count(DISTINCT {VALUE}) >= 2",
        (start, sorted(LINE_KINDS.values()), th["disagreement_changes"])).fetchall()  # fmt: skip
    # A name the team refused on the camera is no side of a disagreement, nor is one text
    # written two ways (lacarte.api.written).
    texts = written.of_many(conn, [cam for cam, kind, _ in groups if kind == "name"])
    groups = [(cam, kind, last) for cam, kind, last in groups
              if not hidden(gone, "disagreement", f"{cam}:{line_of(kind)}", last)]  # fmt: skip
    if not groups:
        return []
    rows = conn.execute(
        f"SELECT c.camera_id, c.kind, c.uuid::text, {VALUE}, c.answer, c.direction_deg,"
        " c.operator_name, ST_X(c.geom), ST_Y(c.geom), c.published_on, a.pseudonym,"
        f" {AUTHOR_KEY}, c.on_site IS TRUE FROM contributions c"
        " LEFT JOIN accounts a ON a.id = c.author_id"
        " WHERE c.status = 'published' AND c.published_on >= %s AND c.camera_id = ANY(%s)"
        " AND coalesce(c.answer, '') NOT IN ('unknown', 'not_visible')"
        " ORDER BY c.published_seq",
        (start, sorted({g[0] for g in groups}))).fetchall()  # fmt: skip
    by = defaultdict(list)
    for r in rows:
        if r[1] != "name":
            by[(r[0], r[1])].append(r)
        elif not texts[r[0]].refused(r[4]):
            by[(r[0], r[1])].append((*r[:3], written.key(r[4]), *r[4:]))
    out, at = [], mark(conn)
    for cam, kind, _ in groups:
        changes = by[(cam, kind)]
        if kind == "name" and (len(changes) < th["disagreement_changes"]
                               or len({r[3] for r in changes}) < 2):  # fmt: skip
            continue
        last = max(r[9] for r in changes)
        values, order = {}, []
        for _, _, _, key, answer, deg, op, x, y, *_ in changes:
            if key not in values:
                values[key] = state.change_value(kind, answer, deg, op, x, y)[1]
                order.append(key)
        ln = line_of(kind)
        out.append(item("disagreement", last, camera=cam, key=f"disagreement:{cam}:{ln}", facts={
            "line": ln, "changes": len(changes), "first_day": changes[0][9].isoformat(),
            "values": [values[k] for k in order], "accounts": len({r[11] for r in changes}),
        }, detail={"rows": [{
            "uuid": u, "value": values[key], "day": d.isoformat(), "by": who, "on_site": site,
        } for _, _, u, key, _, _, _, _, _, d, who, _, site in changes]},
            seen=seen(at, len(changes)),
            dismiss=dismiss_key("disagreement", f"{cam}:{ln}", last)))  # fmt: skip
    return out


def line_of(kind: str) -> str:
    return state.LINE_OF.get(kind, kind)


DUPLICATES_SQL = f"""
SELECT a.camera_id, k.camera_id, ST_Distance(a.geom, k.geom), a.author_id::text, NULL,
       a.published_on, NULL::date, a.payload->'near', '[]'::jsonb
FROM contributions a JOIN cameras k ON ST_DWithin(k.geom, a.geom, %(m)s)
WHERE a.kind = 'add' AND a.status = 'published' AND ST_Distance(a.geom, k.geom) < %(m)s
  AND k.camera_id <> a.camera_id AND NOT {REMOVED.format(cam="a.camera_id")}
  AND NOT {REMOVED.format(cam="k.camera_id")}
UNION ALL
SELECT * FROM (
  SELECT a.camera_id AS one, b.camera_id AS other, ST_Distance(a.geom, b.geom),
         a.author_id::text, b.author_id::text, a.published_on, b.published_on,
         a.payload->'near', b.payload->'near'
  FROM contributions a JOIN contributions b
    ON b.kind = 'add' AND b.status = 'published' AND ST_DWithin(a.geom, b.geom, %(m)s)
       AND b.uuid <> a.uuid
  WHERE a.kind = 'add' AND a.status = 'published' AND ST_Distance(a.geom, b.geom) < %(m)s
  OFFSET 0) p  -- the pairs by the spatial index, each once after
WHERE p.one < p.other
  AND NOT {REMOVED.format(cam="p.one")} AND NOT {REMOVED.format(cam="p.other")}
"""


def duplicates(conn, th: dict, gone: dict, key: str | None = None) -> list[dict]:
    """« Doublon »: a published add closer than duplicate_m metres to a tiles' camera or
    another published add (where each was placed), neither removed nor hidden. Its
    accounts (the adds' authors), and whether an add's author said it was another camera
    (« Non, c'en est une autre »: the add's `near`). `key`: that pair only."""
    out = []
    off = {r[0] for r in conn.execute("SELECT camera_id FROM hidden_cameras")}
    for a, b, m, author_a, author_b, day_a, day_b, near_a, near_b in conn.execute(
        DUPLICATES_SQL, {"m": th["duplicate_m"]}
    ).fetchall():
        if a in off or b in off:
            continue
        pair = sorted((a, b))
        day = max(d for d in (day_a, day_b) if d is not None)
        subject = "|".join(pair)
        if key not in (None, f"duplicate:{subject}") or hidden(gone, "duplicate", subject, day):
            continue
        accounts = {x for x in (author_a, author_b) if x is not None}
        added_on = {a: day_a, b: day_b}
        sides = [{"camera": c, "added": participation.is_added(c),
                  "day": added_on[c] and added_on[c].isoformat()} for c in pair]  # fmt: skip
        out.append(item("duplicate", day, camera=pair[0], key=f"duplicate:{subject}",
                        cameras=pair, facts={
                            "m": round(m, 1), "accounts": len(accounts), "sides": sides,
                            "added": [participation.is_added(c) for c in pair],
                            "said_distinct": b in (near_a or []) or a in (near_b or [])},
                        dismiss=dismiss_key("duplicate", subject, day)))  # fmt: skip
    # Which one stays is chosen by name: each side's, as the map says it.
    states = state.effective_many(conn, [c for i in out for c in i["cameras"]])
    for i in out:
        for side in i["facts"]["sides"]:
            st = states.get(side["camera"])
            side["name"] = st["name"]["value"] if st else ""
    return out


def flagged_names(conn, gone: dict) -> list[dict]:
    """« Nom retenu », one item per text on a camera: every name that waits for the team
    (written.WAITING), flagged or not: received held while the « noms » switch is on, a
    rename's or an add's, or put back to decide (`again`); and a camera's current name when it
    is flagged as maybe a person's. `times`: how many lines say it; `shown`: where it reads
    now, waiting or not (`name`, the camera bears it; `history`; None, nowhere). Not those of
    an undone add: they wait with it."""
    named = [c for (c,) in conn.execute(
        f"SELECT DISTINCT c.camera_id FROM contributions c WHERE {written.BEARS}"
        " AND c.camera_id NOT IN (SELECT camera_id FROM hidden_cameras)"
        " AND NOT EXISTS (SELECT FROM contributions d WHERE d.camera_id = c.camera_id"
        " AND d.kind = 'add' AND d.status = 'undone')")]  # fmt: skip
    found = {}  # the row to decide on -> (camera, its line, its texts, whether it bears it)
    for cam, texts in written.of_many(conn, named).items():
        waiting = {written.key(ln.text): ln for ln in texts.lines if ln.waits}
        current = next((ln for ln in reversed(texts.lines)
                        if ln.stands and not texts.refused(ln.text)), None)  # fmt: skip
        if (current and jeu_names.maybe_person(current.text)
                and written.key(current.text) not in waiting):  # fmt: skip
            waiting[written.key(current.text)] = current
        found |= {ln.uuid: (cam, ln, texts, bool(current) and written.key(current.text) == k)
                  for k, ln in waiting.items()}  # fmt: skip
    out = []
    for uid, day, origin, again, *acc in conn.execute(
        f"SELECT c.uuid::text, coalesce(c.published_on, {SEEN}), c.payload->>'origin',"
        " EXISTS (SELECT FROM contribution_events e WHERE e.uuid = c.uuid)"
        "  OR EXISTS (SELECT FROM contributions t WHERE t.uuid = c.target AND t.kind = 'add'"
        f"             AND t.payload ? 'name'), {ACCOUNT_COLS}"
        " FROM contributions c LEFT JOIN accounts a ON a.id = c.author_id"
        " WHERE c.uuid = ANY(%s::uuid[])", (sorted(found),)).fetchall():  # fmt: skip
        cam, ln, texts, bears = found[uid]
        if not ln.waits and hidden(gone, "name", uid, day):
            continue
        out.append(item("name", day, camera=cam, account=account_of(acc), key=f"name:{uid}",
                        uuid=uid, facts={
                            "name": ln.text, "held": ln.waits,
                            "source": "add" if ln.kind == "add" or origin == "add" else "rename",
                            "times": len(texts.of(ln.text)),
                            "shown": "name" if bears else "history" if texts.public(ln.text)
                            else None,
                            **({"again": True} if ln.waits and again else {})},
                        dismiss=None if ln.waits else dismiss_key("name", uid, day)))  # fmt: skip
    return out


def watch(conn, api: ModuleType, today: date | None = None, only: str | None = None,
          key: str | None = None) -> dict:  # fmt: skip
    """« À regarder »: every item, typed, in the board's order (bursts, deletions,
    disagreements, duplicates, names; each the latest first), and its counts: requests
    (deletions, held names) and alerts. `only`: the items of one type; `key`: that one,
    the others' cameras not read."""
    today = today or date.today()
    th, gone = thresholds(conn), dismissed(conn)
    lists = {"burst": lambda: bursts(conn, th, gone, today, api), "removal": lambda: removals(conn),
             "disagreement": lambda: disagreements(conn, th, gone, today),
             "duplicate": lambda: duplicates(conn, th, gone, key),
             "name": lambda: flagged_names(conn, gone)}  # fmt: skip
    items = [i for kind, of in lists.items() if only in (None, kind) for i in of()
             if key in (None, i["key"])]  # fmt: skip
    names = api.labels(conn, sorted({c for i in items for c in i.get("cameras") or [i["camera"]]
                                     if c}))  # fmt: skip
    for i in items:
        i["label"] = label(names, i["camera"])
        if i.get("cameras"):
            i["labels"] = [label(names, c) for c in i["cameras"]]
    items.sort(key=lambda i: i["key"])
    items.sort(key=lambda i: i["day"], reverse=True)
    items.sort(key=lambda i: TYPES.index(i["type"]))
    by_type = Counter(i["type"] for i in items)
    requests = sum(1 for i in items if i["group"] == "request")
    return {"n": len(items), "requests": requests, "alerts": len(items) - requests,
            "by_type": {t: by_type.get(t, 0) for t in TYPES}, "thresholds": th,
            "items": items}  # fmt: skip


# --- « voir » --------------------------------------------------------------------------------


def map_features(conn, camera_ids: list[str], changes: dict[str, list] | None = None) -> dict:
    """What « voir » draws: each camera at its effective position (an undone add where it
    was placed), its kind, name, whether it is added, moved or removed, and the changes
    asked about (uuid, kind, status, day)."""
    ids = sorted(set(camera_ids))[:MAP_MAX]
    states = state.effective_many(conn, ids)
    placed = {c: (x, y) for c, x, y in conn.execute(
        "SELECT DISTINCT ON (camera_id) camera_id, ST_X(geom), ST_Y(geom) FROM contributions"
        " WHERE camera_id = ANY(%s) ORDER BY camera_id, kind <> 'add', published_seq DESC"
        " NULLS LAST", (ids,))}  # fmt: skip
    features = []
    for cam in ids:
        st = states.get(cam)
        if st is not None:
            at = st["lines"]["position"]["value"]
        elif cam in placed:
            at = placed[cam]
        else:
            continue
        lon, lat = live.to_lonlat(*at)
        features.append({"type": "Feature", "geometry": {"type": "Point",
                                                         "coordinates": [lon, lat]},
                         "properties": {
                             "camera": cam, "exists": st is not None,
                             "kind": st["kind"] if st else None,
                             "name": st["name"]["value"] if st else None,
                             "added": st["added"] if st else participation.is_added(cam),
                             "moved": bool(st and st["moved"]),
                             "removed": bool(st and st["removed"]),
                             "changes": (changes or {}).get(cam, [])}})  # fmt: skip
    return {"type": "FeatureCollection", "features": features,
            "truncated": len(set(camera_ids)) > MAP_MAX}  # fmt: skip


# --- the journal -----------------------------------------------------------------------------

JOURNAL_SQL = f"""
SELECT c.uuid::text, c.author_id::text, a.pseudonym, {SEEN}, {WHAT},
       CASE WHEN {lifecycle.WAITS} THEN 'waiting' ELSE c.status END,
       c.on_site IS TRUE, c.camera_id, coalesce(c.published_seq, 0),
       CASE WHEN {lifecycle.WRITTEN} THEN c.answer END
FROM contributions c LEFT JOIN accounts a ON a.id = c.author_id
WHERE {SEEN} >= %(start)s AND {SEEN} <= %(end)s AND {CHANGE} AND {WHAT} = ANY(%(whats)s)
  AND {merging.SAID}
  AND NOT (c.kind = 'name' AND c.payload ? 'team')
"""


# --- what was shown ---------------------------------------------------------------------------


def snapshot(conn) -> None:
    """The whole answer read at one moment, its mark included (the transaction's first
    statement)."""
    conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")


def mark(conn) -> tuple[int, int]:
    """Where the changes and their undos are now: the last published number, the last event."""
    return conn.execute(
        "SELECT coalesce((SELECT max(published_seq) FROM contributions), 0),"
        " coalesce((SELECT max(seq) FROM contribution_events), 0)").fetchone()  # fmt: skip


def mark_of(conn, *cameras: str) -> str:
    """Where these cameras are now: any change sent, undone or put back on them since makes
    it another."""
    return ".".join(map(str, conn.execute(
        "SELECT coalesce(max(c.published_seq), 0), coalesce(max(e.seq), 0),"
        " count(DISTINCT c.uuid) FROM contributions c LEFT JOIN contribution_events e"
        " ON e.uuid = c.uuid WHERE c.camera_id = ANY(%s)", (list(cameras),)
    ).fetchone()))  # fmt: skip


def seen(at: tuple[int, int], *counts: int) -> str:
    """What a list shows of some changes, for the gesture on them to send back: the mark it
    was read at, and how many it counted."""
    return ".".join(map(str, (*at, *counts)))


def as_seen(conn, api: ModuleType, uuids: list[str], raw: str, which: int = 0) -> list[str]:
    """Those of these changes the page showed (`raw`: seen()): neither sent nor undone nor
    put back since. 422 seen; 409 changed when there are more of them than it counted (one
    was being written as the list was read)."""
    try:
        published, event, *counts = map(int, raw.split("."))
        counted = counts[which]
    except (ValueError, IndexError):
        api.fail(422, "seen")
    out = [u for (u,) in conn.execute(
        "SELECT c.uuid::text FROM contributions c WHERE c.uuid = ANY(%s::uuid[])"
        " AND coalesce(c.published_seq, 0) <= %s AND NOT EXISTS (SELECT FROM"
        " contribution_events e WHERE e.uuid = c.uuid AND e.seq > %s) ORDER BY 1",
        (uuids, published, event))]  # fmt: skip
    if len(out) > counted:
        api.fail(409, "changed")
    return out


def group_key(account: str | None, day: date, what: str, commune: str | None) -> str:
    raw = json.dumps([account, day.isoformat(), what, commune], separators=(",", ":"))
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def read_group(raw: str) -> tuple:
    try:
        account, day, what, commune = json.loads(
            base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4))
        )
        if what not in WHATS or not (account is None or isinstance(account, str)):
            raise ValueError
        if not (commune is None or isinstance(commune, str)):
            raise ValueError
        return account, date.fromisoformat(day), what, commune
    except (ValueError, TypeError, json.JSONDecodeError):
        return None


def change_rows(conn, start: date, end: date, whats) -> list[tuple]:
    """JOURNAL_SQL's rows, each camera's commune last (lacarte.api.places). A name published
    whose text the team refused on the camera is in force through nothing: `waiting` when that
    text is in « à trancher », else `undone`."""
    rows = conn.execute(
        JOURNAL_SQL, {"start": start, "end": end, "whats": list(whats)}).fetchall()  # fmt: skip
    texts = written.of_many(conn, [r[7] for r in rows if r[9] is not None])
    where = places.of(conn, {r[7] for r in rows})

    def status(r) -> str:
        if r[9] is None or r[5] != "published" or not texts[r[7]].refused(r[9]):
            return r[5]
        return "waiting" if texts[r[7]].waiting(r[9]) else "undone"

    def commune(r) -> str | None:
        return where[r[7]].commune if r[7] in where else None

    return [(*r[:5], status(r), *r[6:9], commune(r)) for r in rows]


def change_entries(rows: list[tuple], at: tuple[int, int]) -> list[dict]:
    """The changes as the board lists them: one line per account, day, kind of change and
    commune when GROUP_MIN or more (« a ajouté 41 caméras »), else one line each. The status:
    the contribution's, or `waiting` (undone, in « à trancher »). A group's `seen` (mark):
    what its gestures send back, so that they touch what was shown, no more."""
    groups: dict[tuple, list] = defaultdict(list)
    for r in rows:
        groups[(r[1], r[3], r[4], r[9])].append(r)
    out = []
    for (aid, day, what, commune), rs in groups.items():
        account = {"id": aid, "pseudonym": rs[0][2]} if aid else None
        if len(rs) >= GROUP_MIN:
            statuses = Counter(r[5] for r in rs)
            out.append({"type": "group", "key": group_key(aid, day, what, commune),
                        "day": day.isoformat(), "account": account, "what": what, "n": len(rs),
                        "on_site": sum(r[6] for r in rs), "commune": commune,
                        # cameras, not changes: what a row's words count
                        "cameras": len({r[7] for r in rs}),
                        "cameras_on_site": len({r[7] for r in rs if r[6]}),
                        "statuses": {s: statuses.get(s, 0) for s in sorted(statuses)},
                        "seen": seen(at, statuses["published"], statuses["undone"]),
                        "_uuids": [r[0] for r in rs], "_of": by_status(rs),
                        "_order": (0, -len(rs), max(r[8] for r in rs))})  # fmt: skip
            continue
        for r in rs:
            out.append({"type": "change", "key": f"c{r[0]}", "uuid": r[0], "day": day.isoformat(),
                        "account": account, "what": what, "n": 1, "on_site": r[6],
                        "commune": commune, "camera": r[7], "status": r[5],
                        "_uuids": [r[0]], "_of": by_status([r]),
                        "_order": (1, 0, -r[8])})  # fmt: skip
    return out


def by_status(rows: list[tuple]) -> dict[str, list[str]]:
    out = defaultdict(list)
    for r in rows:
        out[r[5]].append(r[0])
    return out


def describe_changes(conn, entries: list[dict], api: ModuleType) -> None:
    """A single change's line on the page: its kind, line, what it replaced and what it
    says, an add's name, its camera's street."""
    singles = [e for e in entries if e["type"] == "change"]
    if not singles:
        return
    rows = {r[0]: r for r in conn.execute(
        "SELECT c.uuid::text, c.kind, c.answer, c.direction_deg, c.operator_name,"
        " ST_X(c.geom), ST_Y(c.geom), c.prior, c.payload->>'name' FROM contributions c"
        " WHERE c.uuid = ANY(%s::uuid[])", ([e["uuid"] for e in singles],))}  # fmt: skip
    names = api.labels(conn, sorted({e["camera"] for e in singles}))
    for e in singles:
        _, kind, answer, deg, op, x, y, prior, given = rows[e["uuid"]]
        ln, value = state.change_value(kind, answer, deg, op, x, y)
        e.update(kind=kind, line=ln, prior=(prior or {}).get("value"),
                 prior_status=(prior or {}).get("status"),
                 value=None if kind in ("add", "verify") else value, name=given,
                 label=label(names, e["camera"]))  # fmt: skip


def would_do(conn, entries: list[dict], who) -> None:
    """What « annuler » and « rétablir » would do to these changes now (moves.effect), for the
    question the page asks first; `locked`: undone by an administrator's whole sweep, whose
    « rétablir » is hers too. « Tout rétablir » leaves what its author undid herself (`own`)."""
    changes = [e for e in entries if e["type"] in ("change", "group")]
    every = [u for e in changes for u in e["_uuids"]]
    facts, theirs = moves.Facts(conn, every), swept(conn, every)
    own = lifecycle.taken_back(conn, [u for e in changes if e["type"] == "group"
                                      for u in e["_of"].get("undone", [])])  # fmt: skip
    for e in changes:
        for action, status in (("undo", "published"), ("restore", "undone")):
            uuids = [u for u in e["_of"].get(status, []) if u not in own]
            e[action] = moves.effect([(action, uuids)], facts)
            if left := len(e["_of"].get(status, [])) - len(uuids):
                e[action]["own"] = left
        e["locked"] = not who.admin and any(u in theirs for u in e["_uuids"])


# Lines of the journal « changements » does not list: a refused sign-in, a member's own access
# keys (lacarte.api.team_keys: « réglages » shows her hers), and a deletion's reason changed,
# which the deletion's own line says.
NOT_GESTURES = "('signin_refused', 'key_add', 'key_remove', 'keys_forget', 'why')"
TEAM_SQL = f"""
SELECT l.seq, l.day, l.actor_id::text, l.actor, l.action, l.target_account::text,
       l.target_name, l.target, l.detail
FROM admin_log l
WHERE l.day >= %(start)s AND l.day <= %(end)s AND l.action NOT IN {NOT_GESTURES}
ORDER BY l.seq DESC
"""


def reversed_seqs(conn, start: date) -> set[int]:
    return {int(s) for (of,) in conn.execute(
        "SELECT detail->'of' FROM admin_log WHERE action = 'reverse' AND day >= %s",
        (start,)) for s in of or []}  # fmt: skip


def swept(conn, uuids) -> set[str]:
    """Those of these undone by « annuler tous ses changements », an administrator's gesture
    after the password again, that still stands: publishing them again asks the same."""
    return {u for (u,) in conn.execute(
        "SELECT u FROM admin_log l, jsonb_array_elements_text(l.detail->'undone') u"
        " WHERE l.action = 'sweep' AND l.detail->>'day' IS NULL AND u = ANY(%s)"
        " AND EXISTS (SELECT FROM contributions c WHERE c.uuid = u::uuid AND c.status = 'undone'"
        " AND (SELECT e.why FROM contribution_events e WHERE e.uuid = c.uuid"
        " ORDER BY e.seq DESC LIMIT 1) = 'account_sweep')", (sorted(set(uuids)),))}  # fmt: skip


def may_restore(conn, api: ModuleType, request: Request, who, uuids: list[str]) -> None:
    if swept(conn, uuids):
        api.reauthed(request, api.admin(who))


def many(api: ModuleType, request: Request, who, uuids) -> None:
    """« Tout annuler » over PROVED_OVER changes, by whatever route: the password for it, each
    time. The proof is of these changes, and no others."""
    if len(uuids) > PROVED_OVER:
        named = hashlib.sha256(" ".join(sorted(uuids)).encode()).hexdigest()[:32]
        api.proved(request, who, f"undo:{len(uuids)}:{named}")


def still_removed(conn, uuids: list[str]) -> dict:
    """Of the deletion requests just undone (or that would be), the cameras others still keep
    removed, and how many: {cameras, requests}."""
    rows = conn.execute(
        f"SELECT c.camera_id, count(*) FROM contributions c WHERE c.status = 'published' AND"
        f" {REMOVAL} AND c.uuid <> ALL(%s::uuid[]) AND c.camera_id IN (SELECT g.camera_id FROM"
        f" contributions g WHERE g.uuid = ANY(%s::uuid[]) AND {REMOVAL.replace('c.', 'g.')})"
        " GROUP BY 1", (list(uuids), list(uuids))).fetchall()  # fmt: skip
    return {"cameras": len(rows), "requests": sum(n for _, n in rows)}


def gestures(lines: list[tuple]) -> list[list[tuple]]:
    """A line's gestures: the contributions one tap changed (detail.gesture), or for the
    lines before 2026-12-23 those of one camera written in a row."""
    out: list[list[tuple]] = []
    last = None
    for ln in sorted(lines, key=lambda ln: ln[0]):
        d = ln[8] or {}
        key = d.get("gesture")
        same = last is not None and (
            key == last[1] if key or last[1]
            else ln[0] == last[0] + 1 and d.get("camera") == last[2])  # fmt: skip
        if same:
            out[-1].append(ln)
        else:
            out.append([ln])
        last = (ln[0], key, d.get("camera"))
    return out


def whole_sweep(action: str, detail: dict) -> bool:
    """« Annuler tous ses changements »: an administrator's, after the password again. The
    right a gesture asks is asked to reverse it; every other reversible one is the staff's."""
    return action == "sweep" and detail.get("day") is None


def blocks(action: str, detail: dict) -> bool:
    """A limit set to 0, or lifted from it: as blocking and unblocking, an administrator's."""
    return action == "limit" and 0 in (detail.get("from"), detail.get("to"))


def limiting(api: ModuleType, request: Request, who, account: str, was, to) -> None:
    """The proof an account's limit asks when it blocks it or unblocks it (blocks())."""
    if blocks("limit", {"from": was, "to": to}):
        api.proved(request, api.admin(who), f"limit:{account}:{'none' if to is None else to}")


def deletes(action: str, detail: dict) -> bool:
    """A gesture that takes its camera off the map: « supprimer », asked for by someone or not."""
    return action == "hide" or (action == "removal" and detail.get("decision") == "remove")


def older(action: str, detail: dict) -> bool:
    """A camera taken off by an administrator's older way (« Retraits »): hers to put back."""
    return action == "hide" and detail.get("suivi") is not True


def taken_off(action: str, detail: dict, target: str | None) -> str | None:
    """The camera a line of the journal took off the map: the one of « supprimer », of a request
    granted, or the one a merge dropped."""
    if action == "hide":
        return target
    if action == "merge":
        return detail.get("dropped")
    return detail.get("camera") if deletes(action, detail) else None


# taken_off() on admin_log: whether a line took a camera off the map.
OFF_LINE = (
    "(({l}.action = 'hide' AND {l}.target = {cam}) OR ({l}.action = 'removal' AND"
    " {l}.detail->>'decision' = 'remove' AND {l}.detail->>'camera' = {cam})"
    " OR ({l}.action = 'merge' AND {l}.detail->>'dropped' = {cam}))"
)


class Off(NamedTuple):
    """A camera the hidden list holds: the line that took it off, and why."""

    seq: int
    action: str  # hide, removal or merge
    older: bool
    why: str  # wrong, asked


def deleted(conn, cameras) -> dict[str, Off]:
    """Of these cameras, those off the map by the hidden list (018), whichever way they left it:
    the last line of the journal that took each off and that nothing reversed since — « remettre
    la caméra » answers it — and why (migration 038). Not one listed on the server alone."""
    return {cam: Off(*line) for cam, *line in conn.execute(
        "SELECT h.camera_id, l.seq, l.action,"
        " l.action = 'hide' AND l.detail->>'suivi' IS DISTINCT FROM 'true', h.why"
        " FROM hidden_cameras h JOIN LATERAL (SELECT n.seq, n.action, n.detail FROM admin_log n"
        "  WHERE (n.action = 'unhide' AND n.target = h.camera_id"
        f"   OR {OFF_LINE.format(l='n', cam='h.camera_id')})"
        f"  AND {offlist.STANDS.format(line='n')} ORDER BY n.seq DESC LIMIT 1) l ON true"
        " WHERE h.camera_id = ANY(%s) AND l.action <> 'unhide'",
        (sorted({c for c in cameras if c}),))}  # fmt: skip


def reasons(conn, lines: list[tuple]) -> dict[int, str | None]:
    """Why these lines took their camera off the map: the list's own word while it holds the
    camera by them, else the last the journal has of it, before the camera came back or left
    again; else what the line said. None: nothing was said, a camera asked about as gone."""
    cams = {ln[0]: cam for ln in lines if (cam := taken_off(ln[4], ln[8] or {}, ln[7]))}
    now = {off.seq: off.why for off in deleted(conn, cams.values()).values()}
    last = dict(conn.execute(
        "SELECT o.seq, (SELECT w.detail->>'to' FROM admin_log w WHERE w.action = 'why'"
        "  AND w.target = o.cam AND w.seq > o.seq AND NOT EXISTS (SELECT FROM admin_log n"
        f"  WHERE n.seq > o.seq AND n.seq < w.seq AND {OFF_LINE.format(l='n', cam='o.cam')})"
        "  ORDER BY w.seq DESC LIMIT 1)"
        " FROM unnest(%s::bigint[], %s::text[]) o (seq, cam)",
        (list(cams), list(cams.values()))).fetchall())  # fmt: skip

    def was(ln: tuple) -> str | None:
        # A line older than migration 038 says no reason: the team page's « supprimer » was `wrong`.
        if why := (ln[8] or {}).get("why"):
            return why
        return None if ln[4] != "hide" else "asked" if older(ln[4], ln[8] or {}) else "wrong"

    return {ln[0]: now.get(ln[0]) or last.get(ln[0]) or was(ln) for ln in lines if ln[0] in cams}


def bore(st: dict, place) -> dict:
    """What the journal keeps of a camera deleted, to say it once a build left it out: its
    kind, its owner's class, its street and commune, all public. A name someone wrote is not
    copied (the journal keeps no one's words): the row that says it is (`named`)."""
    name, by = st["name"]["value"], st["name"]["by"]
    return {**({"named": by} if by else {"name": name}), "kind": st["kind"],
            "owner": st["lines"]["owner"]["value"],
            "street": place and place.street, "commune": place and place.commune}  # fmt: skip


def kept(conn, details: dict[str, dict]) -> dict[str, dict]:
    """camera -> what its deletion's line kept (bore()), with its `name`: a written one while
    it may be shown (lacarte.api.written)."""
    wanted = [d["named"] for d in details.values() if d.get("named")]
    says = dict(conn.execute(
        "SELECT uuid::text, CASE kind WHEN 'name' THEN answer ELSE payload->>'name' END"
        " FROM contributions WHERE uuid = ANY(%s::uuid[])", (wanted,)).fetchall())  # fmt: skip
    shown = written.of_many(conn, [c for c, d in details.items() if d.get("named")])
    out = {}
    for cam, d in details.items():
        text = says.get(d.get("named"))
        out[cam] = d | {"name": d.get("name") or (text if text in shown[cam].shown else None)}
    return out


def standing(conn, lines: list[tuple]) -> set[int]:
    """The limits, dismissals and deletions still as these lines left them: reversing the
    others would change nothing."""
    off = [taken_off(ln[4], ln[8] or {}, ln[7]) for ln in lines]
    out = {o.seq for o in deleted(conn, off).values()}
    limits = {ln[5] for ln in lines if ln[4] == "limit" and ln[5]}
    now = dict(conn.execute("SELECT id::text, daily_limit FROM accounts WHERE id = ANY(%s::uuid[])",
                            (sorted(limits),)).fetchall())  # fmt: skip
    gone = {(a, s, d.isoformat()) for a, s, d in conn.execute(
        "SELECT alert, subject, day FROM suivi_dismissals")}  # fmt: skip
    for ln in lines:
        d = ln[8] or {}
        key = {"dismiss": (d.get("alert"), d.get("subject"), d.get("day")),
               "name": ("name", d.get("uuid"), d.get("dismissed"))}.get(ln[4])  # fmt: skip
        if key in gone or (ln[4] == "limit" and ln[5] in now and now[ln[5]] == d.get("to")):
            out.add(ln[0])
    return out


def team_lines(conn, start: date, end: date) -> list[dict]:
    """The team's gestures over some days, the latest first: each line of the journal, those
    made one per contribution (publish, refuse, revert, restore, and the old review's
    decisions) together by day, actor, action, whether they were reversed and whether they can
    be (settled_lines) — a line said « défait » holds reversed gestures only, one made since
    has its own. {type, key (the number of its last gesture), day, _lines, _done, _settled}:
    describe_team() says the rest."""
    done = reversed_seqs(conn, start)
    groups: dict[tuple, list] = defaultdict(list)
    found = conn.execute(TEAM_SQL, {"start": start, "end": end}).fetchall()
    settled = settled_lines(conn, [(ln[0], ln[4], ln[7]) for ln in found])
    for ln in found:
        seq, day, actor_id, _, action = ln[:5]
        per = action in PER_CONTRIBUTION
        groups[(day, actor_id, action, seq in done, seq in settled) if per else (seq,)].append(ln)
    return [{"type": "team", "key": f"t{ls[0][0]}",
             "day": ls[0][1].isoformat(), "_lines": ls, "_done": done, "_settled": settled}
            for ls in groups.values()]  # fmt: skip


def describe_team(conn, api: ModuleType, who, entries: list[dict]) -> None:
    """What these gestures (team_lines()) were about, in place: the account and the camera
    when there is one, how many otherwise; a contribution's kind, what reversing them would
    do now (`effect`), whether the caller may (`undoable`: the right the gesture asks,
    whole_sweep, and something left to put back) and whether it was done. Several gestures on
    one line: each apart (`parts`), to reverse one without the others."""
    lines = [ln for e in entries for ln in e["_lines"]]
    done = entries[0]["_done"] if entries else set()
    settled = entries[0]["_settled"] if entries else set()
    steps = {ln[0]: moves.plan(ln[4], ln[8] or {}, ln[7]) for ln in lines if ln[4] in REVERSIBLE}
    facts = moves.Facts(conn, {u for ss in steps.values() for _, us in ss for u in us if u})
    stands = standing(conn, lines)
    listed = deleted(conn, [taken_off(ln[4], ln[8] or {}, ln[7]) for ln in lines])
    held = {o.seq: cam for cam, o in listed.items()}
    uuids = [ln[7] for ln in lines if ln[4] in PER_CONTRIBUTION and ln[7]]
    kinds = dict(conn.execute(
        "SELECT uuid::text, kind || CASE WHEN kind = 'verify' THEN ':' || coalesce(answer, '')"
        " ELSE '' END FROM contributions WHERE uuid = ANY(%s::uuid[])",
        (uuids,)).fetchall())  # fmt: skip

    written = dict(conn.execute(
        "SELECT uuid::text, CASE kind WHEN 'name' THEN answer ELSE payload->>'name' END"
        " FROM contributions WHERE uuid = ANY(%s::uuid[])",
        ([ln[8]["uuid"] for ln in lines if ln[4] == "name" and (ln[8] or {}).get("uuid")],)
    ).fetchall())  # fmt: skip

    # A deletion's line bears its camera's name.
    gone = {ln[7] if ln[4] == "hide" else ln[8]["camera"]
            for ln in lines if deletes(ln[4], ln[8] or {})}  # fmt: skip
    stood = views.states(conn, {c: {"camera": c} for c in gone if c})
    names_of = {c: st and st["name"]["value"] for c, st in stood.items()}
    whys = reasons(conn, lines)
    # Left out by a build since: what its line kept of it.
    left = kept(conn, {ln[7]: ln[8]["bore"] for ln in lines if ln[4] == "hide"
                       and stood.get(ln[7]) is None and (ln[8] or {}).get("bore")})  # fmt: skip

    def about(ls: list[tuple]) -> dict:
        """What these lines of one action are about, and what reversing them would do."""
        action, detail, target = ls[0][4], ls[0][8] or {}, ls[0][7]
        seqs = sorted(ln[0] for ln in ls)
        cameras = {(ln[8] or {}).get("camera") for ln in ls} - {None}
        accounts = {ln[6] for ln in ls}
        camera = target if action in ("hide", "unhide") else detail.get("camera")
        account = ls[0][6]
        if action in PER_CONTRIBUTION:
            camera = next(iter(cameras)) if len(cameras) == 1 else None
            account = next(iter(accounts)) if len(accounts) == 1 else None
        # Reversed, they give back the cameras the list holds by them.
        would = moves.effect([s for q in seqs for s in steps.get(q, [])],
                             facts.without({held[q] for q in seqs if q in held}))  # fmt: skip
        was = seqs[0] in done
        return {"n": len(ls) if action in PER_CONTRIBUTION else team_count(action, detail),
                "account": account, "accounts": len(accounts), "camera": camera,
                "cameras": len(cameras) or (1 if camera else 0),
                "kinds": sorted({kinds.get(ln[7]) for ln in ls if ln[7] in kinds}),
                "seqs": seqs, "reversed": was, "effect": would,
                "undoable": action in REVERSIBLE and not was and reversible(action, detail)
                and not any(q in settled for q in seqs)
                and (who.admin or not (whole_sweep(action, detail) or blocks(action, detail)
                                       or older(action, detail)))
                and (would["n"] > 0 or any(q in stands for q in seqs))}  # fmt: skip

    for e in entries:
        ls = e.pop("_lines")
        e.pop("_done")
        e.pop("_settled")
        _, _, actor_id, actor, action, _, _, target, detail = ls[0]
        e.update(about(ls))
        parts = gestures(ls) if action in REVERSIBLE and action in PER_CONTRIBUTION else [ls]
        if len(parts) > 1:
            e["parts"] = [about(p) for p in reversed(parts[-PARTS_MAX:])]
            e["parts_left"] = max(0, len(parts) - PARTS_MAX)
        if action == "name":
            e["name"] = written.get((detail or {}).get("uuid"))
        elif deletes(action, detail or {}):
            cam = e["camera"]
            e["name"] = names_of.get(cam) or left.get(cam, {}).get("name")
            # `wrong` or `asked`; none for a camera said gone (« toujours là ? non »).
            seq = e["seqs"][0]
            e["why"] = whys[seq]
            # The other reason may be said as long as this line keeps the camera off.
            off = bool(stood.get(cam) and stood[cam]["removed"]) and cam not in listed
            e["may_say"] = seq in held or (
                off and action == "removal" and not e["reversed"] and e["effect"]["n"] > 0
            )
            if older(action, detail or {}):
                e["admin"] = True  # put back by an administrator, the password for it
            if action == "hide" and stood.get(cam) is None:
                e["next_data"] = next_data(conn, cam)
                if cam in left:
                    e["bore"] = {k: left[cam].get(k) for k in ("name", "kind", "owner")}
        elif action == "merge" and ls[0][0] in held and whys[ls[0][0]] == "asked":
            e["why"] = "asked"  # of the one it dropped: the question before it comes back
        e.update({"actor": actor or None, "you": actor_id == who.id, "action": action,
                  "to": (detail or {}).get("to"),
                  "detail": team_detail(action, detail or {}, target)})  # fmt: skip
    told = [x for e in entries for x in (e, *e.get("parts", []))]
    names = api.labels(conn, sorted({x["camera"] for x in told if x["camera"]}))
    for x in told:
        x["label"] = label(names, x["camera"])
        if x["label"] and x["camera"] in left:  # not the street of its nearest neighbour
            x["label"] |= {k: left[x["camera"]].get(k) for k in ("street", "commune")}


def team_entries(conn, start: date, end: date, who, api: ModuleType) -> list[dict]:
    out = team_lines(conn, start, end)
    describe_team(conn, api, who, out)
    for e in out:
        e["_order"] = (2, 0, -e["seqs"][-1])
    return out


def team_count(action: str, detail: dict) -> int:
    if action == "sweep":
        return len(detail.get("undone") or []) + len(detail.get("refused") or [])
    for k in ("undone", "lines"):
        if isinstance(detail.get(k), list):
            return len(detail[k])
    return 1


def team_detail(action: str, detail: dict, target: str | None) -> dict:
    """What the page says of a gesture: counts and switches, never the uuids it keeps."""
    out = {k: v for k, v in detail.items()
           if not isinstance(v, list)
           and k not in ("camera", "gesture", "uuid", "carrier", "inserted", "bore",
                         "why")}  # fmt: skip
    for k, v in detail.items():
        if isinstance(v, list):
            out[k] = len(v)
    if action in ("setting", "threshold"):
        out["key"] = target
    return out


def reversible(action: str, detail: dict) -> bool:
    """Not an add's name refused for good: its author's account gone (`gone`), or before
    2026-12-23 (`inserted`: a drawn name written over it, which reversed published the
    refused one again)."""
    if action == "name":
        return (
            not detail.get("inserted")
            and not detail.get("gone")
            and not (detail.get("decision") == "keep" and detail.get("from") == "pending")
        )
    return True


def settled_lines(conn, lines) -> set[int]:
    """Of these lines (seq, action, target), those of the old queue (`publish`, `refuse`, before
    2026-12-26) that nothing reverses: what they decided has no place in « à trancher » any
    more. A deletion request has: granted or refused, it is decided on again. A change they
    published is undone as any other, from its own line."""
    old = [(seq, target) for seq, action, target in lines if action in ("publish", "refuse")]
    asked = {u for (u,) in conn.execute(
        f"SELECT c.uuid::text FROM contributions c WHERE c.uuid::text = ANY(%s)"
        f" AND {game.DECIDED_ON}", ([t for _, t in old if t],))} if old else set()  # fmt: skip
    return {seq for seq, target in old if target not in asked}


def journal(conn, api: ModuleType, who, which: str, days: int,
            before: date | None, today: date | None = None) -> dict:  # fmt: skip
    """« Tout ce qui a changé », newest first, by whole days: the changes (grouped as the
    board groups them) then the team's gestures of each day; at least JOURNAL_PAGE entries a
    page (a day is never cut), `next` the day to ask `before` for the rest, `left` how many
    entries remain in the view after this page."""
    today = today or date.today()
    start = today - timedelta(days=days - 1)
    end = min(today, before - timedelta(days=1)) if before else today
    entries = []
    if which != "team":
        entries += change_entries(change_rows(conn, start, end, FILTERS[which]), mark(conn))
    if which in ("all", "team"):
        entries += team_entries(conn, start, end, who, api)
    entries.sort(key=lambda e: e["_order"])
    entries.sort(key=lambda e: e["day"], reverse=True)
    page, last = [], None
    for e in entries:
        if len(page) >= JOURNAL_PAGE and e["day"] != last:
            break
        page.append(e)
        last = e["day"]
    describe_changes(conn, page, api)
    would_do(conn, page, who)
    for e in entries:
        e.pop("_order", None)
        e.pop("_uuids", None)
        e.pop("_of", None)
    left = len(entries) - len(page)
    return {"filter": which, "days": days, "from": start.isoformat(), "entries": page,
            "next": last if left else None, "left": left}  # fmt: skip


def group_uuids(conn, key: tuple) -> dict[str, list[str]]:
    """The uuids of a journal group (group_key), by status."""
    account, day, what, commune = key
    rows = change_rows(conn, day, day, (what,))
    return by_status([r for r in rows if r[1] == account and r[9] == commune])


# --- « comptes » -----------------------------------------------------------------------------


def points_of(conn, account_ids: list[str]) -> dict[str, int]:
    """The accounts' points: the game's score (lacarte.api.game.score: legacy points on the
    old scale and counted new ones)."""
    return {a: game.score(conn, a) for a in account_ids}


ACCOUNTS_SQL = f"""
SELECT a.id::text, a.pseudonym, a.role, to_char(a.created_month, 'YYYY-MM'), a.created_on,
       a.disabled, a.test, a.daily_limit,
       count(c.uuid) FILTER (WHERE c.merged_from IS NULL),
       count(c.uuid) FILTER (WHERE c.merged_from IS NULL AND {UNDONE}),
       count(c.uuid) FILTER (WHERE c.merged_from IS NULL AND c.on_site IS TRUE),
       count(c.uuid) FILTER (WHERE c.kind = 'add'),
       count(c.uuid) FILTER (WHERE c.merged_from IS NULL AND c.kind NOT IN ('add', 'verify')),
       count(c.uuid) FILTER (WHERE c.kind = 'verify' AND c.answer = 'present'),
       count(c.uuid) FILTER (WHERE {REMOVAL}),
       count(c.uuid) FILTER (WHERE c.status = 'published'),
       count(c.uuid) FILTER (WHERE {ASKS}),
       max({SEEN}), coalesce(bool_or({SEEN} >= %(month)s), false), {scoring.PUBLIC}
FROM accounts a LEFT JOIN contributions c ON c.author_id = a.id AND {CHANGE}
WHERE {{where}}
GROUP BY a.id
"""
ACCOUNT_KEYS = ("id", "pseudonym", "role", "since", "created_on", "disabled", "test",
                "daily_limit", "changes", "undone", "on_site", "adds", "modifications",
                "verifications", "removals", "published", "asked", "last_day", "active",
                "public")  # fmt: skip


def account_rows(conn, where: str, args: dict, today: date) -> list[dict]:
    month = today - timedelta(days=WINDOW_DAYS - 1)
    rows = conn.execute(ACCOUNTS_SQL.replace("{where}", where), {**args, "month": month}).fetchall()
    out, at = [], mark(conn)
    for r in rows:
        d = dict(zip(ACCOUNT_KEYS, r, strict=True))
        d["active"] = d["active"] and not d["disabled"] and not d["test"]
        d["created_on"] = d["created_on"].isoformat() if d["created_on"] else None
        d["last_day"] = d["last_day"].isoformat() if d["last_day"] else None
        d["arrived_today"] = d["created_on"] == today.isoformat()
        d["on_site_pct"] = pct(d["on_site"], d["changes"])
        d["seen"] = seen(at, d["published"], d["asked"])
        out.append(d)
    return out


def watched_accounts(conn, api: ModuleType) -> set[str]:
    return {i["account"]["id"] for i in watch(conn, api)["items"]
            if i["type"] == "burst" and i["account"]}  # fmt: skip


# --- « réglages » ----------------------------------------------------------------------------


def settings_answer(conn) -> dict:
    read = dict(conn.execute("SELECT key, value FROM site_settings").fetchall())
    th = thresholds(conn)
    return {
        "switches": {k: read.get(k, d) for k, d in SWITCH_DEFAULTS.items()},
        "thresholds": {k: th[k] for k in BOUNDS},
        "bounds": {k: list(v) for k, v in BOUNDS.items()},
        "young_days": YOUNG_DAYS, "disagreement_days": DISAGREEMENT_DAYS,
        # The morning e-mail is a stored switch: no mail relay, nothing is ever sent; the
        # digest (GET /api/review/suivi/digest) is what it would say.
        "mail": {"sending": False, "reason": "no_relay"},
        # The lines of the files she may take away (lacarte.api.exports).
        "exports": {"cameras": exports.count_cameras(conn),
                    "contributions": exports.count_contributions(conn)},
    }  # fmt: skip


def digest(conn, api: ModuleType, today: date | None = None) -> dict:
    """« L'e-mail du matin »: what happened since yesterday, and `quiet` when nothing waits
    (« rien quand tout va bien »: no mail that day)."""
    today = today or date.today()
    w = watch(conn, api, today)
    f = figures(conn, today)
    return {"day": today.isoformat(), "since": f["changes"]["since"],
            "changes": f["changes"]["n"], "undone": f["changes"]["undone"],
            "arrived_today": f["accounts"]["arrived_today"], "watch": w["by_type"],
            "requests": w["requests"], "alerts": w["alerts"], "quiet": w["n"] == 0}  # fmt: skip


# --- bodies ----------------------------------------------------------------------------------


class SweepIn(BaseModel):
    account: str = Field(max_length=36)
    day: date | None = None  # one day's (a burst's); none: every change of the account's
    keep_confirmed: bool = False
    only: Literal["removal"] | None = None  # the deletion requests alone (a burst's `only`)
    seen: str = Field(max_length=80)  # what the page showed of them (seen())


class SettleIn(BaseModel):
    camera: str = Field(max_length=32)
    line: Literal[tuple(LINE_KINDS)]
    keep: str = Field(max_length=36)  # a published change giving the value kept, or "base"
    seen: str = Field(max_length=80)


class MergeIn(BaseModel):
    keep: str = Field(max_length=32)
    drop: str = Field(max_length=32)  # a published add
    answers: bool = True  # the lines `keep` lacks taken from `drop`
    take: list[str] | None = Field(default=None, max_length=6)  # those the page announced
    seen: str | None = Field(default=None, max_length=80)  # mark_of() both, as shown


class DeleteIn(BaseModel):
    cameras: list[str] = Field(min_length=1, max_length=2)  # two: a duplicate's


class WhyIn(BaseModel):
    cameras: list[Annotated[str, Field(max_length=32)]] = Field(min_length=1, max_length=2)
    why: Literal["wrong", "asked"]


class NameIn(BaseModel):
    uuid: str = Field(max_length=36)
    decision: Literal["refuse", "keep"]


class LimitIn(BaseModel):
    account: str = Field(max_length=36)
    per_day: int | None = Field(default=None, ge=0, le=1000)


class DismissIn(BaseModel):
    alert: Literal[ALERTS]
    subject: str = Field(min_length=1, max_length=80)
    day: date


class GroupIn(BaseModel):
    key: str = Field(max_length=400)
    action: Literal["undo", "restore"]
    seen: str = Field(max_length=80)


class ReverseIn(BaseModel):
    """`asked`: the question a camera taken off at someone's request puts was answered yes."""

    seqs: list[int] = Field(min_length=1, max_length=2000)
    asked: bool = False


class SettingIn(BaseModel):
    key: Literal[(*SWITCHES, *BOUNDS)]
    value: bool | int


# --- gestures --------------------------------------------------------------------------------


def put_back_lines(conn, api: ModuleType, who, asked, done: moves.Done) -> None:
    """The journal's lines of a « rétablir »: what is published again, and the names asked
    for that wait."""
    api.journal_decisions(conn, who, "restore", dict.fromkeys(done.restored, "undone"),
                          "published")  # fmt: skip
    names = dict.fromkeys(set(done.waiting) & set(asked), "undone")
    api.journal_decisions(conn, who, "restore", names, "waiting")


def undo_rows(conn, who, uuids: list[str], why: str) -> list[str]:
    return sorted(lifecycle.undo(conn, who.id, uuids, why)) if uuids else []


def refuse_added_name(conn, who, add_uid: str) -> dict:
    """A name given with an add refused: the API cannot change the add (its payload is
    fixed), so the name is taken up in a row of its own beside it, its author's, held
    (lifecycle.hold_names: the add's own text says nothing from then on, and the camera
    bears its drawn name) and refused there. {carrier: that row's uuid}, what the journal
    needs to put it back to decide; {gone: true} for a deleted account's, refused for good."""
    held = lifecycle.hold_names(conn, who.id, [add_uid], refused=True)
    if not held:
        return {"gone": True}
    game.decide_held(conn, who.id, held, False)
    return {"carrier": held[0]}


def reverse(conn, api: ModuleType, request: Request, who, seqs: list[int],
            asked: bool = False) -> dict:  # fmt: skip
    """« Défaire » team gestures from the journal (moves.plan): what they changed put back as it
    was, what changed since left as it is. A written name comes back to decide, never on the
    map; a request granted or a name kept waits again. The right the gesture asked is asked
    again (403 admin, 403 reauth: a whole account's sweep, a camera taken off the older way). 409
    not_reversible for a gesture the journal does not reverse (a decision of the old queue
    but on a deletion request, settled_lines) or reversed already, 409 asked for a camera taken
    off at someone's request, without `asked`: the page puts the question first, 409
    nothing when nothing of it is left to put back: the journal says « défait » of what
    was. A limit put back to 0, or lifted from it, asks what blocking does. {reversed, undone,
    restored, waiting, limits, dismissals, still_removed} and there_again()'s counts."""
    lines = conn.execute(
        "SELECT seq, action, target_account::text, target, detail FROM admin_log"
        " WHERE seq = ANY(%s) ORDER BY seq", (sorted(set(seqs)),)).fetchall()  # fmt: skip
    done = reversed_seqs(conn, date.min)
    refused = [a not in REVERSIBLE or not reversible(a, d or {}) for _, a, _, _, d in lines]
    refused.append(bool(settled_lines(conn, [(q, a, t) for q, a, _, t, _ in lines])))
    if len(lines) != len(set(seqs)) or any(s in done for s in seqs) or any(refused):
        api.fail(409, "not_reversible")
    for _, action, _, _, detail in lines:
        if whole_sweep(action, detail or {}) or older(action, detail or {}):
            api.reauthed(request, api.admin(who))
    for _, action, account, _, detail in lines:
        if action == "limit":
            d = detail or {}
            limiting(api, request, who, account, d.get("to"), d.get("from"))
    steps = [s for _, action, _, target, detail in lines
             for s in moves.plan(action, detail or {}, target)]  # fmt: skip
    many(api, request, who, {u for step, uuids in steps if step == "undo" for u in uuids})
    whole = {u for _, a, _, _, d in lines if a == "sweep" for u in (d or {}).get("undone", [])}
    may_restore(conn, api, request, who, [u for step, uuids in steps
                                          if step in ("restore", "put_back")
                                          for u in uuids if u not in whole])  # fmt: skip
    off = {q: cam for q, a, _, t, d in lines if (cam := taken_off(a, d or {}, t))}
    # What is taken off the list and what the rows change, together: never one, then the other.
    lifecycle.lock_family(conn, {u for _, us in steps for u in us if u}, off.values())
    held = [cam for cam, o in deleted(conn, off.values()).items() if off.get(o.seq) == cam]
    try:
        shown = offlist.put_back(conn, held, asked)
    except offlist.Asked:
        api.fail(409, "asked")
    done = moves.do(conn, who.id, [*steps, requests_back(conn, shown)])
    # What the rows do not say of them.
    hides = {t for _, a, _, t, _ in lines if a == "hide"}
    back = there_again(conn, [c for c in shown if c in hides or not done.effect["n"]])
    limits = dismissals = 0
    for _, action, account, _, detail in lines:
        d = detail or {}
        if action == "name" and d.get("dismissed"):
            dismissals += undismiss(conn, "name", d["uuid"], d["dismissed"])
        elif action == "dismiss":
            dismissals += undismiss(conn, d["alert"], d["subject"], d["day"])
        elif action == "limit":
            limits += conn.execute("UPDATE accounts SET daily_limit = %s WHERE id = %s"
                                   " AND daily_limit IS NOT DISTINCT FROM %s",
                                   (d.get("from"), account, d.get("to"))).rowcount  # fmt: skip
    if not (done.effect["n"] or limits or dismissals or shown):
        api.fail(409, "nothing")
    out = {k: n for k, n in (("undone", len(done.undone)), ("restored", len(done.restored)),
                             ("waiting", done.to_decide), ("limits", limits),
                             ("dismissals", dismissals), *back.items()) if n}  # fmt: skip
    api.journal(conn, who, "reverse", detail={"of": sorted(set(seqs)), **out})
    return {"reversed": sorted(set(seqs)), **out,
            "still_removed": still_removed(conn, done.undone)}  # fmt: skip


def delete(conn, api: ModuleType, who, cameras: list[str]) -> list[int]:
    """« Supprimer la caméra », whatever it comes from: on the hidden list (018), off the map
    at once and left out of the next build; nothing said of it is touched, so that putting it
    back gives back everything. 404 unknown_camera, 409 off_map (removed, or deleted
    already). One line of the journal each: its number."""
    lifecycle.lock(conn, cameras)
    states = state.effective_many(conn, cameras)
    where = places.of(conn, cameras)
    if any(states.get(c) is None or states[c]["removed"] for c in cameras):
        there = [c for c in cameras if known(conn, c)]
        api.fail(*((409, "off_map") if len(there) == len(cameras) else (404, "unknown_camera")))
    for c in cameras:
        conn.execute("INSERT INTO hidden_cameras (camera_id, why) VALUES (%s, 'wrong')", (c,))
    return [api.journal(conn, who, "hide", target=c, detail={
                "known": True, "suivi": True, "why": "wrong",
                "bore": bore(states[c], where.get(c))})
            for c in cameras]  # fmt: skip


def set_why(conn, api: ModuleType, who, cameras: list[str], why: str) -> None:
    """The reason these cameras are off the map (migration 038), whichever way they left it and
    whoever took them off: `asked` by someone, of whom nothing is kept (offlist.ask: on the
    list from then on), or `wrong`. Said of the cameras merged into them too. 409 on_map for a
    camera on the map, 404 unknown_camera. A line of the journal for each that changes; the
    list then holds it by the line that took it off, or by one of its own when the journal has
    none (its add undone, a request granted before the team page)."""
    every = [*cameras, *offlist.merged_into(conn, cameras)]
    lifecycle.lock(conn, every)
    now = dict(conn.execute("SELECT camera_id, why FROM hidden_cameras WHERE camera_id = ANY(%s)",
                            (every,)).fetchall())  # fmt: skip
    states = state.effective_many(conn, [c for c in cameras if c not in now])
    for c in cameras:
        if c in now:
            continue
        if not known(conn, c):
            api.fail(404, "unknown_camera")
        if states.get(c) and not states[c]["removed"]:
            api.fail(409, "on_map")
    if why == "asked":
        changed = offlist.ask(conn, cameras)
    else:
        changed = [c for (c,) in conn.execute(
            "UPDATE hidden_cameras SET why = %s WHERE camera_id = ANY(%s) AND why <> %s"
            " RETURNING camera_id", (why, every, why))]  # fmt: skip
    lines, where = deleted(conn, changed), places.of(conn, changed)
    for c in sorted(changed):
        if c in now or c in lines:
            api.journal(conn, who, "why", target=c, detail={"from": now.get(c), "to": why})
            continue
        st = states.get(c)
        api.journal(conn, who, "hide", target=c, detail={
            "known": True, "suivi": True, "why": why,
            **({"bore": bore(st, where.get(c))} if st else {})})  # fmt: skip


def known(conn, camera: str) -> bool:
    return conn.execute(
        "SELECT EXISTS (SELECT FROM cameras WHERE camera_id = %(c)s)"
        " OR EXISTS (SELECT FROM contributions WHERE camera_id = %(c)s AND kind = 'add')",
        {"c": camera}).fetchone()[0]  # fmt: skip


def next_data(conn, camera: str) -> bool:
    """A camera that is not there, whether the next build brings it back once off the hidden
    list: one of OpenStreetMap's, or an add a build had taken in, not one undone."""
    return conn.execute(
        "SELECT NOT EXISTS (SELECT FROM cameras WHERE camera_id = %(c)s) AND NOT EXISTS"
        " (SELECT FROM contributions WHERE camera_id = %(c)s AND kind = 'add'"
        f" AND status NOT IN {written.STANDING})",
        {"c": camera}).fetchone()[0]  # fmt: skip


def requests_back(conn, cameras: list[str]) -> tuple[str, list[str]]:
    """The step (lacarte.api.moves) that goes with cameras given back: the deletion requests
    granted on them wait to be decided on again, or they would stay off the map."""
    return "take_back", [u for (u,) in conn.execute(
        f"SELECT c.uuid::text FROM contributions c WHERE c.camera_id = ANY(%s) AND {REMOVAL}"
        " AND c.status = 'published'", (cameras,))]  # fmt: skip


def there_again(conn, cameras: list[str]) -> dict[str, int]:
    """What became of cameras « remettre la caméra » took off the hidden list: `cameras` on the
    map again; `next_data`, left out by a build since (hidden_cameras.applied_build), there again
    with the next one; `add_undone`, no camera to put back. Their field is computed again: it
    may have changed meanwhile."""
    states = state.effective_many(conn, cameras)
    said = Counter()
    for c in cameras:
        if states.get(c) is None:
            said["next_data" if next_data(conn, c) else "add_undone"] += 1
        else:
            state.store_field(conn, c)
            said["cameras"] += not states[c]["removed"]
    return dict(said)


def undismiss(conn, alert: str, subject: str, day: str) -> int:
    return conn.execute("DELETE FROM suivi_dismissals WHERE alert = %s AND subject = %s"
                        " AND day = %s", (alert, subject, day)).rowcount  # fmt: skip


def dismiss(conn, alert: str, subject: str, day: date) -> bool:
    return conn.execute("INSERT INTO suivi_dismissals (alert, subject, day) VALUES (%s, %s, %s)"
                        " ON CONFLICT DO NOTHING", (alert, subject, day)).rowcount == 1  # fmt: skip


# --- routes ----------------------------------------------------------------------------------


def install(api: ModuleType) -> None:
    """The suivi's routes on the API's app (lacarte.api.app calls this at its end), guarded
    as /api/review/*: staff (a reviewer or an administrator), admin, reauthed."""
    r = api.app
    Staff = Annotated[object, Depends(api.staff)]  # noqa: N806 — a type
    Admin = Annotated[object, Depends(api.admin)]  # noqa: N806

    def camera_id(raw: str) -> str:
        if not CAMERA_ID.fullmatch(raw):
            api.fail(422, "camera")
        return raw

    def account_or_404(conn, raw: str) -> tuple:
        row = conn.execute("SELECT id::text, pseudonym, daily_limit FROM accounts WHERE id = %s",
                           (api.v4(raw),)).fetchone()  # fmt: skip
        if row is None:
            api.fail(404, "unknown_account")
        return row

    @r.get("/api/review/suivi/summary")
    def suivi_summary(who: Staff):
        """The header: who is in (« vous êtes administratrice »: the role), the tabs the role
        opens, the figures (to look at: its requests and alerts), what is `new` in
        « changements » since her last visit, and whether anything leaves for OpenStreetMap."""
        today = date.today()
        from lacarte.api import changes  # it reads this module

        with api.pool.connection() as conn:
            changes.started(conn, who)
            w = watch(conn, api, today)
            f = figures(conn, today)
            new = changes.news(conn, who.id)
        tabs = ["watch", "journal", *(["accounts", "settings"] if who.admin else [])]
        return {"day": today.isoformat(), "pseudonym": who.pseudonym, "role": who.role,
                "tabs": tabs, "watch": {"n": w["n"], "requests": w["requests"],
                                        "alerts": w["alerts"], "by_type": w["by_type"]},
                "new": new, "osm": {"sending": api.osm_sending()},
                **f}  # fmt: skip

    @r.get("/api/review/suivi/watch")
    def suivi_watch(who: Staff):
        """« À regarder »: every item, typed, with its row's facts and its detail."""
        with api.pool.connection() as conn:
            snapshot(conn)
            return watch(conn, api)

    @r.get("/api/review/suivi/map")
    def suivi_map(
        who: Staff,
        account: Annotated[str | None, Query(max_length=36)] = None,
        day: date | None = None,
        cameras: Annotated[str | None, Query(max_length=400)] = None,
    ):
        """« Voir »: an account's changes (of one day, or all) or some cameras (comma
        separated, at most 20), as a FeatureCollection the map draws."""
        with api.pool.connection() as conn:
            if account is not None:
                aid = account_or_404(conn, account)[0]
                rows = conn.execute(
                    f"SELECT c.camera_id, c.uuid::text, c.kind, c.status, {SEEN},"
                    " c.on_site IS TRUE, c.undone_why = 'merge' FROM contributions c"
                    f" WHERE c.author_id = %s AND {CHANGE} AND {merging.SAID}"
                    + (f" AND {SEEN} = %s" if day else "") + f" ORDER BY {SEEN} DESC",
                    (aid, *([day] if day else []))).fetchall()  # fmt: skip
                changes = defaultdict(list)
                for cam, uid, kind, status, d, on_site, merged in rows:
                    changes[cam].append({"uuid": uid, "kind": kind, "status": status,
                                         "day": d.isoformat(), "on_site": on_site,
                                         **({"merged": True} if merged else {})})  # fmt: skip
                return map_features(conn, list(changes), changes)
            ids = [camera_id(c) for c in (cameras or "").split(",") if c]
            if not 1 <= len(ids) <= 20:
                api.fail(422, "cameras")
            return map_features(conn, ids)

    @r.get("/api/review/suivi/journal")
    def suivi_journal(
        who: Staff,
        which: Annotated[Literal[tuple(FILTERS)], Query(alias="filter")] = "all",
        days: int = 7,
        before: date | None = None,
    ):
        """« Tout ce qui a changé »: filter all, adds, changes, removals, team; 7 or 30
        days (else 422 days); paged by whole days (`before`: the previous page's `next`)."""
        if days not in JOURNAL_DAYS:
            api.fail(422, "days")
        with api.pool.connection() as conn:
            snapshot(conn)
            return journal(conn, api, who, which, days, before)

    @r.get("/api/review/suivi/accounts")
    def suivi_accounts(
        who: Admin,
        q: Annotated[str | None, Query(max_length=64)] = None,
        offset: Annotated[int, Query(ge=0, le=100000)] = 0,
        others: Annotated[int, Query(ge=0, le=100000)] = 0,
    ):
        """« Comptes »: every account, the test ones too (`test`), or those whose pseudonym has
        `q` in it: `active` this month, the most changes first, then the `others`, the latest
        to contribute first; ACCOUNTS_PAGE of each, from `offset` and from `others`. Each its
        role, month, counts, on-site share, whether « à trancher » holds it (its points: on
        its sheet)."""
        today = date.today()
        where, args = ("lower(a.pseudonym) LIKE %(q)s", {"q": api.like(q)}) if q else ("true", {})
        with api.pool.connection() as conn:
            snapshot(conn)
            rows = account_rows(conn, where, args, today)
            watched = watched_accounts(conn, api)
        rows.sort(key=lambda d: d["pseudonym"].lower())
        parts = {
            "active": sorted((d for d in rows if d["active"]), key=lambda d: -d["changes"]),
            "others": sorted((d for d in rows if not d["active"]),
                             key=lambda d: d["last_day"] or "", reverse=True),
        }  # fmt: skip

        def page(part: str, start: int) -> dict:
            shown = parts[part][start : start + ACCOUNTS_PAGE]
            for d in shown:
                d["watched"] = d["id"] in watched
            return {"accounts": shown, "total": len(parts[part]),
                    "left": max(0, len(parts[part]) - start - len(shown))}  # fmt: skip

        return {"total": len(rows), "active": page("active", offset),
                "others": page("others", others)}  # fmt: skip

    @r.get("/api/review/suivi/account")
    def suivi_account(id: Annotated[str, Query(max_length=36)], who: Admin):  # noqa: A002
        """An account's detail: the row of « comptes » (changes, on site, undone, points,
        adds, modifications, verifications), whether it is the last administrator
        (`protected`) or the caller (`self`). Its gestures: role, block (POST
        /api/review/account/role, /state), limit, sweep, delete (/api/review/account/delete)."""
        today = date.today()
        aid = api.v4(id)
        with api.pool.connection() as conn:
            snapshot(conn)
            rows = account_rows(conn, "a.id = %(id)s", {"id": aid}, today)
            if not rows:
                api.fail(404, "unknown_account")
            d = rows[0]
            d["points"] = points_of(conn, [aid])[aid]
            d["watched"] = aid in watched_accounts(conn, api)
            d["protected"] = api.last_admin(conn, aid)
        d["self"] = aid == who.id
        return d

    @r.get("/api/review/suivi/settings")
    def suivi_settings(who: Admin):
        """« Réglages »: the site's switches (contributions, sign-ups, the morning e-mail),
        the alerts' thresholds with their bounds, the names' switch."""
        with api.pool.connection() as conn:
            return settings_answer(conn)

    @r.get("/api/review/suivi/digest")
    def suivi_digest(who: Admin):
        """What the morning e-mail would say (never sent: no mail relay)."""
        with api.pool.connection() as conn:
            return digest(conn, api)

    # --- gestures -------------------------------------------------------------------------

    @r.post("/api/review/suivi/sweep")
    def suivi_sweep(body: SweepIn, request: Request, who: Staff):
        """« Tout annuler » (a burst's day: any reviewer, the password over PROVED_OVER) or «
        annuler tous ses changements »
        (every day: an administrator after the password again): the account's published
        changes undone (why account_sweep), « sauf les n confirmées » with keep_confirmed, and
        its deletion requests still waiting refused (`only` removal: those alone,
        whichever day). One `sweep`
        line, which « défaire » reverses whole; {undone, refused, kept, arrived}: `arrived`,
        those made or put back since the page counted them (`seen`), left alone."""
        if body.day is None:
            api.proved(request, api.admin(who), f"sweep:{api.v4(body.account)}")
        api.review_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            lifecycle.accounts_stay(conn)
            aid, pseudonym, _ = account_or_404(conn, body.account)
            uuids = [u for (u,) in conn.execute(
                f"SELECT c.uuid::text FROM contributions c WHERE c.author_id = %s"
                f" AND c.status = 'published' AND {CHANGE} AND %s"
                + (f" AND {SEEN} = %s" if body.day else ""),
                (aid, body.only is None, *([body.day] if body.day else [])))]  # fmt: skip
            day = body.day if body.only is None else None  # the alert's requests: every day's
            asks = {r[0]: r for r in conn.execute(
                "SELECT c.uuid::text, c.camera_id, c.kind FROM contributions c"
                f" WHERE c.author_id = %s AND {ASKS}" + (f" AND {SEEN} = %s" if day else ""),
                (aid, *([day] if day else [])))}  # fmt: skip
            shown = as_seen(conn, api, uuids, body.seen)
            # A page of before showed none of them: they are left to decide on.
            asked = as_seen(conn, api, list(asks), body.seen, 1) if body.seen.count(".") > 2 else []
            kept = sorted(confirmed(conn, shown)) if body.keep_confirmed else []
            if body.day is not None:
                many(api, request, who, set(shown) - set(kept) | set(asked))
            lifecycle.lock_family(conn, [*shown, *asked])
            done = undo_rows(conn, who, sorted(set(shown) - set(kept)), "account_sweep")
            refused = lifecycle.decide_pending(conn, who.id, [asks[u] for u in asked], "rejected")
            line = api.journal(conn, who, "sweep", account=aid, name=pseudonym, detail={
                "day": body.day.isoformat() if body.day else None, "undone": done,
                "kept": len(kept), **({"refused": refused} if refused else {})})  # fmt: skip
        return {"account": aid, "undone": len(done), "refused": len(refused), "kept": len(kept),
                "arrived": len(uuids) - len(shown), "gesture": f"t{line}"}  # fmt: skip

    @r.post("/api/review/suivi/settle")
    def suivi_settle(body: SettleIn, who: Staff):
        """« Trancher »: one value of a disputed line kept, the camera's other published
        changes of that line in the disagreement's days undone (why alert), those shown
        (`seen`; `arrived`: the others). `keep` "base": what OpenStreetMap says, every one
        undone. 409 not_a_change when `keep` is no published change of that line, or a name
        the team refused there."""
        cam = camera_id(body.camera)
        base = body.keep == "base"
        if base and body.line == "name":
            api.fail(422, "keep")
        uid = None if base else api.v4(body.keep)
        kind = LINE_KINDS[body.line]
        api.review_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            lifecycle.lock(conn, [cam])
            start = date.today() - timedelta(days=DISAGREEMENT_DAYS - 1)
            sides = conn.execute(
                f"SELECT c.uuid::text, {VALUE}, c.published_on >= %s FROM contributions c"
                " WHERE c.camera_id = %s AND c.kind = %s AND c.status = 'published'",
                (start, cam, kind)).fetchall()  # fmt: skip
            if kind == "name":  # one text written two ways is one; a refused one is none
                texts = written.of(conn, cam)
                sides = [(u, written.key(v), d) for u, v, d in sides if not texts.refused(v)]
            kept = next((v for u, v, _ in sides if u == uid), None)
            if kept is None and not base:
                api.fail(409, "not_a_change")
            others = [u for u, v, recent in sides if recent and v is not None and v != kept]
            shown = as_seen(conn, api, others, body.seen)
            done = undo_rows(conn, who, shown, "alert")
            line = api.journal(conn, who, "settle", detail={
                "camera": cam, "line": body.line, "kept": uid, "undone": done})  # fmt: skip
        return {"camera": cam, "line": body.line, "undone": len(done),
                "arrived": len(others) - len(shown), "gesture": f"t{line}"}  # fmt: skip

    @r.post("/api/review/suivi/merge")
    def suivi_merge(body: MergeIn, who: Staff):
        """« Fusionner »: of two duplicates, `drop` (a published add) goes — its add and every
        published change made on it undone, its deletion requests refused — and `keep` stays,
        with the lines it lacks taken from the other (lacarte.api.merging; `answers` false:
        none). 409 not_an_add (a camera of the map's base only stays), 404 unknown_camera,
        409 changed when either camera is no longer as the page showed it (`seen`, `take`)."""
        keep, drop = camera_id(body.keep), camera_id(body.drop)
        if keep == drop:
            api.fail(422, "same_camera")
        api.review_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            lifecycle.lock(conn, [keep, drop])
            kept, gone = (state.effective_many(conn, [keep, drop]).get(c) for c in (keep, drop))
            if kept is None or kept["removed"]:
                api.fail(404, "unknown_camera")
            added = conn.execute(
                "SELECT EXISTS (SELECT FROM contributions WHERE camera_id = %s"
                " AND kind = 'add' AND status = 'published')", (drop,)).fetchone()[0]  # fmt: skip
            if gone is None or not added:
                api.fail(409, "not_an_add")
            if body.seen is not None and mark_of(conn, keep, drop) != body.seen:
                api.fail(409, "changed")
            try:
                did = merging.merge(conn, who.id, kept, gone, body.answers, body.take)
            except merging.Changed:
                api.fail(409, "changed")
            line = api.journal(conn, who, "merge", detail={"camera": keep, "kept": keep,
                                                           "dropped": drop, **did})  # fmt: skip
        done, refused, carried = did["undone"], did["refused"], did["carried"]
        return {"kept": keep, "dropped": drop, "undone": len(done), "refused": len(refused),
                "taken": [c["line"] for c in carried], "gesture": f"t{line}"}  # fmt: skip

    @r.post("/api/review/suivi/delete")
    def suivi_delete(body: DeleteIn, who: Staff):
        """« Supprimer la caméra » (both of a duplicate): delete(). No password: « remettre la
        caméra » (POST suivi/reverse) undoes it in one click."""
        cams = sorted({camera_id(c) for c in body.cameras})
        api.review_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            lines = delete(conn, api, who, cams)
        return {"cameras": cams, "gestures": [f"t{n}" for n in lines], "gesture": f"t{lines[0]}"}

    @r.post("/api/review/suivi/why")
    def suivi_why(body: WhyIn, who: Staff):
        """The reason of a deletion, changed: set_why()."""
        cams = sorted({camera_id(c) for c in body.cameras})
        api.review_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            set_why(conn, api, who, cams, body.why)
        return {"cameras": cams, "why": body.why}

    @r.post("/api/review/suivi/name")
    def suivi_name(body: NameIn, who: Staff):
        """« Refuser » / « laisser » a name, for the camera, whatever lines say it
        (lacarte.api.written). One that waits: kept — every line of it that waits restored,
        the camera bears it, its alert dismissed: the only gesture that publishes a text the
        team refused or withdrew — or refused (game.decide_held: they stay undone). A name in
        force: kept (its alert dismissed), or undone (why alert), an add's own taken out of it
        (refuse_added_name): the camera's name before it comes back, a different text. `lines`
        in the journal: the rows decided, what « défaire » puts back. 409 not_a_name."""
        uid = api.v4(body.uuid)
        api.review_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            row = conn.execute(
                f"SELECT c.camera_id, coalesce(c.published_on, {SEEN}) FROM contributions c"
                f" WHERE c.uuid = %s AND {written.BEARS}", (uid,)).fetchone()  # fmt: skip
            if row is None:
                api.fail(409, "not_a_name")
            cam, day = row
            lifecycle.lock(conn, [cam])
            texts = written.of(conn, cam)
            line = next((ln for ln in texts.lines if ln.uuid == uid), None)
            if line is None or not (line.waits or line.status == "published"):
                api.fail(409, "not_a_name")
            waiting = [ln.uuid for ln in texts.waiting(line.text)]
            if not waiting and texts.refused(line.text):  # refused already, through another line
                api.fail(409, "not_a_name")
            keep = body.decision == "keep"
            detail = {"camera": cam, "uuid": uid, "decision": body.decision,
                      "from": "held" if waiting else "add" if line.kind == "add"
                      else line.status}  # fmt: skip
            if waiting:
                detail["lines"] = game.decide_held(conn, who.id, waiting, keep)
            elif not keep and line.kind == "name":
                detail["lines"] = undo_rows(conn, who, [uid], "alert")
            elif not keep:
                detail.update(refuse_added_name(conn, who, uid))
            if keep and dismiss(conn, "name", uid, day):
                detail["dismissed"] = day.isoformat()
            line = api.journal(conn, who, "name", detail=detail)
        return {"uuid": uid, "decision": body.decision, "from": detail["from"],
                "gesture": f"t{line}"}  # fmt: skip

    @r.post("/api/review/suivi/limit")
    def suivi_limit(body: LimitIn, request: Request, who: Staff):
        """« Limiter ce compte à N par jour » (per_day; null: no limit of the team's): the
        brake's own cap on the account (429 daily_limit beyond it). 0 blocks it: to
        set it or to lift it is an administrator's, the password for it, as blocking and
        unblocking."""
        api.review_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            lifecycle.accounts_stay(conn)
            aid, pseudonym, before = account_or_404(conn, body.account)
            limiting(api, request, who, aid, before, body.per_day)
            line = None
            if before != body.per_day:
                conn.execute("UPDATE accounts SET daily_limit = %s WHERE id = %s",
                             (body.per_day, aid))  # fmt: skip
                line = api.journal(conn, who, "limit", account=aid, name=pseudonym,
                                   detail={"from": before, "to": body.per_day})  # fmt: skip
        return {
            "account": aid,
            "per_day": body.per_day,
            **({"gesture": f"t{line}"} if line else {}),
        }

    @r.post("/api/review/suivi/dismiss")
    def suivi_dismiss(body: DismissIn, who: Staff):
        """« C'est normal »: the alert (its `dismiss` key) leaves the list until a newer day
        brings it back."""
        if body.day > date.today():
            api.fail(422, "day")
        line = None
        with api.pool.connection() as conn, conn.transaction():
            if dismiss(conn, body.alert, body.subject, body.day):
                line = api.journal(conn, who, "dismiss", detail={
                    "alert": body.alert, "subject": body.subject,
                    "day": body.day.isoformat()})  # fmt: skip
        return {"dismissed": True, **({"gesture": f"t{line}"} if line else {})}

    @r.post("/api/review/suivi/group")
    def suivi_group(body: GroupIn, request: Request, who: Staff):
        """« Tout défaire » / « tout rétablir » a journal group (its `key`): its published
        changes undone (why team), or its undone ones published again — but the written names,
        which wait for a decision (`waiting`: how many items), and those their author undid
        herself, left undone. Those it showed (`seen`), no others: `arrived`, how many changes
        came to it since, left alone. Journalled one line per contribution, as
        /api/review/suivi/undo and /restore."""
        key = read_group(body.key)
        if key is None:
            api.fail(422, "key")
        api.review_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            rows = group_uuids(conn, key)
            undo = body.action == "undo"
            asked = rows["published" if undo else "undone"]
            if not asked:
                api.fail(409, "nothing")
            if len(asked) > GROUP_MAX:
                api.fail(413, "too_many")
            uuids = as_seen(conn, api, asked, body.seen, 0 if undo else 1)
            arrived = len(asked) - len(uuids)
            if not uuids:
                api.fail(409, "changed")
            if not undo:
                own = lifecycle.taken_back(conn, uuids)
                uuids = [u for u in uuids if u not in own]
                if not uuids:
                    api.fail(409, "nothing")
                may_restore(conn, api, request, who, uuids)
            else:
                many(api, request, who, uuids)
            done = moves.do(conn, who.id, [(body.action, uuids)])
            if undo:
                api.journal_decisions(conn, who, "revert", dict.fromkeys(done.undone, "published"),
                                      "undone")  # fmt: skip
                return {"action": body.action, "n": len(done.undone), "waiting": 0,
                        "arrived": arrived,
                        "still_removed": still_removed(conn, done.undone)}  # fmt: skip
            put_back_lines(conn, api, who, uuids, done)
        return {"action": body.action, "n": len(done.restored), "waiting": done.to_decide,
                "arrived": arrived}  # fmt: skip

    @r.post("/api/review/suivi/reverse")
    def suivi_reverse(body: ReverseIn, request: Request, who: Staff):
        """« Défaire » a team gesture of the journal (its `seqs`)."""
        api.review_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            return reverse(conn, api, request, who, body.seqs, body.asked)

    @r.post("/api/review/suivi/settings")
    def suivi_setting(body: SettingIn, who: Annotated[object, Depends(api.reauthed)]):
        """A switch (true / false) or a threshold (an integer within BOUNDS, 422 bounds)
        changed, after the password again; journalled (setting, threshold). Answers as GET."""
        with api.pool.connection() as conn, conn.transaction():
            if body.key in SWITCHES:
                if not isinstance(body.value, bool):
                    api.fail(422, "value")
                if conn.execute(
                    "UPDATE site_settings SET value = %s, changed_on = %s WHERE key = %s"
                    " AND value IS DISTINCT FROM %s",
                    (body.value, date.today(), body.key, body.value)).rowcount:  # fmt: skip
                    api.journal(conn, who, "setting", target=body.key,
                                detail={"value": body.value})  # fmt: skip
            else:
                lo, hi = BOUNDS[body.key]
                value = int(body.value)
                if isinstance(body.value, bool) and body.key != "names_hold":
                    api.fail(422, "value")
                if not lo <= value <= hi:
                    api.fail(422, "bounds")
                before = thresholds(conn)[body.key]
                if before != value:
                    conn.execute(
                        "UPDATE site_thresholds SET value = %s, changed_on = %s WHERE key = %s",
                        (value, date.today(), body.key))  # fmt: skip
                    api.journal(conn, who, "threshold", target=body.key,
                                detail={"from": before, "to": value})  # fmt: skip
            answer = settings_answer(conn)
        api.switches.forget()
        return answer
