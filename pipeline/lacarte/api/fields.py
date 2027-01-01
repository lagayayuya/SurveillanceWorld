"""The living layer's fields drawn again for the build just loaded (deploy.sh, after db/settle.sh,
as the tables' owner): each was computed when its change was published, from the buildings and the
rules of the build served then (state.store_fields), and nothing else would compute it again.
Without this, a camera answered « panoramique » before the panoramic's own optics keeps its old
reach. A field still right is not computed again.

    python -m lacarte.api.fields DSN
"""

import sys

import psycopg

from lacarte.api import state

# Each camera with a published change of geometry, and each field kept: one of a camera whose
# changes this build applied goes.
CAMERAS = """
SELECT camera_id FROM contributions WHERE status = 'published' AND kind = ANY(%s)
  AND camera_id IS NOT NULL
UNION SELECT camera_id FROM live_fields
"""


def again(dsn: str) -> tuple[int, int]:
    """(fields kept, those computed again or gone)."""
    of = "SELECT camera_id, bands->>'of' FROM live_fields"
    with psycopg.connect(dsn) as conn:
        before = dict(conn.execute(of).fetchall())
        ids = [c for (c,) in conn.execute(CAMERAS, (list(state.GEOMETRY_KINDS),))]
        state.store_fields(conn, ids)
        after = dict(conn.execute(of).fetchall())
    return len(after), sum(before.get(c, "") != after.get(c, "") for c in before | after)


if __name__ == "__main__":
    kept, changed = again(sys.argv[1])
    print(f"living fields: {kept} kept, {changed} drawn again or gone")
