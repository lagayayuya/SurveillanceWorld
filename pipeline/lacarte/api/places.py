"""Where a camera stands, as the site writes it: its commune, its street.

A camera of the served build has both (`cameras`, the build's). One it does not have — an add
no build has applied, or a camera that left the build — has its commune by its outline
(lacarte.api.gametables), and the street of a camera of the build only when one stands close
enough to be in the same street, in that commune (rules/participation.yaml
review.add_street_within_m). Naming both by the nearest camera, however far, put a village's
first camera on a motorway 12 km away.

The one rule for the team's screens (lacarte.api.app.labels, lacarte.api.suivi) and the old
scale's count of communes (lacarte.api.leaderboard); `communes` alone is the game's
(lacarte.api.score)."""

from __future__ import annotations

from typing import NamedTuple

from lacarte import participation
from lacarte.api import gametables


class Place(NamedTuple):
    street: str | None
    commune: str | None


def communes(conn, tabs: gametables.Tables | None, camera_ids) -> dict[str, str | None]:
    """camera -> its unit's code: a tiles' camera as the build placed it, an added one where
    its add was placed (payload.game.commune, written at publish) or, for an add from
    before the game, where its point falls. Where one stands does not change while this
    build is served (an add's place is its own, for good): read once (Tables.placed)."""
    ids = sorted(set(camera_ids))
    if tabs is None or not ids:
        return dict.fromkeys(ids)
    out = {c: tabs.camera_commune.get(c) or tabs.placed.get(c) for c in ids}
    rest = unplaced = [c for c in ids if out[c] is None]
    if rest:
        for cam, code, x, y in conn.execute(
            "SELECT DISTINCT ON (camera_id) camera_id, payload->'game'->>'commune',"
            " ST_X(geom), ST_Y(geom) FROM contributions WHERE kind = 'add'"
            " AND camera_id = ANY(%s) ORDER BY camera_id, published_seq NULLS LAST, day",
            (rest,),
        ):
            out[cam] = code or tabs.place(x, y)
        rest = [c for c in rest if out[c] is None]
    if rest:
        for cam, x, y in conn.execute(
            "SELECT camera_id, ST_X(geom), ST_Y(geom) FROM cameras WHERE camera_id = ANY(%s)",
            (rest,),
        ):
            out[cam] = tabs.place(x, y)
    tabs.placed.update((c, out[c]) for c in unplaced if out[c] is not None)
    return out


# Where an unbuilt camera stands (its add, else its oldest contribution) and the build's camera
# nearest to it, however far: the last column says whether it is close enough.
UNBUILT_SQL = """
SELECT DISTINCT ON (c.camera_id) c.camera_id, c.payload->'game'->>'commune', ST_X(c.geom),
       ST_Y(c.geom), k.street, k.commune, k.camera_id, ST_Distance(k.geom, c.geom) <= %s
FROM contributions c LEFT JOIN LATERAL
     (SELECT camera_id, street, commune, geom FROM cameras
      ORDER BY cameras.geom <-> c.geom LIMIT 1) k ON true
WHERE c.camera_id = ANY(%s)
ORDER BY c.camera_id, c.kind = 'add' DESC, c.published_seq NULLS LAST, c.day, c.uuid
"""


def of(conn, camera_ids) -> dict[str, Place]:
    """Each camera's place; no entry for one that nothing places. Without the served build's
    tables, the commune too is the near camera's, or nobody's."""
    ids = sorted(set(camera_ids))
    if not ids:
        return {}
    built = "SELECT camera_id, street, commune FROM cameras WHERE camera_id = ANY(%s)"
    out = {cam: Place(street, commune) for cam, street, commune in conn.execute(built, (ids,))}
    rest = [c for c in ids if c not in out]
    if not rest:
        return out
    tabs = gametables.get(conn)
    within = participation.rules()["review"]["add_street_within_m"]
    for cam, code, x, y, street, commune, by, near in conn.execute(UNBUILT_SQL, (within, rest)):
        if tabs is not None:
            code = tabs.placed.get(cam) or code or tabs.place(x, y)
            near = near and tabs.camera_commune.get(by) == code
            commune = tabs.name(code)
        elif not near:
            commune = None
        out[cam] = Place(street if near else None, commune)
    return out
