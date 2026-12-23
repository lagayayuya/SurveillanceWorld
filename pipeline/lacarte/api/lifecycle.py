"""Surveillance Go's lifecycle (spec sections 1 and 3, migration 028): an add or a change is
published on receipt, a deletion stays a request, and the team (or the author) undoes any
change afterwards.

The mode is the API's: rules/participation.yaml `validation` (mode()), read here and nowhere
else for this — never the tiles' meta.json, which a build wrote and keeps saying what it
said. `live` (the product): published on receipt (receipt()), but a deletion signal (a
`verify` `not_found`, or the explicit request, stored as one with `payload.request =
remove`) and an opinion, which stay pending. `review` and `peer`: as before 028, everything
pending (the review, or another author's agreement, decides).

The transitions (each in the caller's transaction, the camera locked; the database's guard,
migration 028, checks them again):
- publish_pending / refuse_pending: the team on a pending row of the old queue (with its
  send, or an add with its author's answers);
- grant_removal / refuse_removal: the team on a camera's deletion signals, together;
- undo / restore: a published change undone (by its author, or by the team: why `team`,
  `account_sweep`, `alert`), and published again (by the team; by the author only what she
  undid herself). Each writes its event (contribution_events), and the living layer's field
  is stored again when it may have changed (lacarte.api.state.store_field).

Routes (install()): POST /api/contributions/undo and /restore (the author, signed in), and
the team's minimal ones under /api/review/suivi/ (pending, removal, undo, restore), guarded
as /api/review/* (a privileged session), journalled.
"""

from datetime import date, timedelta
from types import ModuleType
from typing import Annotated, Literal

from fastapi import Depends, HTTPException, Request
from pydantic import BaseModel, Field

from lacarte import participation
from lacarte.api import game, state, written

MODES = ("review", "peer", "live")
# The team's thresholds (site_thresholds, migration 028) and what a key without its row
# counts as.
THRESHOLDS = {"brake_per_day": 50, "burst_per_day": 20, "disagreement_changes": 3,
              "duplicate_m": 5}  # fmt: skip
YOUNG_DAYS = 7  # an account younger than this is braked (spec section 1, « frein »)
OPINIONS = ("agree", "disagree")
UNDO_WHY = ("team", "account_sweep", "alert")  # the team's reasons; the author's: author


def mode() -> str:
    """How a contribution is received: rules/participation.yaml `validation`."""
    m = participation.rules()["validation"]
    if m not in MODES:
        raise ValueError(f"validation: {m}")
    return m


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


def brake(conn, account_id: str) -> None:
    """« Frein »: an account younger than YOUNG_DAYS days sends at most brake_per_day
    contributions a day (site_thresholds), an account the team limited its own daily_limit;
    over it, 429 `brake` or `daily_limit`. Counted: today's received rows but opinions. An
    account from before 028 (created_on NULL) is old."""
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


def lock(conn, cameras) -> None:
    for cam in sorted(set(cameras)):
        conn.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (cam,))


def refresh(conn, rows: list[tuple]) -> None:
    """The living layer's field again for the cameras of (uuid, camera, kind) rows whose kind
    draws it, or may remove the camera (a `verify`: a granted deletion undone or restored)."""
    for cam in sorted({c for _, c, k in rows if k in (*state.GEOMETRY_KINDS, "verify")}):
        state.store_field(conn, cam)


def events(conn, uuids: list[str], action: str, by_team: bool, why: str | None) -> None:
    for uid in uuids:
        conn.execute("INSERT INTO contribution_events (uuid, action, by_team, why)"
                     " VALUES (%s, %s, %s, %s)", (uid, action, by_team, why))  # fmt: skip


# On `contributions c`. A name someone wrote (a row of the team's gives a drawn one); a row
# undone that the team has to decide on (game.HELD_WAITING, game.WAITS_AGAIN); hers to
# publish again: the last word on it her own undo, not the team's.
WRITTEN = "c.kind = 'name' AND NOT c.payload ? 'team'"
WAITS = f"({game.HELD_WAITING}) OR ({game.WAITS_AGAIN})"
# A request the team has to decide on, but a name: pending, or put back.
OPEN = game.OPEN
OWN_WORD = (
    "c.undone_why = 'author' AND coalesce((SELECT e.why = 'author'"
    " FROM contribution_events e WHERE e.uuid = c.uuid ORDER BY e.seq DESC LIMIT 1), true)"
)
HERS = f"c.undone_by_id = %s AND {OWN_WORD}"


def taken_back(conn, uuids: list[str]) -> set[str]:
    """Those of these rows their own author undid, the last word on them."""
    return {u for (u,) in conn.execute(
        "SELECT c.uuid::text FROM contributions c WHERE c.uuid = ANY(%s::uuid[])"
        f" AND c.status = 'undone' AND {OWN_WORD}", (sorted(set(uuids)),))}  # fmt: skip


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
    undone already, her event takes it out of « à regarder »."""
    own = " AND c.author_id = %s" if why == "author" else ""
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
        rows += taken
        done += [r[0] for r in taken]
    events(conn, done, "undo", why != "author", why)
    refresh(conn, [r for r in rows if r[0] in done])
    return {u: c for u, c, _ in rows if u in done}


def restore(conn, actor_id: str, uuids: list[str], by_team: bool,
            decided: bool = False) -> dict[str, str]:  # fmt: skip
    """Undone changes published again (their day and number unchanged): by the team, any but
    a written name (`decided`: « laisser », game.decide_held, or a text in force already
    through another line, lacarte.api.moves); by their author, only what she undid herself,
    and no name the team refused or has to decide on (written.holds). uuid -> camera of
    those restored. An add the team puts back comes without the name written with it: held
    beside it, waiting (hold_names). The one door from undone to published."""
    guard = f" AND {HERS}" if not by_team else "" if decided else f" AND NOT ({WRITTEN})"
    rows = conn.execute(
        "SELECT c.uuid::text, c.camera_id, c.kind, c.answer FROM contributions c"
        f" WHERE c.uuid = ANY(%s::uuid[]) AND c.status = 'undone'{guard}",
        (sorted(uuids), *([] if by_team else [actor_id])),
    ).fetchall()
    lock(conn, (r[1] for r in rows))
    if not by_team:
        texts = written.of_many(conn, [c for _, c, k, _ in rows if k == "name"])
        rows = [r for r in rows if r[2] != "name" or not texts[r[1]].holds(r[3])]
    rows = [r[:3] for r in rows]
    if by_team:
        hold_names(conn, actor_id, [u for u, _, k in rows if k == "add"])
    done = [r[0] for r in conn.execute(
        "UPDATE contributions SET status = 'published', undone_on = NULL,"
        " undone_by_id = NULL, undone_why = NULL"
        " WHERE uuid = ANY(%s::uuid[]) AND status = 'undone' RETURNING uuid::text",
        ([r[0] for r in rows],))]  # fmt: skip
    events(conn, done, "restore", by_team, None)
    refresh(conn, [r for r in rows if r[0] in done])
    return {u: c for u, c, _ in rows if u in done}


def hold_names(conn, reviewer_id: str, adds: list[str], refused: bool = False) -> list[str]:
    """The names these adds bear in their own payload, held beside them from now on (a
    `name` row each, waiting for the team): their uuids. That of an add whose author's
    account is gone is taken off for good (game.cover_added_name): none to return. One in
    force through another line is left to it, but to be `refused`."""
    held = []
    for uid, cam, author, name, build, day, x, y in conn.execute(
        f"SELECT c.uuid::text, c.camera_id, c.author_id, {written.ADD_NAME}, c.build_id, c.day,"
        " ST_X(c.geom), ST_Y(c.geom) FROM contributions c WHERE c.uuid = ANY(%s::uuid[])"
        f" AND {written.ADD_NAME} IS NOT NULL ORDER BY c.uuid", (adds,)
    ).fetchall():  # fmt: skip
        if not refused and written.of(conn, cam).public(name, but=uid):
            continue
        if author is None:
            game.cover_added_name(conn, reviewer_id, uid, cam, build, x, y)
        else:
            held.append(game.hold_added_name(conn, uid, cam, author, name, build, day, x, y))
    return held


def wait(conn, actor_id: str, uuids: list[str]) -> list[str]:
    """Back in « à regarder », to be decided again: a refused row pending again, an undone one
    held by no one (an event: written.LAST_WAITS; it stays undone, a row once published is
    never pending again), and a published name whose text the team refused here (in force
    through nothing: undone from now on). What waits already, or is in force, is left. Their
    uuids."""
    rows = conn.execute(
        f"SELECT c.uuid::text, c.camera_id, c.status, c.answer FROM contributions c"
        f" WHERE c.uuid = ANY(%s::uuid[]) AND (c.status = 'rejected'"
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


# A pending row the old queue may publish: a change (no opinion, no « je ne sais pas »), not
# a deletion signal (grant_removal decides those, per camera).
PUBLISHABLE = (
    "kind NOT IN ('agree', 'disagree')"
    " AND coalesce(answer, '') NOT IN ('unknown', 'not_visible', 'unsure')"
    " AND NOT (kind = 'verify' AND answer = 'not_found')"
)


def pending_unit(conn, uid: str) -> list[tuple]:
    """A pending row of the old queue with what goes with it: its « Modifier » send's
    pending pieces, or for an add its author's pending answers. [(uuid, camera, kind)]; []
    when it is no publishable pending row."""
    row = conn.execute(
        f"SELECT uuid::text, camera_id, kind, batch::text, author_id, ({PUBLISHABLE})"
        " FROM contributions WHERE uuid = %s AND status = 'pending'",
        (uid,)).fetchone()  # fmt: skip
    if row is None or not row[5]:
        return []
    if row[3] is not None:
        return conn.execute(
            "SELECT uuid::text, camera_id, kind FROM contributions WHERE batch = %s"
            f" AND status = 'pending' AND {PUBLISHABLE}", (row[3],)).fetchall()  # fmt: skip
    rows = [row[:3]]
    if row[2] == "add":
        rows += conn.execute(
            "SELECT uuid::text, camera_id, kind FROM contributions WHERE target = %s"
            f" AND author_id = %s AND status = 'pending' AND {PUBLISHABLE}",
            (uid, row[4])).fetchall()  # fmt: skip
    return rows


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


def decide_removal(conn, reviewer_id: str, camera_id: str, grant: bool) -> list[str]:
    """The camera's pending deletion signals together: published (the deletion granted: the
    camera is removed from the living layer) or refused (the camera kept)."""
    rows = removal_signals(conn, camera_id)
    done = decide_pending(conn, reviewer_id, rows, "published" if grant else "rejected")
    if grant and done:
        state.store_field(conn, camera_id)
    return done


# --- routes --------------------------------------------------------------------------------


class UuidIn(BaseModel):
    uuid: str = Field(max_length=36)


class PendingIn(UuidIn):
    decision: Literal["publish", "refuse"]


class RemovalIn(BaseModel):
    camera: str = Field(max_length=32)
    decision: Literal["grant", "refuse"]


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
                "SELECT uuid::text FROM contributions WHERE uuid = ANY(%s::uuid[])"
                " AND status = 'undone'", (uuids,))]  # fmt: skip
            if not undone:
                api.fail(409, "not_published")
        return {"uuid": uid, "undone": sorted(done), "status": "undone"}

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
        return {"uuid": uid, "restored": sorted(done), "status": "published"}

    def journal(conn, who, action: str, before: dict[str, str], to: str) -> None:
        api.journal_decisions(conn, who, action, before, to)

    @r.post("/api/review/suivi/pending")
    def team_pending(body: PendingIn, who: Annotated[object, Depends(api.staff)]):
        """The old queue (spec section 3): a pending row published (with its send, or an add
        with its author's answers) or refused. A deletion signal: /removal."""
        uid = api.v4(body.uuid)
        api.review_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            rows = pending_unit(conn, uid)
            if not rows:
                api.fail(409, "not_pending")
            to = "published" if body.decision == "publish" else "rejected"
            done = decide_pending(conn, who.id, rows, to)
            journal(conn, who, "publish" if to == "published" else "refuse",
                    dict.fromkeys(done, "pending"), to)  # fmt: skip
        return {"uuid": uid, "status": to, "decided": done}

    @r.post("/api/review/suivi/removal")
    def team_removal(body: RemovalIn, who: Annotated[object, Depends(api.staff)]):
        """A camera's deletion requests, together: granted (the camera leaves the living
        layer) or refused (kept). 409 no_request when none waits."""
        api.review_rate(who)
        grant = body.decision == "grant"
        with api.pool.connection() as conn, conn.transaction():
            lock(conn, [body.camera])
            done = decide_removal(conn, who.id, body.camera, grant)
            if not done:
                api.fail(409, "no_request")
            to = "published" if grant else "rejected"
            journal(conn, who, "publish" if grant else "refuse",
                    dict.fromkeys(done, "pending"), to)  # fmt: skip
        return {"camera": body.camera, "status": to, "decided": done}

    @r.post("/api/review/suivi/undo")
    def team_undo(body: TeamUndoIn, who: Annotated[object, Depends(api.staff)]):
        """Published changes undone by the team (`why`: team, account_sweep, alert)."""
        ids = sorted({api.v4(u) for u in body.uuids})
        api.review_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            done = undo(conn, who.id, ids, body.why)
            if not done:
                api.fail(409, "not_published")
            journal(conn, who, "revert", dict.fromkeys(done, "published"), "undone")
            still = suivi.still_removed(conn, done)
        return {"undone": sorted(done), "still_removed": still}

    @r.post("/api/review/suivi/restore")
    def team_restore(body: UuidsIn, request: Request,
                     who: Annotated[object, Depends(api.staff)]):  # fmt: skip
        """Undone changes published again by the team (« rétablir »); a written name, one an
        add bears included, waits for a decision instead (`waiting`: how many items to
        decide), unless it is in force already through another line. 409 not_undone, for what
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
