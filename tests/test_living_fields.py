"""lacarte.api.fields: a new build's rules reach the fields the living layer keeps (deploy.sh)."""

import os
import subprocess
import sys

import psycopg
import pytest
import test_lifecycle_api as life
from psycopg.types.json import Jsonb

from lacarte import regions
from lacarte.api import fields

fresh, build_id, cams, client = life.fresh, life.build_id, life.cams, life.client


@pytest.fixture
def answered(client, cams, build_id):
    """A camera whose published answer changes its field."""
    life.ok(life.send(client, cams[0], build_id, "direction", direction=90)[1])
    return cams[0].camera_id


def bands(pg_dsn, cam):
    with psycopg.connect(pg_dsn) as conn:
        return conn.execute("SELECT bands FROM live_fields WHERE camera_id = %s", (cam,)).fetchone()


def test_a_field_of_another_build_is_drawn_again_one_still_right_is_not(answered, pg_dsn):
    right = bands(pg_dsn, answered)
    assert right is not None
    kept, changed = fields.again(pg_dsn)
    assert kept >= 1 and changed == 0 and bands(pg_dsn, answered) == right
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        for of in ({"of": "0" * 16}, {}):  # another build's; from before `of` was written
            conn.execute(
                "UPDATE live_fields SET bands = %s WHERE camera_id = %s",
                (Jsonb({"type": "FeatureCollection", "features": [], **of}), answered),
            )
            assert fields.again(pg_dsn) == (kept, 1)
            assert bands(pg_dsn, answered) == right


def test_the_field_of_a_camera_the_build_now_draws_goes(answered, pg_dsn):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute(
            "INSERT INTO live_fields (camera_id, bands) SELECT camera_id, %s FROM cameras"
            " WHERE camera_id <> %s AND NOT EXISTS (SELECT FROM contributions c WHERE"
            " c.camera_id = cameras.camera_id) LIMIT 1",
            (Jsonb({"features": []}), answered),
        )
        assert fields.again(pg_dsn)[1] == 1
        assert conn.execute(
            "SELECT count(*) FROM live_fields WHERE bands->'features' = '[]'"
        ).fetchone() == (0,)


def test_run_by_the_deploy(answered, pg_dsn):
    """As its command line, without the service's environment."""
    run = subprocess.run(
        [sys.executable, "-m", "lacarte.api.fields", pg_dsn],
        capture_output=True,
        text=True,
        env={**os.environ, "PYTHONPATH": "pipeline"},
        cwd=regions.ROOT,
    )
    assert run.returncode == 0, run.stderr
    assert run.stdout.endswith("kept, 0 drawn again or gone\n")
