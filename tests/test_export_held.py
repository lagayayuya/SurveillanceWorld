"""An export never holds the site (lacarte.api.exports): the whole file is written first, one at
a time, then sent with no connection of the pool's four, however slow the browser is; and
nothing is left of it, finished, given up or failed. Over a real uvicorn: what a browser that
reads no more does to it is what is tested."""

# ruff: noqa: F401, F811 — pytest's fixtures, imported and asked for by name
import itertools
import socket
import tempfile
import threading
import time
import uuid

import httpx2 as httpx
import psycopg
import pytest
import sessions
import uvicorn
from sessions import headers
from test_suivi import TODAY, build_id, cams, client, fresh

from lacarte.api import app as api
from lacarte.api import auth, exports

FILES = ("cameras.csv", "cameras.geojson", "contributions.csv", "statistics.csv")
FAT = 24 * 1024 * 1024  # more than the sockets on both sides hold


@pytest.fixture(scope="module")
def site(client):
    """The API as uvicorn serves it, on the test client's own pool: its port."""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(api.app, host="127.0.0.1", port=port, lifespan="off",
                                           log_level="critical"))  # fmt: skip
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    until(lambda: server.started)
    yield port
    server.should_exit = server.force_exit = True
    thread.join(5)


@pytest.fixture
def fat(monkeypatch):
    """Each file as long as France's: its own lines, then padding."""
    real = exports.packets
    pad = lambda: itertools.repeat(b" " * exports.PACKET, FAT // exports.PACKET)  # noqa: E731
    monkeypatch.setattr(exports, "packets", lambda lines: itertools.chain(real(lines), pad()))


@pytest.fixture
def written(monkeypatch):
    """The temporary files the exports opened."""
    files, real = [], tempfile.TemporaryFile

    def opened(*a, **k):
        files.append(real(*a, **k))
        return files[-1]

    monkeypatch.setattr(tempfile, "TemporaryFile", opened)
    return files


def until(ready, seconds: float = 10) -> bool:
    end = time.monotonic() + seconds
    while not ready() and time.monotonic() < end:
        time.sleep(0.02)
    return ready()


def free() -> bool:
    """Every connection of the pool back in it."""
    s = api.pool.get_stats()
    return s["pool_available"] == s["pool_size"] and not s.get("requests_waiting")


def proof(file: str) -> str:
    return auth.proofs.draw(auth.digest(sessions.token("rev")), sessions.account_id("rev"),
                            f"export:{file}")  # fmt: skip


def stalled(port: int, file: str) -> socket.socket:
    """A browser that asks for the file and reads no more than its first line."""
    s = socket.socket()
    s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 32768)
    s.settimeout(30)
    s.connect(("127.0.0.1", port))
    head = {**headers("rev", **{"X-Proof": proof(file)}), "Host": "x"}
    s.sendall((f"GET /api/review/suivi/export?file={file} HTTP/1.1\r\n"
               + "".join(f"{k}: {v}\r\n" for k, v in head.items()) + "\r\n").encode())  # fmt: skip
    assert b" 200 " in s.recv(40)
    return s


@pytest.mark.parametrize("file", FILES)
def test_four_browsers_that_read_no_more_stop_nothing(
    site, fat, written, cams, build_id, pg_dsn, file
):
    aid = sessions.account_id("ana")
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        had = conn.execute("SELECT password_hash FROM accounts WHERE id = %s", (aid,)).fetchone()[0]
        conn.execute("UPDATE accounts SET password_hash = %s WHERE id = %s",
                     (auth.hash_password("a password for this test"), aid))  # fmt: skip
    base = f"http://127.0.0.1:{site}/api"
    held = [stalled(site, file) for _ in range(4)]
    try:
        with httpx.Client(timeout=5) as web:
            for ask in (
                lambda: web.get(f"{base}/camera?camera={cams[0].camera_id}"),
                lambda: web.post(f"{base}/session", headers={"Origin": sessions.ORIGIN},
                                 json={"pseudonym": "ana", "password": "a password for this test"}),
                lambda: web.post(f"{base}/contributions", headers=headers("ana"), json={
                    "uuid": str(uuid.uuid4()), "build_id": build_id, "day": TODAY.isoformat(),
                    "on_site": True, "kind": "height", "camera": cams[0].camera_id,
                    "answer": "first"}),
            ):  # fmt: skip
                t = time.monotonic()
                r = ask()
                assert r.status_code < 300, r.text
                assert time.monotonic() - t < 1
        assert free()
    finally:
        for s in held:
            s.close()
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("UPDATE accounts SET password_hash = %s WHERE id = %s", (had, aid))
    # Gone, they leave nothing: neither a connection nor a file.
    assert len(written) == 4 and until(lambda: free() and all(f.closed for f in written))


def test_a_browser_that_never_leaves_keeps_no_file(site, fat, written, cams, monkeypatch):
    monkeypatch.setattr(exports, "SEND_S", 0.5)
    s = stalled(site, "cameras.csv")
    try:
        assert until(lambda: written and all(f.closed for f in written), 5)
        assert free()
        # Read again, it ends short of the length announced: no browser takes it for the file.
        got = 0
        while more := s.recv(1 << 20):
            got += len(more)
        assert got < FAT
    finally:
        s.close()


def test_a_file_read_to_its_end_is_whole_and_leaves_nothing(site, fat, written, cams):
    for file in FILES:
        r = httpx.get(f"http://127.0.0.1:{site}/api/review/suivi/export?file={file}",
                      headers=headers("rev", **{"X-Proof": proof(file)}), timeout=30)  # fmt: skip
        assert r.status_code == 200 and len(r.content) > FAT
        assert int(r.headers["content-length"]) == len(r.content)
    assert until(lambda: free() and all(f.closed for f in written)) and len(written) == 4


def lines(pg_dsn) -> int:
    with psycopg.connect(pg_dsn) as conn:
        return conn.execute("SELECT count(*) FROM admin_log").fetchone()[0]


def asked(client, file="cameras.csv"):
    return client.get(f"/api/review/suivi/export?file={file}",
                      headers=headers("rev", **{"X-Proof": proof(file)}))  # fmt: skip


def test_one_file_written_at_a_time(client, cams, pg_dsn, monkeypatch):
    """The next one waits a little, holding nothing, then is told so; it is not a failure."""
    monkeypatch.setattr(exports, "WAIT_S", 0.3)
    begun, go, real = threading.Event(), threading.Event(), exports.packets

    def slow(rows):
        begun.set()
        go.wait(10)
        return real(rows)

    monkeypatch.setattr(exports, "packets", slow)
    first: list = []
    thread = threading.Thread(target=lambda: first.append(asked(client)))
    thread.start()
    assert begun.wait(10)
    t = time.monotonic()
    r = asked(client, "statistics.csv")
    assert (r.status_code, r.json()) == (409, {"error": "export_busy"})
    assert 0.3 <= time.monotonic() - t < 2
    assert lines(pg_dsn) == 0
    go.set()
    thread.join(10)
    assert first[0].status_code == 200 and asked(client).status_code == 200
    assert lines(pg_dsn) == 2 and free()


def test_a_file_too_long_to_write_is_given_up(client, cams, written, pg_dsn, monkeypatch):
    """In the database (its longest statement) or between two packets: nothing kept, nothing
    journalled, the place free for the next."""
    slept = lambda conn: iter([str(conn.execute("SELECT pg_sleep(5)").fetchone())])  # noqa: E731
    with monkeypatch.context() as m:
        m.setattr(exports, "STATEMENT_S", 0.2)
        m.setattr(exports, "cameras_csv", slept)
        t = time.monotonic()
        r = asked(client)
        assert (r.status_code, r.json()) == (409, {"error": "export_busy"})
        assert time.monotonic() - t < 3
    with monkeypatch.context() as m:
        m.setattr(exports, "WRITE_S", 0.0)
        assert asked(client).json() == {"error": "export_busy"}
    assert lines(pg_dsn) == 0 and free() and all(f.closed for f in written)

    def broken(_conn):
        yield "x"
        raise ValueError

    with monkeypatch.context() as m:
        m.setattr(exports, "cameras_csv", broken)
        assert asked(client).status_code == 500
    assert lines(pg_dsn) == 0 and free() and all(f.closed for f in written)
    assert asked(client).status_code == 200


def test_never_whole_in_memory(client, cams, written, monkeypatch):
    """Written and read by packets."""
    monkeypatch.setattr(exports, "PACKET", 200)
    sizes, real = [], exports.packets

    def seen(rows):
        for p in real(rows):
            sizes.append(len(p))
            yield p

    monkeypatch.setattr(exports, "packets", seen)
    assert asked(client).status_code == 200
    assert len(sizes) > 5 and max(sizes) < 200 + 2000 and len(written) == 1


def test_a_disk_that_will_not_have_it_is_said_and_the_next_export_works(client, monkeypatch):
    """The folder full, or not writable: « réessayez », never « le serveur est en panne »."""
    with monkeypatch.context() as m:
        m.setattr(exports, "FOLDER", "/nowhere/at/all")
        r = asked(client)
        assert (r.status_code, r.json()) == (409, {"error": "export_busy"})
    assert asked(client).status_code == 200
