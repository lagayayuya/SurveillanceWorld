"""« toujours là ? » (rules/game.yaml `asked_again`): whether a camera's question is put.

After an add, a change or a confirmation, OpenStreetMap's last edit included, it is put to nobody
for `asked_again.days` days: it has just been answered. While the points of an add or of a change
wait (`pending.days` at most), it is put again, to the other accounts alone, as « vous la voyez
aussi ? »: the same gesture confirms them. Who added the camera is not asked.

What it says of a camera is public already (its history's days, anonymous or not) and never whose
change waits: the same for a private account's, a public one's and one deleted since, whose points
would have waited as long (else a deleted account could be told from a private one). `asked` is one
reader's answer (GET /api/camera `still`), `recent` the cameras whose question is not put, for the
lists of what there is to do."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Literal

from lacarte.api import state  # isort: skip (first: it imports score itself, through game)
from lacarte.api import score as scoring
from lacarte_jeu import rules

# The changes a camera's public history tells, but for what was undone or refused.
_, TOLD = state.HISTORY_SQL.split("WHERE c.camera_id = %s")
CHANGED_SQL = f"""
SELECT DISTINCT c.camera_id
FROM contributions c LEFT JOIN accounts a ON a.id = c.author_id
WHERE (%(cams)s::text[] IS NULL OR c.camera_id = ANY(%(cams)s))
  AND c.status NOT IN ('undone', 'rejected') AND coalesce(c.published_on, c.day) > %(since)s
{TOLD}"""
EDITED_SQL = "SELECT camera_id FROM cameras WHERE camera_id = ANY(%s) AND osm_timestamp::date > %s"
# Points that another account's confirmation would count, their author deleted or not: an add's, a
# change's.
WAITING_SQL = scoring.ROWS_SQL.format(
    f="AND c.camera_id = %(cam)s AND c.kind <> 'verify' AND c.status = 'published'"
    " AND c.published_on > %(since)s"
    " AND (c.author_id IS NULL OR c.author_id::text IS DISTINCT FROM %(who)s)"
    " AND NOT EXISTS (SELECT FROM accounts a WHERE a.id = c.author_id AND a.test)"
)


def days() -> int:
    return int(rules.game()["asked_again"]["days"])


def changed(conn, cams: list[str] | None = None, today: date | None = None) -> set[str]:
    """The cameras (of `cams`; None: all) added, changed or confirmed here in the last days()."""
    since = (today or date.today()) - timedelta(days=days())
    return {c for (c,) in conn.execute(CHANGED_SQL, {"cams": cams, "since": since})}


def recent(conn, cams: list[str], today: date | None = None) -> set[str]:
    """Those of `cams` whose question is not put: changed here, or edited in OpenStreetMap."""
    since = (today or date.today()) - timedelta(days=days())
    edited = {c for (c,) in conn.execute(EDITED_SQL, (cams, since))}
    return edited | changed(conn, cams, today)


def waiting(conn, camera_id: str, reader: str | None, today: date | None = None) -> bool:
    """Whether the points of someone else's add or change on this camera wait."""
    today = today or date.today()
    n = scoring.pending_days()
    args = {"cam": camera_id, "who": reader, "days": n, "since": today - timedelta(days=n)}
    rows = conn.execute(WAITING_SQL, args)
    return any(not scoring.judged(r, today).counted for r in rows)


def asked(conn, camera_id: str, reader: str | None, added: bool) -> Literal["still", "also"] | None:
    """What this reader (None: signed out) is asked of the camera: « toujours là ? », « vous la
    voyez aussi ? » or nothing. `added`: it is the one who added it."""
    if not recent(conn, [camera_id]):
        return "still"
    return "also" if not added and waiting(conn, camera_id, reader) else None
