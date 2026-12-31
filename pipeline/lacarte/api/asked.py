"""« toujours là ? » (rules/game.yaml `asked_again`): whether a camera's question is put.

After an add, a change or a confirmation, OpenStreetMap's last edit included, it is put to nobody
for `asked_again.days` days: it has just been answered.

What it says of a camera is public already (its history's days, anonymous or not) and never whose
change it was: the same for a private account's, a public one's and one deleted since. `asked` is
the answer (GET /api/camera `still`), `recent` the cameras whose question is not put, for the
lists of what there is to do."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Literal

from lacarte.api import state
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


def asked(conn, camera_id: str) -> Literal["still"] | None:
    """What is asked of the camera, whoever reads: « toujours là ? », or nothing."""
    return None if recent(conn, [camera_id]) else "still"
