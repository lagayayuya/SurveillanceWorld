"""tests/apiserver.py, with its throwaway database's DSN written to a file, for
web/bench/shots-states.mjs: the captures empty the contributions between states, and play
what a deploy does after a build (db/settle.sh: the build's outcome written as the tables'
owner), which the API alone never does. Nothing else changes: same database, same API.

    uv run python web/bench/states/apiserver.py --dsn-file PATH [--old-review]
        [tests/apiserver.py's options]

--old-review: what is sent waits, as before 2026-12-17 (the review before publishing, gone
from the API): the seeds of the classic interface's states (web/bench/states/seed.mjs)
write rows of that time, decided by SQL (harness.mjs decided()).

The file holds two lines: the libpq DSN, then the folder of the PostgreSQL binaries (psql)
of that cluster, empty when the database comes from TEST_DSN.
"""

from __future__ import annotations

import contextlib
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tests"))

import apiserver  # noqa: E402
import pgcluster  # noqa: E402


def old_review() -> None:
    """The API receives as it did: every contribution pending, no tier nor points."""
    from lacarte import participation
    from lacarte.api import game, lifecycle

    rules = {**participation.rules(), "validation": "review"}
    participation.rules = lambda: rules
    lifecycle.receipt = lambda kind, answer: "pending"
    lifecycle.gate = lifecycle.brake = lambda *args: None
    game.award = lambda conn, row: None
    game.sent_answer = lambda conn, uid, who: {}


def main() -> None:
    argv = sys.argv[1:]
    if "--old-review" in argv:
        argv.remove("--old-review")
        old_review()
    at = argv.index("--dsn-file")
    target = Path(argv[at + 1])
    del argv[at : at + 2]
    sys.argv = [sys.argv[0], *argv]
    database = pgcluster.database

    @contextlib.contextmanager
    def written():
        with database() as dsn:
            bindir = pgcluster.postgis_bin()
            target.write_text(f"{dsn}\n{bindir or ''}\n")
            yield dsn

    pgcluster.database = written
    apiserver.main()


if __name__ == "__main__":
    main()
