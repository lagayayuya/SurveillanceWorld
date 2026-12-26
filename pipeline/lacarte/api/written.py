"""The names people wrote on a camera, and the one question every door and every public answer
asks of them: is this text refused here? (DECISIONS 2026-12-26: the team refuses a name on a
camera, not a row.)

A text is refused on a camera from the moment the team refuses, withdraws or takes it up to
decide, whatever row bore it (a rename, a name given with an add, an earlier or a later one,
its author's or anyone's, an account since deleted), and until « laisser » on that text. Case,
accents and signs aside (key()). While it is:
- it is the camera's name through no row, even one still published (lacarte.api.state);
- no public answer writes it, « avant » included (state.Names, on the camera and the areas);
- sent again by anyone it waits, and its author cannot publish it again (Written.holds, asked
  by post_contribution and lifecycle.restore).

The verdict is read, never stored: the last word of the team's on the text
(contribution_events, whose `seq` orders every row's). Its author's own gestures say nothing
of it, nor does a name held on receipt before any decision (it only waits: else anyone could
hide a name in force by sending it again). Nor does a merge (lacarte.api.merging), done or
undone: it says that a camera is another one, nothing of what was written on it.

The rows, on `contributions c`:
- a `name`: a rename, or the name given with an add once taken out of it (payload.origin add);
- an `add` with `payload.name`: its own words, fixed as it is received; it says them itself
  until a row beside it does (ADD_NAME). The team undoing it withdraws the name it came with;
- a `name` with `payload.team`: the drawn name put over an add's whose author's account is
  gone (game.cover_added_name): nobody's words, it stands for the refusal of the add's."""

from collections import defaultdict
from dataclasses import dataclass

from lacarte_jeu import names as jeu_names

# The name written with an add: its own until the team takes it up, a `name` row beside the
# add from then on (lacarte.api.game.hold_added_name), refused, waiting or kept, or the drawn
# name put over it (before 2026-12-23, over any refused one).
ADD_NAME = (
    "CASE WHEN c.kind = 'add' AND NOT EXISTS (SELECT FROM contributions n"
    " WHERE n.camera_id = c.camera_id AND n.target = c.uuid AND n.kind = 'name'"
    " AND (n.payload->>'origin' = 'add' OR n.payload ? 'team')) THEN c.payload->>'name' END"
)
# The changes of a camera in the order they apply: its add, the name written with it
# (whenever the team kept it), then the rest as published.
APPLIED = "c.kind <> 'add', coalesce(c.payload->>'origin', '') <> 'add', c.published_seq"
# A row the team has to decide on again (lacarte.api.lifecycle.wait): undone, and its last
# event 029's « held by no one » (an undo, why `alert`, not the team's), which nothing else
# writes; NULL without any event. The database keeps a row once published from going back to
# `pending`, and an event is never erased: the state is its last one.
LAST_WAITS = (
    "(SELECT e.action = 'undo' AND NOT e.by_team AND e.why = 'alert' FROM contribution_events e"
    " WHERE e.uuid = c.uuid ORDER BY e.seq DESC LIMIT 1)"
)
# A name waiting: received held, nothing decided, or put back to decide.
WAITING = f"c.kind = 'name' AND c.status = 'undone' AND coalesce({LAST_WAITS}, c.payload ? 'held')"
# A row that bears a text, or stands for one refused.
BEARS = "(c.kind = 'name' OR (c.kind = 'add' AND c.payload ? 'name'))"
STANDING = ("published", "validated", "applied", "superseded")  # in force, or once accepted

ROWS_SQL = f"""
SELECT c.camera_id, c.uuid::text, c.kind, c.status,
       CASE WHEN c.kind = 'add' THEN c.payload->>'name'
            WHEN c.payload ? 'team' THEN (SELECT a.payload->>'name' FROM contributions a
                                          WHERE a.uuid = c.target)
            ELSE c.answer END,
       CASE WHEN c.kind = 'add' THEN ({ADD_NAME}) IS NOT NULL ELSE NOT c.payload ? 'team' END,
       {WAITING}, c.kind = 'name' AND c.payload ? 'team',
       w.seq, w.action = 'undo'
FROM contributions c LEFT JOIN LATERAL (
  SELECT e.seq, e.action FROM contribution_events e WHERE e.uuid = c.uuid
    AND (e.by_team OR (e.action = 'undo' AND e.why = 'alert'))
    AND (c.kind = 'name' OR e.action = 'undo') AND e.why IS DISTINCT FROM 'merge'
  ORDER BY e.seq DESC LIMIT 1) w ON true
WHERE c.camera_id = ANY(%s) AND {BEARS}
ORDER BY c.camera_id, {APPLIED}, c.uuid
"""


def key(text: str) -> str:
    """What a text is compared by: its letters and digits, case and accents aside; one of
    signs only, itself."""
    return "".join(ch for ch in jeu_names.fold(text) if ch.isalnum()) or text


@dataclass(frozen=True)
class Line:
    """A row that says a written name itself."""

    uuid: str
    kind: str  # name or add
    status: str
    text: str
    waits: bool

    @property
    def stands(self) -> bool:
        return self.status in STANDING


class Written:
    """The written names of one camera (ROWS_SQL's rows, in the order they apply)."""

    def __init__(self, rows=()) -> None:
        self.lines: list[Line] = []
        words: dict[str, tuple[int, bool]] = {}
        for uid, kind, status, text, says, waits, cover, seq, undone in rows:
            if text is None:
                continue
            if says:
                self.lines.append(Line(uid, kind, status, text, waits))
            if seq is None and not cover:
                continue
            word = (0, True) if seq is None else (seq, undone)
            words[key(text)] = max(words.get(key(text), word), word)
        self._refused = {k: seq for k, (seq, no) in words.items() if no}

    def refused(self, text: str, since: int = -1) -> bool:
        """Whether the team refused this text on this camera, « laisser » not said since;
        `since` an event (contribution_events.seq), after it only."""
        return self._refused.get(key(text), -1) > since

    def of(self, text: str) -> list[Line]:
        """The lines that say this text: in force, or waiting to be."""
        return [ln for ln in self.lines if (ln.stands or ln.waits) and key(ln.text) == key(text)]

    def waiting(self, text: str) -> list[Line]:
        return [ln for ln in self.of(text) if ln.waits]

    def public(self, text: str, but: str | None = None) -> bool:
        """Whether a line in force (another than `but`) says it, and the team did not refuse
        it."""
        return not self.refused(text) and any(
            ln.stands and ln.uuid != but for ln in self.of(text))  # fmt: skip

    def holds(self, text: str) -> bool:
        """Whether this text, sent or published again, waits for the team: refused, or being
        decided on and in force through no one."""
        return self.refused(text) or (bool(self.waiting(text)) and not self.public(text))

    @property
    def shown(self) -> set[str]:
        """The texts public answers may write, as written."""
        return {ln.text for ln in self.lines if ln.stands and not self.refused(ln.text)}


def of_many(conn, camera_ids) -> dict[str, Written]:
    """camera id -> its written names; a camera without one: an empty Written."""
    rows = defaultdict(list)
    ids = sorted(set(camera_ids))
    if ids:
        for cam, *r in conn.execute(ROWS_SQL, (ids,)):
            rows[cam].append(r)
    return defaultdict(Written, {cam: Written(rs) for cam, rs in rows.items()})


def of(conn, camera_id: str) -> Written:
    return of_many(conn, [camera_id])[camera_id]
