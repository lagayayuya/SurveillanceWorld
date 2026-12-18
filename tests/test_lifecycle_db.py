"""Migration 028 (Surveillance Go's lifecycle): the statuses published and undone, the kinds
name and remove, and the guard's transitions for the API's role — each rule refused or
allowed as the role that would try it."""

import os
import subprocess

import pytest
from test_db import acct, ensure, other_database, sql

from lacarte import db

COLS = ("uuid, kind, camera_id, osm_type, osm_id, osm_version, build_id, author_id, day,"
        " geom, payload, body_sha256, osm_tags, answer, status")  # fmt: skip
OLD = "00000000-0000-4000-8000-0000000000{:02d}"


@pytest.fixture(scope="module")
def other(pg_dsn, pg_loaded):
    """A fresh database migrated as bootstrap.sh sets it up (the API's role reads by default
    privileges, the migrations grant the rest), with a contributor (ana), another (bob), a
    reviewer (rvw), and `writer`, a role that may update every column but owns nothing: the
    trigger's rules for a non-owner, beyond what the column grants already refuse."""
    sql(pg_dsn, "DROP DATABASE IF EXISTS lifecycle_test")
    sql(pg_dsn, "CREATE DATABASE lifecycle_test")
    dsn = other_database(pg_dsn, "lifecycle_test")
    for role in ("preview_api", "lifecycle_writer"):
        sql(dsn, f"DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '{role}')"
                 f" THEN CREATE ROLE {role}; END IF; END $$")  # fmt: skip
    sql(dsn, "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO preview_api")
    db.migrate(dsn)
    ensure(dsn, "ana", "bob", "rvw")
    sql(dsn, "UPDATE accounts SET role = 'reviewer' WHERE pseudonym = 'rvw'")
    sql(
        dsn,
        "GRANT SELECT, INSERT, UPDATE ON contributions, accounts TO lifecycle_writer;"
        " GRANT USAGE ON SEQUENCE contributions_published_seq TO lifecycle_writer",
    )
    return dsn


def values(uid: str, kind="verify", answer="'present'", status="'pending'", cam="n1") -> str:
    return (
        f"'{uid}'::uuid, '{kind}', '{cam}', 'n', 1, 1, 'b', {acct('ana')}, '2026-12-17',"
        f" ST_SetSRID(ST_MakePoint(0, 0), 2154), '{{}}', 'x', '{{}}', {answer}, {status}"
    )


def insert(dsn, uid, role="preview_api", **kw) -> None:
    prefix = f"SET ROLE {role}; " if role else ""
    sql(dsn, f"{prefix}INSERT INTO contributions ({COLS}) VALUES ({values(uid, **kw)})")


def refused(dsn, query: str, message: str, role="preview_api") -> None:
    with pytest.raises(subprocess.CalledProcessError) as e:
        sql(dsn, f"SET ROLE {role}; {query}")
    assert message in e.value.stderr, e.value.stderr


def update(dsn, uid, sets: str, role="preview_api") -> None:
    sql(dsn, f"SET ROLE {role}; UPDATE contributions SET {sets} WHERE uuid = '{uid}'")


def row(dsn, uid, columns="status, published_on IS NOT NULL, published_seq") -> list[str]:
    return sql(dsn, f"SELECT {columns} FROM contributions WHERE uuid = '{uid}'")[0]


UNDO_BY = ("status = 'undone', undone_on = current_date, undone_by_id = {who},"
           " undone_why = '{why}'")  # fmt: skip
RESTORE = "status = 'published', undone_on = NULL, undone_by_id = NULL, undone_why = NULL"


def test_received_pending_or_published_its_day_the_server_s(other):
    insert(other, OLD.format(1))
    insert(other, OLD.format(2), status="'published'")
    assert row(other, OLD.format(1), "status, received_on = current_date, published_on")[:2] == [
        "pending",
        "t",
    ]
    status, stamped, seq = row(other, OLD.format(2))
    assert (status, stamped) == ("published", "t") and int(seq) > 0
    for status in ("validated", "applied", "undone", "rejected"):
        refused(other, f"INSERT INTO contributions ({COLS}) VALUES"
                       f" ({values(OLD.format(3), status=repr(status))})",
                "received pending or published")  # fmt: skip
    # A day written by hand is the server's anyway; a published day given is ignored.
    sql(other, f"SET ROLE preview_api; INSERT INTO contributions ({COLS}, received_on,"
               f" published_on, published_seq) VALUES ({values(OLD.format(4))}, '2020-01-01',"
               " '2020-01-01', 1)")  # fmt: skip
    assert row(
        other,
        OLD.format(4),
        "received_on = current_date, published_on IS NULL, published_seq IS NULL",
    ) == ["t", "t", "t"]


def test_old_rows_and_accounts_keep_no_day(pg_dsn, pg_loaded):
    """Rows before 028 have no received day, accounts before it no creation day (old: no
    brake); rows and accounts made after get today."""
    sql(pg_dsn, "DROP DATABASE IF EXISTS lifecycle_old")
    sql(pg_dsn, "CREATE DATABASE lifecycle_old")
    dsn = other_database(pg_dsn, "lifecycle_old")
    subprocess.run(
        [str(db.MIGRATE_SCRIPT), dsn],
        check=True,
        capture_output=True,
        env={**os.environ, "MIGRATE_UNTIL": "027_registre_recherche"},
    )
    ensure(dsn, "ana")
    insert(dsn, OLD.format(1), role=None, status="'validated'")
    db.migrate(dsn)
    ensure(dsn, "bob")
    assert sql(dsn, "SELECT pseudonym, created_on IS NULL, public FROM accounts ORDER BY 1") == [
        ["ana", "t", "f"],
        ["bob", "f", "f"],
    ]
    assert row(dsn, OLD.format(1), "received_on IS NULL, published_on IS NULL") == ["t", "t"]
    assert sql(dsn, "SELECT key, value FROM site_thresholds ORDER BY 1") == [
        ["brake_per_day", "50"], ["burst_per_day", "20"], ["disagreement_changes", "3"],
        ["duplicate_m", "5"], ["names_hold", "1"]]  # fmt: skip


def test_published_by_the_team_from_pending_never_by_a_contributor(other):
    uid = OLD.format(10)
    insert(other, uid, answer="'not_found'")  # a deletion signal waits for the team
    refused(other, f"UPDATE contributions SET status = 'published', decided_by_id = {acct('ana')},"
                   f" decided_on = current_date WHERE uuid = '{uid}'",
            "published by the team only")  # fmt: skip
    refused(
        other,
        f"UPDATE contributions SET status = 'published' WHERE uuid = '{uid}'",
        "published by the team only",
    )
    update(other, uid, f"status = 'published', decided_by_id = {acct('rvw')},"
                       " decided_on = current_date")  # fmt: skip
    status, stamped, seq = row(other, uid)
    assert (status, stamped) == ("published", "t") and seq


def test_undone_by_its_author_or_the_team_with_its_day_and_why(other):
    a, b = OLD.format(20), OLD.format(21)
    for uid in (a, b):
        insert(other, uid, status="'published'")
    q = "UPDATE contributions SET {} WHERE uuid = '{}'"
    refused(
        other,
        q.format(UNDO_BY.format(who=acct("bob"), why="author"), a),
        "an undo by its author is its author's",
    )
    refused(
        other,
        q.format(UNDO_BY.format(who=acct("bob"), why="team"), a),
        "an undo by the team is a reviewer's",
    )
    refused(other, q.format("status = 'undone'", a), "an undo says who, when and why")
    update(other, a, UNDO_BY.format(who=acct("ana"), why="author"))
    update(other, b, UNDO_BY.format(who=acct("rvw"), why="alert"))
    assert row(other, a, "status, undone_why") == ["undone", "author"]
    assert row(other, b, "status, undone_why") == ["undone", "alert"]
    # The undo is written with its status: not changed afterwards (its account may go).
    refused(other, q.format("undone_why = 'team'", a), "written with its status")
    refused(other, q.format("undone_on = current_date - 1", a), "written with its status")


def test_a_published_row_stays_published_or_undone(other):
    uid = OLD.format(30)
    insert(other, uid, status="'published'")
    for status in ("validated", "rejected", "pending"):
        refused(other, f"UPDATE contributions SET status = '{status}', decided_by_id ="
                       f" {acct('rvw')}, decided_on = current_date WHERE uuid = '{uid}'",
                "only undone or published again")  # fmt: skip
    refused(other, f"UPDATE contributions SET status = 'withdrawn', decided_by_id ="
                   f" {acct('ana')}, decided_on = current_date WHERE uuid = '{uid}'",
            "only a pending contribution is withdrawn")  # fmt: skip
    # The deploy (the owner) may, as a later build's settle would: still never selected for
    # OpenStreetMap (tests/test_lifecycle_osm.py), and the API may not take it back.
    sql(other, f"UPDATE contributions SET status = 'applied' WHERE uuid = '{uid}'")
    refused(other, f"UPDATE contributions SET status = 'rejected', decided_by_id ="
                   f" {acct('rvw')}, decided_on = current_date WHERE uuid = '{uid}'",
            "only undone or published again")  # fmt: skip


def test_only_published_is_undone_and_undone_is_only_published_again(other):
    pending, gone = OLD.format(40), OLD.format(41)
    insert(other, pending)
    refused(
        other,
        f"UPDATE contributions SET {UNDO_BY.format(who=acct('rvw'), why='team')}"
        f" WHERE uuid = '{pending}'",
        "only a published contribution is undone",
    )
    insert(other, gone, status="'published'")
    seq = row(other, gone)[2]
    update(other, gone, UNDO_BY.format(who=acct("rvw"), why="team"))
    refused(
        other,
        f"UPDATE contributions SET status = 'published' WHERE uuid = '{gone}'",
        "forgets its undo",
    )
    refused(other, f"UPDATE contributions SET status = 'pending', undone_on = NULL,"
                   f" undone_by_id = NULL, undone_why = NULL WHERE uuid = '{gone}'",
            "only undone or published again")  # fmt: skip
    update(other, gone, RESTORE)
    # Published again: the same day and number (they never change once written).
    assert row(other, gone) == ["published", "t", seq]


def test_published_day_and_number_never_change_but_by_the_owner(other):
    uid = OLD.format(50)
    insert(other, uid, status="'published'")
    # The API's role cannot even name them (no column grant)…
    refused(
        other,
        f"UPDATE contributions SET published_seq = 1 WHERE uuid = '{uid}'",
        "permission denied",
    )
    # … and a role that could is refused by the trigger.
    for sets in ("published_seq = published_seq + 1000", "published_on = current_date - 1"):
        refused(
            other,
            f"UPDATE contributions SET {sets} WHERE uuid = '{uid}'",
            "published_on and published_seq do not change",
            role="lifecycle_writer",
        )
    sql(other, f"UPDATE contributions SET published_on = current_date - 1 WHERE uuid = '{uid}'")
    assert row(other, uid, "published_on = current_date - 1") == ["t"]


def test_a_name_is_only_published_or_undone(other):
    """Never pending nor a review's status: the API before 028 fails on a pending row of a
    kind it does not know, the build never reads a name."""
    name = OLD.format(61)
    insert(other, name, kind="name", answer="'Gros Œil'", status="'published'")
    for status in ("pending", "validated", "rejected"):
        with pytest.raises(subprocess.CalledProcessError) as e:  # the owner neither
            sql(
                other,
                f"UPDATE contributions SET status = '{status}', decided_by_id ="
                f" {acct('rvw')}, decided_on = current_date WHERE uuid = '{name}'",
            )
        assert "contributions_name" in e.value.stderr
    refused(other, f"INSERT INTO contributions ({COLS}) VALUES"
                   f" ({values(OLD.format(62), kind='name', answer=repr('x'))})",
            "contributions_name")  # fmt: skip
    empty = values(OLD.format(63), kind="name", answer="NULL", status="'published'")
    refused(other, f"INSERT INTO contributions ({COLS}) VALUES ({empty})", "contributions_answer")
    for kind in ("remove", "rename"):
        refused(other, f"INSERT INTO contributions ({COLS}) VALUES"
                       f" ({values(OLD.format(64), kind=kind, answer='NULL')})",
                "contributions_kind")  # fmt: skip


def test_the_legacy_rules_stay(other):
    """014's: the deploy's statuses, the withdrawal by its author from pending only."""
    uid = OLD.format(70)
    insert(other, uid)
    refused(
        other,
        f"UPDATE contributions SET status = 'applied' WHERE uuid = '{uid}'",
        "written by the deploy only",
    )
    refused(other, f"UPDATE contributions SET status = 'withdrawn', decided_by_id ="
                   f" {acct('bob')}, decided_on = current_date WHERE uuid = '{uid}'",
            "withdrawn by its author only")  # fmt: skip
    update(other, uid, f"status = 'validated', decided_by_id = {acct('rvw')},"
                       " decided_on = current_date")  # fmt: skip
    assert row(other, uid, "status, decision_seq") == ["validated", "1"]


def test_the_api_role_s_new_grants(other):
    def can(table, privilege):
        return sql(other, f"SELECT has_table_privilege('preview_api', '{table}', '{privilege}')")

    assert can("site_thresholds", "SELECT") == [["t"]]
    assert can("site_thresholds", "INSERT") == can("site_thresholds", "DELETE") == [["f"]]
    for privilege in ("SELECT", "INSERT", "UPDATE", "DELETE"):
        assert can("live_fields", privilege) == [["t"]], privilege
    assert can("contribution_events", "INSERT") == [["t"]]
    assert can("contribution_events", "UPDATE") == can("contribution_events", "DELETE") == [["f"]]
    for seq in ("contributions_published_seq", "contribution_events_seq_seq"):
        assert sql(other, f"SELECT has_sequence_privilege('preview_api', '{seq}', 'USAGE')") == [
            ["t"]
        ]
