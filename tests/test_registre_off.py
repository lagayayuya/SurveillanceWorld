"""A site without the index (SITE_INDEX anything but `on`, or unset: the public value): the
API installs none of the register's routes (lacarte.api.registre.enabled). Its addresses
answer 404 as any unknown one, its report is no closed route, and neither the start nor those
requests ask the register's tables. The app is a module made once per process, and every
other test's has the index (tests/conftest.py): this one starts its own, in a child process,
on the throwaway database."""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from lacarte.api import registre

TESTS = Path(__file__).parent

# The child: the app without the index, every SQL statement it sends noted.
CHILD = r"""
import json, sys
import psycopg

sent = []
execute = psycopg.Cursor.execute
def noted(self, query, *args, **kwargs):
    sent.append(query if isinstance(query, str) else repr(query))
    return execute(self, query, *args, **kwargs)
psycopg.Cursor.execute = noted

from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
import sessions
from lacarte.api import app as api

sessions.configure(sys.argv[1])
JSON = {"Origin": sessions.ORIGIN, "Content-Type": "application/json"}
out = {"routes": sorted(r.path for r in api.app.routes if isinstance(r, APIRoute)),
       "closed": sorted("%s %s" % r for r in api.CLOSED_ROUTES), "answers": {}}
with TestClient(api.app, follow_redirects=False) as c:
    for name, method, path, body in [
        ("config", "GET", "/api/config", None),
        ("search", "GET", "/api/registre/recherche?q=camera", None),
        ("report", "POST", "/api/registre/signalement", {"evenement": "x~0", "affaire": "x",
                                                         "category": "autre",
                                                         "correction": "x"}),
        ("review", "GET", "/api/review/registre", None),
        ("decide", "POST", "/api/review/registre", {"id": "x", "decision": "refuse"}),
    ]:
        r = c.request(method, path, json=body, headers=JSON)
        out["answers"][name] = r.status_code
out["sql"] = sent
print(json.dumps(out))
"""


def test_the_setting_is_on_only_when_it_says_on():
    assert registre.enabled({"SITE_INDEX": "on"})
    for value in ("", "off", "ON", "yes", "1", "on "):
        assert not registre.enabled({"SITE_INDEX": value}), value
    assert not registre.enabled({})


@pytest.mark.parametrize("value", [None, "off", "yes"])
def test_without_the_index_the_register_s_routes_are_404_and_its_tables_never_asked(
    pg_loaded, pg_dsn, value
):
    env = {k: v for k, v in os.environ.items() if k != "SITE_INDEX"}
    if value is not None:
        env["SITE_INDEX"] = value
    env["PYTHONPATH"] = os.pathsep.join(filter(None, [str(TESTS), env.get("PYTHONPATH")]))
    r = subprocess.run([sys.executable, "-c", CHILD, pg_dsn], env=env, capture_output=True,
                       text=True, timeout=120)  # fmt: skip
    assert r.returncode == 0, r.stderr[-2000:]
    out = json.loads(r.stdout.strip().splitlines()[-1])
    assert not [p for p in out["routes"] if "registre" in p], out["routes"]
    assert "POST /api/registre/signalement" not in out["closed"]
    assert out["answers"] == {"config": 200, "search": 404, "report": 404, "review": 404,
                              "decide": 404}  # fmt: skip
    assert out["sql"], "the start asked nothing: the note is not wired"
    assert not [q for q in out["sql"] if "registre" in q.lower()], out["sql"]


def test_with_the_index_the_register_s_routes_are_there():
    """The app every other test imports (tests/conftest.py: SITE_INDEX=on)."""
    from fastapi.routing import APIRoute

    from lacarte.api import app as api

    paths = {r.path for r in api.app.routes if isinstance(r, APIRoute)}
    assert {"/api/registre/recherche", "/api/registre/signalement",
            "/api/review/registre"} <= paths  # fmt: skip
    assert registre.REPORT_ROUTE in api.CLOSED_ROUTES
