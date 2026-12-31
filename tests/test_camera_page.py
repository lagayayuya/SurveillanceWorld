"""A camera's page and its picture (lacarte.api.camera_page, board 2.35): what the sheet says to
a stranger, and nothing that tells a private account, a held name or a request to take it off."""

import io
import json
import re
import threading

import psycopg
import pytest
import test_lifecycle_api as life
from fastapi.testclient import TestClient
from PIL import Image
from sessions import headers

from lacarte import regions
from lacarte.api import app as api
from lacarte.api import camera_page

near_wall, fresh, build_id, cams = life.near_wall, life.fresh, life.build_id, life.cams
SITE = "https://surveillance.example"
FR = json.loads((regions.ROOT / "web/src/locales/fr.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def client(pg_loaded, pg_dsn, tmp_path_factory):
    """The API with a released site: the source's own page is the map's page."""
    life.sessions.configure(pg_dsn)
    root = tmp_path_factory.mktemp("site")
    (root / "index.html").write_text((regions.ROOT / "web/index.html").read_text())
    for r in api.app.routes:
        if getattr(r, "path", "") == "/camera/{camera}":
            cells = dict(zip(r.endpoint.__code__.co_freevars, r.endpoint.__closure__, strict=True))
            cells["release"].cell_contents.root = root
    with TestClient(api.app) as c:
        yield c


def page(client, cam, **kw):
    r = client.get(f"/camera/{cam}", **kw)
    assert (
        r.headers["x-robots-tag"] == "noindex" and '<meta name="robots" content="noindex"' in r.text
    )
    return r


def picture(client, cam):
    return client.get(f"/camera/{cam}/image.png")


def of(text, what):
    return re.search(rf'<meta (?:name|property)="{what}" content="([^"]*)"', text).group(1)


def sign(pg_dsn, who, on=True):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET history_pseudonym = %s WHERE pseudonym = %s", (on, who))


def test_the_page_s_own_words_are_the_catalogue_s():
    assert FR["app.name"] == camera_page.APP
    assert FR["lieu.link.map"] == camera_page.OPEN_MAP
    assert FR["go.fiche.crumb_camera"] == camera_page.CAMERA


def read_well(pg_dsn, cams):
    """One whose standard field is large enough to say how far it sees."""
    with psycopg.connect(pg_dsn) as conn:
        return next(c for c in cams if 1 not in camera_page.live.unread(
            camera_page.state.field_bands(conn, c)))  # fmt: skip


def test_a_camera_s_page_says_what_its_sheet_says(client, cams, pg_dsn):
    cam = read_well(pg_dsn, cams).camera_id
    sheet, r = life.sheet(client, cam).json(), page(client, cam)
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    assert "set-cookie" not in r.headers
    assert f"<title>{sheet['name']} · Surveillance Go</title>" in r.text
    assert r.text.count("<title>") == 1 and r.text.count('rel="canonical"') == 1
    assert f'/camera/{cam}" />' in r.text and f'data-at="/camera/{cam}"' in r.text
    said = of(r.text, "description")
    assert "elle " not in said and "détecte jusqu’à " in said
    kind = camera_page.words.KINDS.get(sheet["kind"])
    assert kind is None or kind in said
    image = of(r.text, "og:image")
    assert f"/camera/{cam}/image.png?v=" in image and "/api/" not in image
    p = picture(client, cam)
    assert p.status_code == 200 and p.headers["content-type"] == "image/png"
    assert Image.open(io.BytesIO(p.content)).size == (1200, 630)
    # Asked again unchanged: nothing sent; a cache told by what the picture says.
    again = client.get(f"/camera/{cam}/image.png", headers={"If-None-Match": p.headers["etag"]})
    assert again.status_code == 304
    assert client.head(f"/camera/{cam}").status_code == 200


def test_the_reach_is_the_drawn_outline_s(client, cams, pg_dsn):
    """The standard estimate's field that detects: the metres the map writes on it."""
    with psycopg.connect(pg_dsn) as conn:
        for cam in cams:
            bands = camera_page.state.field_bands(conn, cam)
            want = {f["properties"]["r"] for f in bands["features"]
                    if f["properties"]["b"] == 1 and f["properties"]["lv"] == 1}  # fmt: skip
            said = of(page(client, cam.camera_id).text, "description")
            # In a wall, or turned to its own, the sheet says no reach: neither does the page.
            unread = 1 in camera_page.live.unread(bands)
            assert (f"détecte jusqu’à {round(max(want))} m" in said) != unread
            assert ("détecte" in said) != unread


def test_who_added_it_is_named_only_when_she_signs(client, build_id, near_wall, pg_dsn):
    _, cam = life.add(client, build_id, near_wall[1])
    silent, blank = page(client, cam).text, picture(client, cam).content
    assert "ajoutée par" not in silent
    sign(pg_dsn, "ana")
    signed = page(client, cam).text
    assert of(signed, "description").endswith("ajoutée par ana")
    assert picture(client, cam).content != blank
    # Her profile private or public, in the leaderboard or not: the same page.
    for column in ("public", "leaderboard"):
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute(f"UPDATE accounts SET {column} = NOT {column} WHERE pseudonym = 'ana'")
            assert page(client, cam).text == signed
            conn.execute(f"UPDATE accounts SET {column} = NOT {column} WHERE pseudonym = 'ana'")
    # Signing no more: the first page and the first picture again.
    sign(pg_dsn, "ana", False)
    assert page(client, cam).text == silent and picture(client, cam).content == blank


def test_neither_a_held_name_nor_a_request_to_take_it_off_changes_a_sign(
    client, cams, build_id, pg_dsn
):
    cam = cams[1]
    before, drawn = page(client, cam.camera_id).text, picture(client, cam.camera_id).content
    # Taking a camera off is asked: it waits for the team.
    life.ok(life.send(client, cam, build_id, "verify", answer="not_found")[1])
    assert page(client, cam.camera_id).text == before
    assert picture(client, cam.camera_id).content == drawn
    life.ok(life.send(client, cam, build_id, "operator", answer="public")[1])
    before, drawn = page(client, cam.camera_id).text, picture(client, cam.camera_id).content
    # A written name that waits for the team (migration 029: undone, held).
    uid, r = life.send(client, cam, build_id, "name", answer="Hibou Du Quai")
    life.ok(r)
    assert "Hibou Du Quai" in page(client, cam.camera_id).text
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE contributions SET status = 'undone', undone_on = current_date,"
                     " undone_why = 'alert', payload = payload ||"
                     " '{\"held\": true}' WHERE uuid = %s", (uid,))  # fmt: skip
    assert page(client, cam.camera_id).text == before
    assert picture(client, cam.camera_id).content == drawn


def test_a_session_changes_nothing(client, cams):
    cam = cams[0].camera_id
    who = {k: v for k, v in headers("ana").items() if k.lower() == "cookie"}
    assert who and page(client, cam, headers=who).text == page(client, cam).text


def test_off_the_map_410_unknown_404_and_nothing_said(client, cams, pg_dsn):
    cam = cams[2].camera_id
    name = life.sheet(client, cam).json()["name"]
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("INSERT INTO hidden_cameras (camera_id) VALUES (%s)", (cam,))
        try:
            r = page(client, cam)
            assert r.status_code == client.get("/api/camera", params={"camera": cam}).status_code
            assert r.status_code == 410 and name not in r.text and 'og:image"' not in r.text
            assert 'id="texte"' in r.text  # the map opens all the same, and its sheet says so
            assert picture(client, cam).status_code == 410
        finally:
            conn.execute("DELETE FROM hidden_cameras WHERE camera_id = %s", (cam,))
    for unknown in ("n1", "x-nothing", "<script>x"):
        r = page(client, unknown)
        assert r.status_code == 404 and "<script>x" not in r.text and 'og:image"' not in r.text
        assert picture(client, unknown).status_code == 404
    assert "x-nothing" not in page(client, "x-nothing").text


def test_a_name_is_escaped():
    facts = {"name": '"><script>x</script>', "street": "<b>", "town": None, "shape": "dome",
             "owner": "public", "height_m": 3.5, "reach_m": 20, "added_by": "a&b"}  # fmt: skip
    out = camera_page.written((regions.ROOT / "web/index.html").read_text(), SITE, "n1", facts)
    assert "<script>x" not in out and "&lt;b&gt;" in out and "a&amp;b" in out
    assert "3,5 m de haut" in out


def test_past_the_queue_the_others_are_sent_back(client, cams):
    gate = camera_page.Gate(1, 1, 0.05)
    inside, leave = threading.Event(), threading.Event()

    def hold():
        with gate.turn():
            inside.set()
            leave.wait(5)

    t = threading.Thread(target=hold)
    t.start()
    inside.wait(5)
    with pytest.raises(camera_page.Busy), gate.turn():
        pass  # its wait is over
    leave.set()
    t.join()
    with gate.turn():
        pass


def test_past_the_queue_a_page_opens_the_map_all_the_same(client, cams, monkeypatch):
    """The page is asked again by its sheet; its picture has nothing else to show."""

    def full(_self):
        raise camera_page.Busy

    monkeypatch.setattr(camera_page.Gate, "turn", full)
    r = page(client, cams[0].camera_id)
    assert (r.status_code, r.headers["retry-after"], r.headers["cache-control"]) == (
        503, camera_page.RETRY_S, "no-store")  # fmt: skip
    assert "<h1>Caméra</h1>" in r.text and "og:image" not in r.text
    r = picture(client, cams[0].camera_id)
    assert (r.status_code, r.content) == (503, b"")
