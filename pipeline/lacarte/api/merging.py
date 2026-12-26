"""Two cameras that are one (the team page's « doublon »): what a merge takes from the camera
that goes to the one that stays, and where an information is from then on.

The camera kept keeps its own place and every line of its own that was surveyed. The lines it
lacks (assumed, or empty) and that a published change says on the other are taken: a copy of
that change on the camera kept (`merged_from`, migration 031), its author's, with its day, its
« sur place » and its points; the change itself is undone with everything on the other camera
(why `merge`). Never its position, nor its name (a written name is published by the team's
« publier » alone, lacarte.api.written).

One information, one place: of a change and its copies one at most is published. So nothing
pays twice, and « rétablir » or « défaire », after whatever happened since, puts it back where
it belongs (place()):
- on its own camera when that one is on the map again, and its copy goes;
- on the camera kept while the other is not on the map;
- nowhere when its author or the team took it back since on the camera kept: undoing the
  merge does not publish again what someone undid (taken_back())."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date

from lacarte.api import game, state
from lacarte.api import score as scoring

WHY = "merge"
TAKEN = ("shape", "owner", "height", "direction", "tilt")  # in the order they are asked
# On `contributions c`: a copy left behind by a merge undone (or by a later merge) says
# nothing any more, in no list and no history: its change is said where it is.
SAID = "(c.merged_from IS NULL OR c.undone_why IS DISTINCT FROM 'merge')"


class Changed(Exception):
    """What the page showed of the two cameras is no longer so."""


def takes(keep: dict, drop: dict) -> list[tuple[str, str]]:
    """(line, the change that says it) for each line the camera kept lacks and a published
    change says on the other: the shape first, which decides what the others are asked for."""
    kind, out = keep["kind"], []
    for ln in TAKEN:
        here, there = keep["lines"][ln], drop["lines"][ln]
        lacks = here.get("under", here["status"]) in (state.ASSUMED, state.EMPTY)
        if lacks and there["by"] is not None and state.asked(kind, ln):
            out.append((ln, there["by"]))
            if ln == "shape":
                kind = there["value"]
    return out


COPY_SQL = """
INSERT INTO contributions (uuid, kind, camera_id, osm_type, osm_id, osm_version, osm_timestamp,
  build_id, author_id, day, on_site, answer, target, geom, payload, body_sha256, direction_deg,
  operator_name, operator_proposed, operator_choice, osm_tags, dome_count, status, prior, points,
  received_on, published_on, decided_on, decided_by_id, merged_from)
SELECT %(uuid)s, s.kind, %(camera)s, k.osm_type, k.osm_id, k.osm_version, k.osm_timestamp,
  m.build_id, s.author_id, s.day, s.on_site, s.answer,
  CASE WHEN k.osm_type IS NULL THEN (SELECT a.uuid FROM contributions a
    WHERE a.camera_id = %(camera)s AND a.kind = 'add') END,
  ST_SetSRID(ST_MakePoint(%(x)s, %(y)s), 2154), %(payload)s, 'merged:' || s.uuid, s.direction_deg,
  s.operator_name, s.operator_proposed, s.operator_choice, coalesce(k.tags, '{}'), s.dome_count,
  'published', %(prior)s, %(points)s, s.received_on, s.published_on, s.decided_on,
  s.decided_by_id, s.uuid
FROM contributions s CROSS JOIN meta m LEFT JOIN cameras k ON k.camera_id = %(camera)s
WHERE s.uuid = %(source)s
"""


def merge(conn, actor_id: str, keep: dict, drop: dict, answers: bool,
          shown: list[str] | None = None) -> dict:  # fmt: skip
    """The camera `drop` (its effective state) merged into `keep`, both locked: everything
    published on it undone, its requests refused, and with `answers` the lines `keep` lacks
    taken. `shown`: the lines the page said it would take (Changed when they are others).
    What the journal keeps: {undone, refused, carried: [{line, from, uuid}], away: those
    an earlier merge had taken, undone already}."""
    from lacarte.api import lifecycle  # it imports what this module does

    taken = takes(keep, drop) if answers else []
    if shown is not None and sorted(shown) != sorted(ln for ln, _ in taken):
        raise Changed
    cam, gone = keep["camera"], drop["camera"]
    published = [u for (u,) in conn.execute(
        "SELECT uuid::text FROM contributions WHERE camera_id = %s AND status = 'published'",
        (gone,))]  # fmt: skip
    waiting = conn.execute(
        "SELECT c.uuid::text, c.camera_id, c.kind FROM contributions c WHERE c.camera_id = %s"
        f" AND {lifecycle.OPEN} AND c.kind NOT IN ('agree', 'disagree', 'name')",
        (gone,)).fetchall()  # fmt: skip
    # Undone here since an earlier merge took them: put back meanwhile, they go to the copy.
    away = sorted(u for u, f in families(conn, [u for (u,) in conn.execute(
        "SELECT uuid::text FROM contributions WHERE camera_id = %s AND status = 'undone'",
        (gone,))]).items() if living(f) is None and any(m.uuid == u and m.camera == gone
                                                        for m in f))  # fmt: skip
    counted = scoring.counted_on(conn, [u for _, u in taken])
    undone = sorted(lifecycle.undo(conn, actor_id, published, WHY))
    refused = lifecycle.decide_pending(conn, actor_id, waiting, "rejected")
    carried = [{"line": ln, "from": uid, "uuid": copy(conn, cam, uid, counted.get(uid))}
               for ln, uid in taken]  # fmt: skip
    if carried:
        state.store_field(conn, cam)
    return {"undone": undone, "refused": refused, "carried": carried,
            **({"away": away} if away else {})}  # fmt: skip


def copy(conn, camera_id: str, uid: str, counted: date | None) -> str:
    """The change `uid` says on `camera_id` from now on. Its points: what it earned, but the
    lines its author was paid for there already; counted since the day they were."""
    st = state.effective(conn, camera_id)
    kind, author, points, split, source = conn.execute(
        "SELECT kind, author_id::text, points, payload->'game', coalesce(merged_from, uuid)::text"
        " FROM contributions WHERE uuid = %s", (uid,)).fetchone()  # fmt: skip
    if points is not None and author is not None:
        paid = game.paid_lines(conn, author, camera_id)
        lines = {k: v for k, v in ((split or {}).get("lines") or {}).items() if k not in paid}
        split, points = {**(split or {}), "lines": lines}, sum(lines.values())
    payload = {"merged": {"from": uid, **({"counted": counted.isoformat()} if counted else {})},
               **({"game": split} if split else {})}  # fmt: skip
    x, y = st["lines"]["position"]["value"]
    new = game.new_uuid()
    conn.execute(COPY_SQL, {
        "uuid": new, "camera": camera_id, "source": source, "x": x, "y": y,
        "payload": json.dumps(payload), "points": points,
        "prior": json.dumps(state.prior(st, kind)),
    })  # fmt: skip
    return new


# --- one information, one place --------------------------------------------------------------


@dataclass(frozen=True)
class Member:
    """A change, or one of its copies."""

    uuid: str
    camera: str
    source: bool
    status: str
    seq: int
    word: int  # its last undo or « rétablir » (contribution_events)
    why: str | None  # that one's reason; None for a « rétablir », `merge` for a merge undone


FAMILY_SQL = """
SELECT coalesce(c.merged_from, c.uuid)::text, c.uuid::text, c.camera_id, c.merged_from IS NULL,
       c.status, coalesce(c.published_seq, 0), coalesce(e.seq, 0), e.why
FROM contributions c LEFT JOIN LATERAL (SELECT seq, why FROM contribution_events
  WHERE uuid = c.uuid ORDER BY seq DESC LIMIT 1) e ON true
WHERE coalesce(c.merged_from, c.uuid) IN (
  SELECT DISTINCT merged_from FROM contributions WHERE merged_from IS NOT NULL
    AND (uuid = ANY(%(uuids)s::uuid[]) OR merged_from = ANY(%(uuids)s::uuid[])))
ORDER BY 1, c.published_seq
"""


def standing(conn, camera_ids) -> set[str]:
    """Those of these cameras that are there: in the served build, or with a published add."""
    ids = sorted(set(camera_ids))
    return {c for (c,) in conn.execute(
        "SELECT camera_id FROM cameras WHERE camera_id = ANY(%(ids)s) UNION SELECT camera_id"
        " FROM contributions WHERE kind = 'add' AND status = 'published'"
        " AND camera_id = ANY(%(ids)s)", {"ids": ids})}  # fmt: skip


def families(conn, uuids) -> dict[str, list[Member]]:
    """uuid -> the change and its copies, for those of these that have any."""
    by: dict[str, list[Member]] = {}
    for source, *m in conn.execute(FAMILY_SQL, {"uuids": sorted(set(uuids))}):
        by.setdefault(source, []).append(Member(*m))
    return {m.uuid: ms for ms in by.values() for m in ms}


def living(family: list[Member]) -> Member | None:
    return next((m for m in family if m.status == "published"), None)


def word(family: list[Member]) -> str | None:
    """Why this information is nowhere now, whichever camera it was undone on: the reason of
    the last undo; None while it is published."""
    last = max(family, key=lambda m: m.word)
    return None if living(family) is not None or not last.word else last.why


def taken_back(family: list[Member]) -> bool:
    """Whether someone took this information back where it was: its last word is an undo that
    is no merge's."""
    return word(family) not in (None, WHY)


def place(uid: str, family: list[Member], on_map) -> Member:
    """Of a change and its copies, the one to publish when `uid` is published again:
    `on_map(camera)`, whether that camera is there once the gesture is made."""
    source = next(m for m in family if m.source)
    if on_map(source.camera):
        return source
    asked = next(m for m in family if m.uuid == uid)
    if on_map(asked.camera):
        return asked
    there = [m for m in family if on_map(m.camera)]
    return max(there, key=lambda m: m.seq) if there else asked
