"""The API of smoke-parcours.mjs: web/bench/states/apiserver.py (the throwaway database, its
accounts) with a fake OpenStreetMap beside it, so that a person signs in by the site's own
button. tests/fakeosm.py serves no authorization page; this one adds it: a field for the
OpenStreetMap name and « Autoriser », a redirect back to the API's callback. The same name is
always the same OpenStreetMap user. Never openstreetmap.org.

    uv run python web/bench/parcours/apiserver.py [web/bench/states/apiserver.py's options]
    uv run python web/bench/parcours/apiserver.py --osm-only --client ID --secret S

With --osm-only the fake alone runs and says its address: for a site served by something
else (its API started with OSM_DEV_URL set to it, and this client and secret).
"""

from __future__ import annotations

import hashlib
import html
import os
import runpy
import sys
import time
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tests"))

import fakeosm  # noqa: E402

PAGE = """<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>OpenStreetMap (factice)</title></head><body>
<h1>OpenStreetMap (factice)</h1>
<p>Autoriser l'application à lire votre identité ?</p>
<form action="/oauth2/allow" method="get">
<input type="hidden" name="request" value="{request}">
<p><label>Nom OpenStreetMap <input id="osm-name" name="name" autocomplete="off"
style="font-size:16px"></label></p>
<p><button id="osm-allow" type="submit" style="min-height:44px">Autoriser</button></p>
</form></body></html>"""


class SignInOsm(fakeosm.FakeOsm):
    def handler(self):
        fake = self
        base = super().handler()

        class Handler(base):
            def do_GET(self):  # noqa: N802
                parts = urlsplit(self.path)
                if parts.path == "/oauth2/authorize":
                    page = PAGE.format(request=html.escape(parts.query, quote=True))
                    return self.raw(200, "text/html; charset=utf-8", page.encode())
                if parts.path == "/oauth2/allow":
                    query = {k: v[0] for k, v in parse_qs(parts.query).items()}
                    name = query["name"]
                    sub = int(hashlib.sha1(name.encode()).hexdigest()[:12], 16)
                    grant = fake.authorize(
                        f"{fake.url}/oauth2/authorize?{query['request']}", sub, name
                    )
                    back = urlencode({"code": grant["code"], "state": grant["state"]})
                    self.send_response(302)
                    self.send_header("Location", f"{grant['redirect_uri']}?{back}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return None
                return super().do_GET()

        return Handler


def main() -> None:
    argv = sys.argv[1:]
    if "--osm-only" in argv:
        fakeosm.CLIENT_ID = argv[argv.index("--client") + 1]
        fakeosm.CLIENT_SECRET = argv[argv.index("--secret") + 1]
        print(SignInOsm().url, flush=True)
        while True:
            time.sleep(3600)
    osm = SignInOsm()
    os.environ.update(
        OSM_LOGIN_SERVER="dev",
        OSM_DEV_URL=osm.url,
        OSM_DEV_CLIENT_ID=fakeosm.CLIENT_ID,
        OSM_DEV_CLIENT_SECRET=fakeosm.CLIENT_SECRET,
    )
    states = ROOT / "web" / "bench" / "states" / "apiserver.py"
    sys.argv = [str(states), *argv]
    runpy.run_path(str(states), run_name="__main__")


if __name__ == "__main__":
    main()
