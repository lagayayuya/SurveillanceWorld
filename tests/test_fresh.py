"""deploy/fresh.py: a camera deleted since the build was made does not stop a deploy of the
build online (user decision, 2026-12-28); anything else the build does not hold still does."""

import importlib.util
from pathlib import Path

import psycopg
import pytest

from lacarte import contrib, regions

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("deploy_fresh", ROOT / "deploy" / "fresh.py")
fresh = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fresh)

CAM, OTHER = "n990000000071", "n990000000072"


@pytest.fixture
def exported(pg_loaded, pg_dsn, tmp_path, monkeypatch):
    """ci's files as a build has just read them, and the build online's id."""
    monkeypatch.setattr(regions, "CONTRIB_ROOT", tmp_path)
    contrib.export(dsn=pg_dsn)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        yield conn, regions.load("ci"), conn.execute("SELECT build_id FROM meta").fetchone()[0]
        conn.execute("DELETE FROM hidden_cameras WHERE camera_id IN (%s, %s)", (CAM, OTHER))
        conn.execute("DELETE FROM contributions WHERE camera_id IN (%s, %s)", (CAM, OTHER))


def hide(conn, camera):
    conn.execute("INSERT INTO hidden_cameras (camera_id) VALUES (%s)", (camera,))


def test_nothing_changed(exported, pg_dsn):
    _, ci, _ = exported
    assert "current" in fresh.verdict(ci, "any", pg_dsn)


def test_a_deletion_stops_another_build_not_the_one_online(exported, pg_dsn):
    conn, ci, online = exported
    hide(conn, CAM)
    assert "1 camera(s) deleted" in fresh.verdict(ci, online, pg_dsn)
    with pytest.raises(SystemExit, match="not the one online"):
        fresh.verdict(ci, "ci-20990101T000000Z-00000000", pg_dsn)


def test_a_camera_put_back_goes_the_same_way(exported, pg_dsn):
    conn, ci, online = exported
    hide(conn, CAM)
    contrib.export(dsn=pg_dsn)
    conn.execute("DELETE FROM hidden_cameras WHERE camera_id = %s", (CAM,))
    assert "1 put back" in fresh.verdict(ci, online, pg_dsn)
    with pytest.raises(SystemExit, match="not the one online"):
        fresh.verdict(ci, "ci-20990101T000000Z-00000000", pg_dsn)


def test_a_contribution_the_build_does_not_hold_stops_every_build(exported, pg_dsn):
    from test_contrib_export import _insert

    conn, ci, online = exported
    hide(conn, CAM)
    _insert(conn, OTHER, "verify", "validated", "2026-10-03", answer="present",
            decided_on="2026-10-04")  # fmt: skip
    with pytest.raises(SystemExit, match="validated contributions"):
        fresh.verdict(ci, online, pg_dsn)


def test_a_camera_deleted_since_is_not_taken_for_gone_from_the_map(exported):
    """db/settle_hidden.sql after a deploy of the same build: only what that build left out."""
    conn, _, online = exported
    hide(conn, CAM)
    hide(conn, OTHER)
    sql = (ROOT / "db" / "settle_hidden.sql").read_text().replace(":'ids'", f"'{OTHER}'")
    conn.execute(sql)
    rows = dict(conn.execute("SELECT camera_id, applied_build FROM hidden_cameras"
                             " WHERE camera_id IN (%s, %s)", (CAM, OTHER)).fetchall())  # fmt: skip
    assert rows == {CAM: None, OTHER: online}
