"""Surveillance Go's lifecycle (spec sections 1 and 3, migration 028): an add or a change is
published on receipt, a deletion stays a request, and the team (or the author) undoes any
change afterwards.

Published on receipt (receipt()), but a deletion signal (a `verify` `not_found`, or the
explicit request, stored as one with `payload.request = remove`) and an opinion, which stay
pending. The review before publishing is gone (2026-12-26): what it decided stays in the
base and in the journal, read as it was, and nothing decides that way any more.

The transitions (each in the caller's transaction, the camera locked; the database's guard,
migration 028, checks them again):
- decide_removal: the team on a camera's deletion signals, together: removed, or kept;
- undo / restore: a published change undone (by its author, or by the team: why `team`,
  `account_sweep`, `alert`), and published again (by the team; by the author only what she
  undid herself). Each writes its event (contribution_events), and the living layer's field
  is stored again when it may have changed (lacarte.api.state.store_field).

Routes (install()): POST /api/contributions/undo and /restore (the author, signed in), and
the team's minimal ones under /api/review/suivi/ (removal, undo, restore), guarded
as /api/review/* (a privileged session), journalled.
"""

import time
from datetime import date, timedelta
from types import ModuleType
from typing import Annotated, Literal

from fastapi import Depends, HTTPException, Request
from psycopg import Rollback, errors
from psycopg_pool import PoolTimeout
from pydantic import BaseModel, Field

from lacarte import participation
from lacarte.api import game, hidden, merging, state, written
from lacarte_jeu import rules as jeu

# The team's thresholds (site_thresholds, migration 028) and what a key without its row
# counts as.
THRESHOLDS = {"brake_per_day": 50, "burst_per_day": 20, "disagreement_changes": 3,
              "duplicate_m": 5}  # fmt: skip
YOUNG_DAYS = 7  # an account younger than this is braked (spec section 1, « frein »)
OPINIONS = ("agree", "disagree")
UNDO_WHY = ("team", "account_sweep", "alert")  # the team's reasons; the author's: author


def threshold(conn, key: str) -> int:
    row = conn.execute("SELECT value FROM site_thresholds WHERE key = %s", (key,)).fetchone()
    return THRESHOLDS[key] if row is None else row[0]


def refuse(status: int, error: str):
    raise HTTPException(status, error)


def receipt(kind: str, answer: str | None) -> str:
    """The status a contribution is received in, in `live` mode: pending for a deletion
    signal and an opinion, published for everything else."""
    if state.removal(kind, answer) or kind in OPINIONS:
        return "pending"
    return "published"


def gate(conn, account_id: str, asked: str, camera_id: str) -> None:
    """The tier's rights (game.allows) where the spec puts them, 403 with the reason: moving
    a camera that is not the author's own add (tier_move_other); a name, after a published
    change of the author's on the camera (game.changed: an add, a move or an information,
    never a sighting; rename_needs_change) and with the right
    (tier_rename); the explicit deletion request (tier_request_removal)."""
    if asked == "move":
        own = conn.execute(
            "SELECT EXISTS (SELECT FROM contributions WHERE kind = 'add' AND camera_id = %s"
            " AND author_id = %s)", (camera_id, account_id)).fetchone()[0]  # fmt: skip
        if not own and not game.allows(conn, account_id, "move_other"):
            refuse(403, "tier_move_other")
    elif asked == "name":
        if not game.changed(conn, camera_id, account_id):
            refuse(403, "rename_needs_change")
        if not game.allows(conn, account_id, "rename"):
            refuse(403, "tier_rename")
    elif asked == "remove" and not game.allows(conn, account_id, "request_removal"):
        refuse(403, "tier_request_removal")


def brake(conn, account_id: str, removal: bool = False) -> None:
    """« Frein »: an account younger than YOUNG_DAYS days sends at most brake_per_day
    contributions a day (site_thresholds), an account the team limited its own daily_limit;
    over it, 429 `brake` or `daily_limit`. Counted: today's received rows but opinions. An
    account from before 028 (created_on NULL) is old. A deletion request (`removal`: « toujours
    là ? non » or the explicit one), of any account, over rules/game.yaml `removal_requests`:
    429 `removals`; counted: the day's requests, taken back or not, those of one account one
    after the other (its row locked: sent together, each would not see the others)."""
    if removal:
        conn.execute("SELECT FROM accounts WHERE id = %s FOR NO KEY UPDATE", (account_id,))
    if removal and conn.execute(
        "SELECT count(*) FROM contributions WHERE author_id = %s AND received_on = current_date"
        " AND kind = 'verify' AND answer = 'not_found'", (account_id,)
    ).fetchone()[0] >= jeu.game()["removal_requests"]["per_day"]:  # fmt: skip
        refuse(429, "removals")
    created, cap = conn.execute(
        "SELECT created_on, daily_limit FROM accounts WHERE id = %s", (account_id,)
    ).fetchone()
    caps = []
    if cap is not None:
        caps.append((cap, "daily_limit"))
    if created is not None and created > date.today() - timedelta(days=YOUNG_DAYS):
        caps.append((threshold(conn, "brake_per_day"), "brake"))
    if not caps:
        return
    sent = conn.execute(
        "SELECT count(*) FROM contributions WHERE author_id = %s AND received_on = current_date"
        " AND kind NOT IN ('agree', 'disagree')", (account_id,)).fetchone()[0]  # fmt: skip
    for limit, reason in sorted(caps):
        if sent >= limit:
            refuse(429, reason)


# Two numbers, as no other lock of ours: a camera's, one number, is never this one.
ACCOUNTS_STAY = "SELECT pg_advisory_xact_lock_shared(0, hashtext('lacarte.accounts'))"
ACCOUNT_GOES = "SELECT pg_try_advisory_xact_lock(0, hashtext('lacarte.accounts'))"
GOES_WITHIN_S = 10.0  # how long a deletion asks again before it says « busy »
GOES_AGAIN_S = 0.05  # between two of its tries
GOES_HOLDS_S = 2.0  # how long it may wait for anything else once every gesture waits for it


class Busy(Exception):
    """An account's deletion found gestures under way: nothing of it is done."""


def accounts_stay(conn) -> None:
    """No account is deleted until this transaction ends. Asked for before anything else is
    locked, by whatever changes contributions (lock()) or writes about an account it has read: a
    deletion locks the account, then every row that names it, whichever cameras they are on, and
    a gesture its cameras, some of those rows, then the account its journal's line names. Each
    waiting for the other, one of them was refused (a deadlock: 500)."""
    conn.execute(ACCOUNTS_STAY)


def account_goes(conn) -> None:
    """The deletion's side, asked for first too: Busy while a gesture is under way, and the next
    ones wait for it and find the account gone. It never waits here: in the lock's queue, it would
    stop every gesture that comes after it, each keeping a connection, then the reads. One lock,
    not each camera's: someone may have sent something on more cameras than the database has locks
    to give."""
    if not conn.execute(ACCOUNT_GOES).fetchone()[0]:
        raise Busy
    conn.execute("SELECT set_config('lock_timeout', %s, true)", (f"{GOES_HOLDS_S * 1000:.0f}ms",))


def patiently(attempt, within: float):
    """What `attempt(left)` returns: a deletion, in a transaction (and a connection) of its own
    that Busy gives back, so that one that waits holds nothing. Asked again for `within` seconds,
    then Busy. At once when what stopped it is not a gesture (GOES_HOLDS_S): others waited."""
    until = time.monotonic() + within
    while True:
        try:
            return attempt(max(until - time.monotonic(), GOES_AGAIN_S))
        except Busy:
            if time.monotonic() >= until:
                raise
        except (errors.LockNotAvailable, PoolTimeout) as e:
            raise Busy from e
        time.sleep(GOES_AGAIN_S)


def lock(conn, cameras) -> None:
    """These cameras, for the transaction: the one door to their locks, the accounts' first."""
    accounts_stay(conn)
    conn.execute("SELECT pg_advisory_xact_lock(hashtext(c)) FROM unnest(%s::text[]) c",
                 (sorted(set(cameras)),))  # fmt: skip


def lock_family(conn, uuids, cameras=()) -> None:
    """The cameras of these rows and of the copies a merge made of them (lacarte.api.merging),
    and these `cameras`, all at once: one more locked after the others would break the common
    order (two gestures, each waiting for the other's). A merge meanwhile may have made one
    more: they are let go of (the savepoint undone) and asked for again."""
    held = set(cameras)
    while True:
        with conn.transaction() as savepoint:
            lock(conn, held)
            now = {c for (c,) in conn.execute(
                "SELECT DISTINCT camera_id FROM contributions WHERE uuid = ANY(%s::uuid[])",
                (sorted({*uuids, *merging.families(conn, uuids)}),))}  # fmt: skip
            if now <= held:
                return
            held |= now
            raise Rollback(savepoint)


def refresh(conn, rows: list[tuple]) -> None:
    """The living layer's field again for the cameras of (uuid, camera, kind) rows whose kind
    draws it, or may remove the camera (a `verify`: a granted deletion undone or restored)."""
    state.store_fields(conn, {c for _, c, k in rows if k in (*state.GEOMETRY_KINDS, "verify")})


def events(conn, uuids: list[str], action: str, by_team: bool, why: str | None) -> None:
    """`why`: an undo's reason; of a « rétablir », `merge` alone, for a merge undone."""
    conn.execute("INSERT INTO contribution_events (uuid, action, by_team, why)"
                 " SELECT u, %s, %s, %s FROM unnest(%s::uuid[]) u",
                 (action, by_team, why, list(uuids)))  # fmt: skip


# On `contributions c`. A name someone wrote (a row of the team's gives a drawn one); a row
# undone that the team has to decide on (game.HELD_WAITING, game.WAITS_AGAIN); its author's
# to publish again: the last word on it her own undo, not the team's (its camera may have been
# merged before it: taken_back()).
WRITTEN = "c.kind = 'name' AND NOT c.payload ? 'team'"
WAITS = f"({game.HELD_WAITING}) OR ({game.WAITS_AGAIN})"
# A request the team has to decide on, but a name: pending, or put back.
OPEN = game.OPEN
OWN_WORD = (
    "c.undone_why IN ('author', 'merge') AND coalesce((SELECT e.why = 'author' FROM"
    " contribution_events e WHERE e.uuid = c.uuid ORDER BY e.seq DESC LIMIT 1),"
    " c.undone_why = 'author')"
)
REQUEST = "(c.kind = 'verify' AND c.answer = 'not_found')"
# The last word on it a merge's: nobody took back what it says.
MERGED = (
    "c.status = 'undone' AND (SELECT e.action = 'undo' AND e.why = 'merge' FROM"
    " contribution_events e WHERE e.uuid = c.uuid ORDER BY e.seq DESC LIMIT 1)"
)


def taken_back(conn, uuids: list[str]) -> set[str]:
    """Those of these rows their own author undid, the last word on them — said of the
    information, on whichever camera a merge had taken it to."""
    families = merging.families(conn, uuids)
    return {u for u in uuids if u in families and merging.word(families[u]) == "author"} | {
        u for (u,) in conn.execute(
            "SELECT c.uuid::text FROM contributions c WHERE c.uuid = ANY(%s::uuid[])"
            f" AND c.status = 'undone' AND {OWN_WORD}",
            (sorted(set(uuids) - set(families)),))}  # fmt: skip


def waits(conn, author_id: str, uid: str) -> bool:
    """Whether this row of the author's is undone and yet the team's to decide on (WAITS),
    its camera locked: nothing decides it before she takes it back."""
    row = conn.execute("SELECT camera_id FROM contributions WHERE uuid = %s AND author_id = %s",
                       (uid, author_id)).fetchone()  # fmt: skip
    if row is None:
        return False
    lock(conn, [row[0]])
    return conn.execute(f"SELECT {WAITS} FROM contributions c WHERE c.uuid = %s",
                        (uid,)).fetchone()[0]  # fmt: skip


def settled(conn, uuids: list[str]) -> set[str]:
    """Those of these rows that ask to delete a camera no longer on the map: the team's from then
    on, granted or not, so that what who asked is answered does not say how it left
    (lacarte.api.hidden)."""
    asked = dict(conn.execute(
        f"SELECT c.uuid::text, c.camera_id FROM contributions c WHERE c.uuid = ANY(%s::uuid[])"
        f" AND {REQUEST}", (sorted(uuids),)).fetchall())  # fmt: skip
    there = hidden.told(conn, asked.values()) if asked else set()
    return {u for u, cam in asked.items() if cam not in there}


def undone_by_author(conn, author_id: str, uid: str) -> bool:
    """Whether this row of the author's, of no send, was last undone by her own gesture."""
    row = conn.execute(
        "SELECT c.status = 'undone' AND coalesce((SELECT e.action = 'undo' AND e.why = 'author'"
        " FROM contribution_events e WHERE e.uuid = c.uuid ORDER BY e.seq DESC LIMIT 1), false)"
        " FROM contributions c WHERE c.uuid = %s AND c.author_id = %s AND c.batch IS NULL",
        (uid, author_id)).fetchone()  # fmt: skip
    return row is not None and row[0]


def undo(conn, actor_id: str, uuids: list[str], why: str) -> dict[str, str]:
    """Published changes undone: by their author (`why` author: her own rows only) or by the
    team (UNDO_WHY: any row). uuid -> camera of those undone (others are left). What waits
    for the team (a held name, a request put back) its author may take back too: it is
    undone already, her event takes it out of « à trancher ». Not a deletion request granted, nor
    any of a camera off the map (settled): that one is the team's. So with what a merge took to
    another camera, or left behind: hers to take back by the number she sent, there and for
    good (the merge undone does not publish it again)."""
    own = f" AND c.author_id = %s AND NOT {REQUEST}" if why == "author" else ""
    asked = sorted(uuids)
    if own:
        lock_family(conn, asked)
        asked = sorted({*asked} - settled(conn, asked))
        uuids = {*asked, *merging.families(conn, asked)}
    rows = conn.execute(
        "SELECT c.uuid::text, c.camera_id, c.kind FROM contributions c"
        f" WHERE c.uuid = ANY(%s::uuid[]) AND c.status = 'published'{own}",
        (sorted(uuids), *([actor_id] if own else [])),
    ).fetchall()
    lock(conn, (c for _, c, _ in rows))
    done = [r[0] for r in conn.execute(
        "UPDATE contributions SET status = 'undone', undone_on = current_date,"
        " undone_by_id = %s, undone_why = %s"
        " WHERE uuid = ANY(%s::uuid[]) AND status = 'published' RETURNING uuid::text",
        (actor_id, why, [r[0] for r in rows]))]  # fmt: skip
    if own:
        taken = conn.execute(
            "SELECT c.uuid::text, c.camera_id, c.kind FROM contributions c WHERE c.uuid ="
            f" ANY(%s::uuid[]) AND c.author_id = %s AND ({WAITS})",
            (sorted(uuids), actor_id)).fetchall()  # fmt: skip
        gone = conn.execute(
            "SELECT c.uuid::text, c.camera_id, c.kind FROM contributions c WHERE c.uuid ="
            f" ANY(%s::uuid[]) AND c.author_id = %s AND {MERGED}",
            (asked, actor_id),
        ).fetchall()
        families = merging.families(conn, asked)  # as they are now, its copy undone
        taken += [r for r in gone if r[0] not in families
                  or merging.word(families[r[0]]) == merging.WHY]  # fmt: skip
        rows += taken
        done += [r[0] for r in taken]
    events(conn, done, "undo", why != "author", why)
    refresh(conn, [r for r in rows if r[0] in done])
    return {u: c for u, c, _ in rows if u in done}


def restore(conn, actor_id: str, uuids: list[str], by_team: bool, decided: bool = False,
            why: str | None = None) -> dict[str, str]:  # fmt: skip
    """Undone changes published again (their day and number unchanged): by the team, any but
    a written name (`decided`: « laisser », game.decide_held, or a text in force already
    through another line, lacarte.api.moves); by their author, only what she undid herself, no
    deletion request (granted by the team alone: she may ask again) and no name the team
    refused or has to decide on (written.holds). uuid -> camera of
    those restored. An add the team puts back comes without the name written with it: held
    beside it, waiting (hold_names) — but `why` merge: a merge undone, as it was before it.
    The one door from undone to published."""
    guard = " AND c.author_id = %s" if not by_team else "" if decided else f" AND NOT ({WRITTEN})"
    if not by_team:
        lock_family(conn, uuids)
        uuids = taken_back(conn, uuids)
    rows = conn.execute(
        "SELECT c.uuid::text, c.camera_id, c.kind, c.answer FROM contributions c"
        f" WHERE c.uuid = ANY(%s::uuid[]) AND c.status = 'undone'{guard}",
        (sorted(uuids), *([] if by_team else [actor_id])),
    ).fetchall()
    lock(conn, (r[1] for r in rows))
    if not by_team:
        texts = written.of_many(conn, [c for _, c, k, _ in rows if k == "name"])
        rows = [r for r in rows if not state.removal(r[2], r[3])
                and (r[2] != "name" or not texts[r[1]].holds(r[3]))]  # fmt: skip
    rows = [r[:3] for r in rows]
    if not by_team:
        rows = where_it_belongs(conn, rows)
    elif why is None:
        hold_names(conn, actor_id, [u for u, _, k in rows if k == "add"])
    done = [r[0] for r in conn.execute(
        "UPDATE contributions SET status = 'published', undone_on = NULL,"
        " undone_by_id = NULL, undone_why = NULL"
        " WHERE uuid = ANY(%s::uuid[]) AND status = 'undone' RETURNING uuid::text",
        ([r[0] for r in rows],))]  # fmt: skip
    events(conn, done, "restore", by_team, why)
    if not by_team:
        hidden.hold(conn, [c for u, c, k in rows if k == "add" and u in done])
    refresh(conn, [r for r in rows if r[0] in done])
    return {u: c for u, c, _ in rows if u in done}


def where_it_belongs(conn, rows: list[tuple]) -> list[tuple]:
    """These rows, each a merge copied or that is a copy (lacarte.api.merging) as the one of
    them to publish now, once; none for one published already elsewhere. The team's own
    gestures do the same, and undo that other one (lacarte.api.moves). Their cameras are
    locked already (lock_family)."""
    families = merging.families(conn, [r[0] for r in rows])
    if not families:
        return rows
    there = merging.standing(conn, [m.camera for ms in families.values() for m in ms])
    out = {}
    for uid, cam, kind in rows:
        family = families.get(uid)
        if family is None:
            out[uid] = (uid, cam, kind)
        elif merging.living(family) is None:
            to = merging.place(uid, family, there.__contains__)
            out.setdefault(family[0].uuid, (to.uuid, to.camera, kind))
    return list(out.values())


def hold_names(conn, reviewer_id: str, adds: list[str], refused: bool = False) -> list[str]:
    """The names these adds bear in their own payload, held beside them from now on (a
    `name` row each, waiting for the team): their uuids. That of an add whose author's
    account is gone is taken off for good (game.cover_added_name): none to return. One in
    force through another line is left to it, but to be `refused`."""
    held = []
    rows = conn.execute(
        f"SELECT c.uuid::text, c.camera_id, c.author_id, {written.ADD_NAME}, c.build_id, c.day,"
        " ST_X(c.geom), ST_Y(c.geom) FROM contributions c WHERE c.uuid = ANY(%s::uuid[])"
        f" AND {written.ADD_NAME} IS NOT NULL ORDER BY c.uuid", (adds,)
    ).fetchall()  # fmt: skip
    # A camera has one add: holding one's name changes no other's.
    texts = {} if refused else written.of_many(conn, [r[1] for r in rows])
    for uid, cam, author, name, build, day, x, y in rows:
        if not refused and texts[cam].public(name, but=uid):
            continue
        if author is None:
            game.cover_added_name(conn, reviewer_id, uid, cam, build, x, y)
        else:
            held.append(game.hold_added_name(conn, uid, cam, author, name, build, day, x, y))
    return held


def wait(conn, actor_id: str, uuids: list[str]) -> list[str]:
    """Back in « à trancher », to be decided again: a refused row pending again, an undone one
    held by no one (an event: written.LAST_WAITS; it stays undone, a row once published is
    never pending again), and a published name whose text the team refused here (in force
    through nothing: undone from now on). What waits already, or is in force, is left, and
    what « à trancher » has no place for (game.DECIDED_ON). Their uuids."""
    rows = conn.execute(
        f"SELECT c.uuid::text, c.camera_id, c.status, c.answer FROM contributions c"
        f" WHERE c.uuid = ANY(%s::uuid[]) AND {game.DECIDED_ON} AND (c.status = 'rejected'"
        f" OR (c.status = 'published' AND {WRITTEN})"
        f" OR (c.status = 'undone' AND NOT ({WAITS})))", (sorted(uuids),)).fetchall()  # fmt: skip
    lock(conn, (r[1] for r in rows))
    texts = written.of_many(conn, [c for _, c, st, _ in rows if st == "published"])
    refused = [r[0] for r in conn.execute(
        "UPDATE contributions SET status = 'pending', decided_by_id = NULL, decided_on = NULL"
        " WHERE uuid = ANY(%s::uuid[]) AND status = 'rejected' RETURNING uuid::text",
        ([r[0] for r in rows if r[2] == "rejected"],))]  # fmt: skip
    masked = [r[0] for r in conn.execute(
        "UPDATE contributions SET status = 'undone', undone_on = current_date,"
        " undone_by_id = %s, undone_why = 'alert'"
        " WHERE uuid = ANY(%s::uuid[]) AND status = 'published' RETURNING uuid::text",
        (actor_id, [u for u, c, st, text in rows
                    if st == "published" and texts[c].refused(text)]))]  # fmt: skip
    undone = [*masked, *(r[0] for r in rows if r[2] == "undone")]
    events(conn, undone, "undo", False, "alert")
    return sorted([*refused, *undone])


def decide_pending(conn, reviewer_id: str, rows: list[tuple], to: str) -> list[str]:
    """Pending rows published (`published`: they appear at once, published_on that day) or
    refused (`rejected`) by a reviewer; their decider and day kept. Those put back to
    decide after a decision was undone (wait): published again, or left undone, an undo of
    the team's their last event."""
    lock(conn, (c for _, c, _ in rows))
    done = [r[0] for r in conn.execute(
        "UPDATE contributions SET status = %s, decided_by_id = %s, decided_on = %s"
        " WHERE uuid = ANY(%s::uuid[]) AND status = 'pending' RETURNING uuid::text",
        (to, reviewer_id, date.today(), [r[0] for r in rows]))]  # fmt: skip
    if to == "published":
        refresh(conn, [r for r in rows if r[0] in done])
    again = [u for (u,) in conn.execute(
        "SELECT c.uuid::text FROM contributions c WHERE c.uuid = ANY(%s::uuid[])"
        f" AND {game.WAITS_AGAIN}", ([r[0] for r in rows],))]  # fmt: skip
    if to == "published":
        again = list(restore(conn, reviewer_id, again, by_team=True))
    else:
        events(conn, again, "undo", True, "team")
    return sorted([*done, *again])


def removal_signals(conn, camera_id: str) -> list[tuple]:
    return conn.execute(
        "SELECT c.uuid::text, c.camera_id, c.kind FROM contributions c WHERE c.camera_id = %s"
        f" AND {OPEN} AND c.kind = 'verify' AND c.answer = 'not_found'",
        (camera_id,)).fetchall()  # fmt: skip


def decide_removal(conn, reviewer_id: str, camera_id: str, remove: bool) -> list[str]:
    """The camera's pending deletion signals together: published (the camera leaves the
    living layer) or refused (it is kept)."""
    rows = removal_signals(conn, camera_id)
    done = decide_pending(conn, reviewer_id, rows, "published" if remove else "rejected")
    if remove and done:
        state.store_field(conn, camera_id)
    return done


# --- routes --------------------------------------------------------------------------------


class UuidIn(BaseModel):
    uuid: str = Field(max_length=36)


class RemovalIn(BaseModel):
    camera: str = Field(max_length=32)
    decision: Literal["remove", "keep"]


class UuidsIn(BaseModel):
    uuids: list[str] = Field(min_length=1, max_length=500)


class TeamUndoIn(UuidsIn):
    why: Literal[UNDO_WHY] = "team"


def install(api: ModuleType) -> None:
    """The lifecycle's routes on the API's app (lacarte.api.app calls this at its end)."""
    from lacarte.api import moves, suivi  # they import this module

    r = api.app
    api.CLOSED_ROUTES |= {("POST", "/api/contributions/undo"),
                          ("POST", "/api/contributions/restore")}  # fmt: skip

    def sent(conn, uid: str, who: str) -> list[str]:
        """The author's rows a uuid names: a contribution, or a « Modifier » send's id (all
        its pieces: undone or published again together). 404 for another author's."""
        rows = conn.execute(
            "SELECT uuid::text, author_id::text FROM contributions WHERE uuid = %s OR batch = %s",
            (uid, uid)).fetchall()  # fmt: skip
        if not rows or any(a != who for _, a in rows):
            api.fail(404, "unknown_contribution")
        return [u for u, _ in rows]

    def by_her_number(conn, uuids: list[str], done) -> list[str]:
        """Those she named that were done, or a copy a merge made of them: never the copy's own
        number, which would say her camera was merged into another."""
        families = merging.families(conn, uuids)
        return sorted(u for u in uuids
                      if {u, *(m.uuid for m in families.get(u, ()))} & set(done))  # fmt: skip

    def author_rate(who) -> None:
        lim = participation.rules()["limits"]["writes_per_minute"]
        if not api.limits.allow(who.id, "withdraw", lim):
            api.fail(429, "rate")

    @r.post("/api/contributions/undo")
    def author_undo(body: UuidIn, who: Annotated[object, Depends(api.author)]):
        """« Annuler » after a send, any time: the author's own published change (or her
        whole send) undone, in the camera's history as her undo. Idempotent: what is undone
        already stays; 409 not_published when nothing of it is published or undone."""
        uid = api.v4(body.uuid)
        author_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            uuids = sent(conn, uid, who.id)
            done = undo(conn, who.id, uuids, "author")
            undone = [u for (u,) in conn.execute(
                "SELECT c.uuid::text FROM contributions c WHERE c.uuid = ANY(%s::uuid[])"
                f" AND c.status = 'undone' AND NOT ({WAITS})", (uuids,))]  # fmt: skip
            if not undone:
                api.fail(409, "not_published")
            told = by_her_number(conn, uuids, done)
        return {"uuid": uid, "undone": told, "status": "undone"}

    @r.post("/api/contributions/restore")
    def author_restore(body: UuidIn, who: Annotated[object, Depends(api.author)]):
        """The author publishes again what she undid herself (not what the team undid: 409
        not_undone_by_you)."""
        uid = api.v4(body.uuid)
        author_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            uuids = sent(conn, uid, who.id)
            done = restore(conn, who.id, uuids, by_team=False)
            if not done:
                api.fail(409, "not_undone_by_you")
            told = by_her_number(conn, uuids, done)
        return {"uuid": uid, "restored": told, "status": "published"}

    @r.post("/api/review/suivi/removal")
    def team_removal(body: RemovalIn, who: Annotated[object, Depends(api.staff)]):
        """A camera's deletion requests, together: the camera removed from the map (`remove`)
        or kept (`keep`). One line of the journal, reversible. 409 no_request when none
        waits."""
        api.review_rate(who)
        remove = body.decision == "remove"
        with api.pool.connection() as conn, conn.transaction():
            lock(conn, [body.camera])
            done = decide_removal(conn, who.id, body.camera, remove)
            if not done:
                api.fail(409, "no_request")
            # All asked for as wrong or a duplicate, none said gone: the line says so.
            wrong = conn.execute(
                "SELECT bool_and(coalesce(payload->>'request' = 'remove', false))"
                " FROM contributions WHERE uuid = ANY(%s::uuid[])",
                (done,)).fetchone()[0]  # fmt: skip
            line = api.journal(conn, who, "removal", detail={
                "camera": body.camera, "decision": body.decision, "lines": done,
                **({"why": "wrong"} if wrong else {})})  # fmt: skip
        return {"camera": body.camera, "decision": body.decision, "decided": done,
                "gesture": f"t{line}"}  # fmt: skip

    @r.post("/api/review/suivi/undo")
    def team_undo(body: TeamUndoIn, request: Request,
                  who: Annotated[object, Depends(api.staff)]):  # fmt: skip
        """Published changes undone by the team (`why`: team, account_sweep, alert); over
        suivi.PROVED_OVER, the password for it."""
        ids = sorted({api.v4(u) for u in body.uuids})
        api.review_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            suivi.many(api, request, who, [u for (u,) in conn.execute(
                "SELECT uuid::text FROM contributions WHERE uuid = ANY(%s::uuid[])"
                " AND status = 'published'", (ids,))])  # fmt: skip
            done = undo(conn, who.id, ids, body.why)
            if not done:
                api.fail(409, "not_published")
            api.journal_decisions(conn, who, "revert", dict.fromkeys(done, "published"), "undone")
            still = suivi.still_removed(conn, done)
        return {"undone": sorted(done), "still_removed": still}

    @r.post("/api/review/suivi/restore")
    def team_restore(body: UuidsIn, request: Request,
                     who: Annotated[object, Depends(api.staff)]):  # fmt: skip
        """Undone changes published again by the team (« rétablir »); a written name, one an
        add bears included, waits for a decision instead (`waiting`: how many items to
        decide), unless it is in force already through another line. What its author undid
        herself is hers to put back: left. 409 not_undone when nothing is left, for what
        waits for a decision too."""
        ids = sorted({api.v4(u) for u in body.uuids})
        api.review_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            suivi.may_restore(conn, api, request, who, ids)
            done = moves.do(conn, who.id, [("restore", ids)])
            if not done.effect["n"]:
                api.fail(409, "not_undone")
            suivi.put_back_lines(conn, api, who, ids, done)
        return {"restored": done.restored, "waiting": done.to_decide}
