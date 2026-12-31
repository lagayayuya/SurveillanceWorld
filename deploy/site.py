"""Render the site's Caddy file, and check what the site shows without a password. Host,
accounts and hashes come from the environment; the repository names no server. One
template, two modes (SITE_MODE, default preview):
  preview  everything behind the password (PREVIEW_ACCOUNTS), never indexed;
  public   open and indexable; /revue and /api/review/* alone behind a password
           (REVIEW_ACCOUNTS); HSTS; www.<host> redirects permanently to the bare host, and
           so does every address the site had before (OLD_HOSTS), but for /sw.js.

    python deploy/site.py render            # site file on stdout
    python deploy/site.py check <base-url> [--builds SERVED DATABASE] [--camera ID]
        # anonymous requests; exit 1 on any leak (preview: anything but a generic 401;
        # public: a missing header, a password asked outside the review paths or not on
        # them, www.<host> or an address of OLD_HOSTS not redirecting permanently to the host
        # with path and query, an old address's /sw.js not the stopping version, an AAAA
        # record for any of these names, an A record other than SITE_IP when set; both: an
        # answer without the site's Content-Security-Policy; public
        # without the index, SITE_INDEX not `on`: the register's data or search served, or
        # /registre/ not the map's page; public with the written pages, SITE_PAGES=on: a
        # commune, a département, a page of text, the sitemap, robots.txt, a picture,
        # --camera's page not served under its canonical address), or when the build id of
        # the served tiles/meta.json differs from the database's
The site file is the same with or without the index (SITE_INDEX): a register path is the
map's page either way, which opens the register only in a build with it.
"""

from __future__ import annotations

import os
import re
import socket
import ssl
import sys
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

TEMPLATE = Path(__file__).with_name("preview.caddy")
# What takes the site without network away from a browser (deploy/offline.sh), all that an old
# address still serves itself.
SW_OFF = Path(__file__).parents[1] / "web" / "sw" / "off.js"
VARS = ("PREVIEW_HOST", "PREVIEW_ROOT", "API_PORT")
MODES = ("preview", "public")
# What the password covers, and the accounts' variable, by mode.
GATED = {"preview": "*", "public": "/revue /revue.html /api/review/*"}
ACCOUNTS = {"preview": "PREVIEW_ACCOUNTS", "public": "REVIEW_ACCOUNTS"}
# Headers only one mode sends (the others are the template's own).
MODE_HEADERS = {
    "preview": ('X-Robots-Tag "noindex, nofollow, noarchive"',),
    "public": ('Strict-Transport-Security "max-age=31536000"',),
}
# Every answer carries them, in both modes; errors are answered again, bare (handle_errors).
HEADERS = {
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Permissions-Policy": "geolocation=(self), camera=(), microphone=()",
}
# The site's Content-Security-Policy (both modes, every answer: the map, the review, the
# register, the files, the API, the errors). One for all: /revue shares the map's address and
# its session cookie, so markup run on the map would act with the team's rights. Its own
# scripts, styles, fonts and API, and nothing written in a page: the pre-paints are files
# (web/public/*-prepaint.js), the template engine builds the DOM itself and sets styles through
# the CSSOM (web/src/go/dc.ts), MapLibre too. Images and workers from data: and blob: as well
# (the map's icons, its worker); no plugin, no <base>, never framed, forms to itself (signing
# in with OpenStreetMap is a navigation, not a form). web/bench/smoke-policy.mjs opens every
# screen under it.
CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self';"
    " img-src 'self' data: blob:; font-src 'self'; connect-src 'self';"
    " worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none';"
    " form-action 'self'"
)
# But /licences.txt, a plain text: Safari draws one with a style it writes in the page (its long
# lines folded), which the site's policy refuses. This path alone allows the styles written in a
# page, and nothing else at all: no script, no image, no request.
TEXT = "/licences.txt"
TEXT_CSP = (
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none';"
    " form-action 'none'"
)
# The gate's basic-auth users (not the API's accounts, which sign in with a session).
ACCOUNT_RE = re.compile(r"[A-Za-z0-9._-]{1,64}")
# A bare host name; with its scheme and port in the tests' local Caddy.
OLD_HOST_RE = re.compile(r"(?:http://)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?")
# Words that must never be readable without the password (case-insensitive): the project's
# names, plus the deployment's own words from SITE_FORBIDDEN (comma-separated, kept with the
# host outside the repository).
FORBIDDEN = ("la-carte", "lacarte", "la carte")
# Paths probed anonymously in preview mode, all behind the password: the page, a tile file,
# the API (read and write), the review page and its API, a missing file.
PROBES = (
    ("GET", "/"),
    ("GET", "/index.html"),
    ("GET", "/tiles/meta.json"),
    ("GET", "/api/"),
    ("GET", "/api/proposals?bbox=2.2,48.8,2.3,48.9"),
    ("POST", "/api/preview"),
    ("POST", "/api/contributions"),
    ("POST", "/api/review/suivi/undo"),
    ("GET", "/api/review/export.csv"),
    ("GET", "/revue"),
    ("GET", "/registre/"),
    ("GET", "/commune/69266"),
    ("GET", "/departement/69"),
    ("GET", "/camera/n1"),
    ("GET", "/sitemap.xml"),
    ("GET", "/robots.txt"),
    ("GET", "/no-such-file"),
)
# Public mode: what anyone reads, never a 401 (the page, a tile file, the API's reads, the
# review page's own sign-in, a missing file), and the review paths, behind the password.
OPEN_PROBES = (
    ("GET", "/"),
    ("GET", "/index.html"),
    ("GET", "/tiles/meta.json"),
    ("GET", "/api/proposals?bbox=2.2,48.8,2.3,48.9"),
    ("POST", "/api/session"),
    ("GET", TEXT),  # with its own policy
    ("GET", "/no-such-file"),
)
# Public mode with the index (SITE_INDEX=on): the register, open as the map is.
INDEX_PROBES = (
    ("GET", "/registre/"),
    ("GET", "/registre/commune/69283"),
    ("GET", "/data/registre/index.json"),
)
# Public mode without it (the default): the site file is the same (render ignores
# SITE_INDEX), so a register path still gets the map's page, which opens the map; its data
# and its API are not there.
NO_INDEX_PAGE = "/registre/"
NO_INDEX_GONE = (
    ("GET", "/data/registre/index.json"),
    ("GET", "/api/registre/recherche?q=camera"),
)
REVIEW_PROBES = (
    ("GET", "/revue"),
    ("GET", "/revue.html"),
    ("GET", "/api/review/contributions"),
    ("GET", "/api/review/export.csv"),
    ("POST", "/api/review/suivi/undo"),
)
# Public mode: asked of www.<host>, answered by a permanent redirect to the same path and
# query on the bare host.
WWW_PROBE = "/?page=sources&check=1"
PERMANENT = (301, 308)


def accounts(value: str, name: str = "PREVIEW_ACCOUNTS") -> str:
    """`name hash;name hash;...` -> one `name hash` line per account, for basic_auth."""
    lines = []
    for item in value.split(";"):
        parts = item.split()
        if not parts:
            continue
        if len(parts) != 2 or not ACCOUNT_RE.fullmatch(parts[0]):
            raise SystemExit(f"{name}: expected 'name hash;...', got {parts[0]!r}")
        lines.append(f"\t\t{parts[0]} {parts[1]}")
    if not lines:
        raise SystemExit(f"{name}: no account")
    return "\n".join(lines)


def site_mode(env: dict[str, str]) -> str:
    mode = env.get("SITE_MODE") or "preview"
    if mode not in MODES:
        raise SystemExit(f"SITE_MODE: preview or public, got {mode!r}")
    return mode


def www_site(host: str) -> tuple[str, str]:
    """The www name's site address and the bare URL it redirects to: `example.org` gives
    (`www.example.org`, `https://example.org`); a host written with its scheme and port
    (the tests' local Caddy) keeps them."""
    if "://" not in host:
        return f"www.{host}", f"https://{host}"
    scheme, rest = host.split("://", 1)
    return f"{scheme}://www.{rest}", host


def old_hosts(env: dict[str, str]) -> list[str]:
    """The addresses the site had before (OLD_HOSTS, separated by commas or spaces), without
    their www, which goes with each. The site's own refused: it would redirect to itself."""
    hosts = [h for h in re.split(r"[,\s]+", env.get("OLD_HOSTS", "")) if h]
    now = env.get("PREVIEW_HOST", "")
    for host in hosts:
        if not OLD_HOST_RE.fullmatch(host):
            raise SystemExit(f"OLD_HOSTS: not a host name: {host!r}")
        if host in (now, www_site(now)[0]) or www_site(host)[0] == now:
            raise SystemExit("OLD_HOSTS: holds the site's own address (PREVIEW_HOST)")
    return list(dict.fromkeys(hosts))


def render(env: dict[str, str] | None = None) -> str:
    env = dict(os.environ if env is None else env)
    env.setdefault("PREVIEW_ROOT", "/srv/preview/current")
    env.setdefault("API_PORT", "8791")
    # Beside the releases, never in one: deploy/offline.sh writes there.
    env["STOP_ROOT"] = str(Path(env["PREVIEW_ROOT"]).parent / "offline-stop")
    mode = site_mode(env)
    missing = [v for v in (*VARS, ACCOUNTS[mode]) if not env.get(v)]
    if missing:
        raise SystemExit(f"missing environment: {', '.join(missing)}")
    if not env["API_PORT"].isdigit():
        raise SystemExit("API_PORT must be a port number")
    env["GATE_ACCOUNTS"] = accounts(env[ACCOUNTS[mode]], ACCOUNTS[mode])
    env["GATED_PATHS"] = GATED[mode]
    env["CSP"], env["TEXT"], env["TEXT_CSP"] = CSP, TEXT, TEXT_CSP
    env["MODE_HEADERS"] = "\n".join(f"\t\t{h}" for h in MODE_HEADERS[mode])
    env["WWW_SITE"], env["BARE_URL"] = www_site(env["PREVIEW_HOST"])
    text = TEMPLATE.read_text()
    # The www redirect: public mode only (the preview's random host has no www).
    if mode != "public":
        text = re.sub(r"(?ms)\n^#public$.*?^#/public$\n?", "", text)
    old = old_hosts(env) if mode == "public" else []
    env["OLD_SITES"] = ", ".join(name for host in old for name in (host, www_site(host)[0]))
    if not old:
        text = re.sub(r"(?ms)\n^#old$.*?^#/old$\n?", "", text)
    out = re.sub(r"\$\{(\w+)\}", lambda m: env[m.group(1)], text)
    # Comments of the template may say what the site is; the rendered file keeps none.
    return "\n".join(line for line in out.splitlines() if not line.lstrip().startswith("#")) + "\n"


def forbidden() -> tuple[str, ...]:
    extra = os.environ.get("SITE_FORBIDDEN", "").split(",")
    return FORBIDDEN + tuple(w.strip().lower() for w in extra if w.strip())


def leaks(text: str) -> list[str]:
    low = text.lower()
    return [w for w in forbidden() if w in low]


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect is an answer to check, never followed (it raises HTTPError instead)."""

    def redirect_request(self, *_args, **_kwargs):
        return None


OPENER = urllib.request.build_opener(_NoRedirect)


def anonymous(
    url: str, method: str = "GET", host: str | None = None
) -> tuple[int, dict[str, str], bytes]:
    """One request without the password; `host` sends another Host header (the tests ask
    a local Caddy for a site name)."""
    body = b"{}" if method in ("POST", "PUT") else None
    headers = {"User-Agent": "preview-check", "Content-Type": "application/json"}
    if host:
        headers["Host"] = host
    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        with OPENER.open(req, timeout=10) as r:  # noqa: S310 (our own host)
            return r.status, dict(r.headers.items()), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers.items()), e.read()


def certificate_names(base: str) -> str:
    """Subject and alternative names of the certificate served for the host."""
    host = urlsplit(base).hostname or ""
    ctx = ssl.create_default_context()
    with (
        socket.create_connection((host, urlsplit(base).port or 443), timeout=10) as sock,
        ctx.wrap_socket(sock, server_hostname=host) as tls,
    ):
        cert = tls.getpeercert() or {}
    return repr(cert.get("subject", ())) + repr(cert.get("subjectAltName", ()))


def addresses(host: str, family: int) -> list[str]:
    """The host's addresses of one family as the system resolver gives them (none: []).
    Run from the Mac: a DNS64 network would synthesize AAAA records (64:ff9b::/96), and a
    mapped address (::ffff:a.b.c.d) is an A record, so neither counts."""
    try:
        infos = socket.getaddrinfo(host, 443, family, socket.SOCK_STREAM)
    except socket.gaierror:
        return []
    found = {info[4][0] for info in infos}
    return sorted(a for a in found if not a.startswith(("::ffff:", "64:ff9b::")))


def is_ip(host: str) -> bool:
    try:
        socket.inet_pton(socket.AF_INET6 if ":" in host else socket.AF_INET, host)
    except OSError:
        return False
    return True


def dns_problems(host: str, site_ip: str | None, resolve=addresses) -> list[str]:
    """IPv4 only, for the host and its www: an AAAA record would send visitors to an
    address nothing serves; the A record is the site's own address (SITE_IP, Caddy's
    default_bind), when given."""
    problems = []
    for name in (host, f"www.{host}"):
        if v6 := resolve(name, socket.AF_INET6):
            problems.append(f"DNS: AAAA record(s) for {name}: {', '.join(v6)}")
        if site_ip and (v4 := resolve(name, socket.AF_INET)) != [site_ip]:
            problems.append(f"DNS: A record(s) for {name}: {v4}, expected [{site_ip!r}]")
    return problems


def moved_problems(who: str, name: str, base: str, fetch=anonymous) -> list[str]:
    """`name` (a URL without path) answers a permanent redirect to the bare host, path and
    query kept, bare (no Server header), over a certificate valid for that name (the HTTPS
    request verifies it). `who` opens each problem."""
    try:
        status, raw, body = fetch(name + WWW_PROBE)
    except OSError as e:  # no address, refused, a certificate not valid for the name
        return [f"{who}: {name} unreachable: {e}"]
    headers = {k.lower(): v for k, v in raw.items()}
    problems = []
    if status not in PERMANENT:
        problems.append(f"{who}: status {status}, expected a permanent redirect {PERMANENT}")
    if (location := headers.get("location")) != base + WWW_PROBE:
        problems.append(f"{who}: Location {location!r}, expected {base + WWW_PROBE!r}")
    if "server" in headers:
        problems.append(f"{who}: Server header {headers['server']!r}")
    if leaks(body.decode("utf-8", "replace")):
        problems.append(f"{who}: body names {leaks(body.decode('utf-8', 'replace'))}")
    return problems


def www_problems(base: str, fetch=anonymous) -> list[str]:
    parts = urlsplit(base)
    return moved_problems("www", parts._replace(netloc=f"www.{parts.netloc}").geturl(), base, fetch)


def old_problems(base: str, host: str, fetch=anonymous) -> list[str]:
    """An address the site had, and its www: both redirect, and both serve the stopping
    version at /sw.js themselves, whole and asked again each time — a redirected one is
    refused by the browsers, which would keep the old site."""
    problems = []
    for name in (host, www_site(host)[0]):
        url = name if "://" in name else f"https://{name}"
        who = f"old address {urlsplit(url).hostname}"
        if found := moved_problems(who, url, base, fetch):
            problems += found
            continue
        status, raw, body = fetch(url + "/sw.js")
        headers = {k.lower(): v for k, v in raw.items()}
        if status != 200 or body != SW_OFF.read_bytes():
            problems.append(f"{who}: /sw.js is not the stopping version (status {status})")
        elif "javascript" not in headers.get("content-type", ""):
            problems.append(f"{who}: /sw.js is {headers.get('content-type')!r}, not a program")
        elif headers.get("cache-control") != "no-cache":
            problems.append(f"{who}: /sw.js Cache-Control {headers.get('cache-control')!r}")
    return problems


def gate_problems(path: str, status: int, headers: dict[str, str], body: bytes) -> list[str]:
    """A password asked as Caddy asks it, and nothing else said: status, realm, no name."""
    problems = []
    if status != 401:
        problems.append(f"{path}: status {status}, expected 401")
    auth = headers.get("www-authenticate", "")
    if not re.fullmatch(r'Basic realm="restricted"', auth):
        problems.append(f"{path}: authenticate header {auth!r}")
    head = "\n".join(f"{k}: {v}" for k, v in headers.items())
    for where, text in (("headers", head), ("body", body.decode("utf-8", "replace"))):
        if leaks(text):
            problems.append(f"{path}: {where} name {leaks(text)}")
    return problems


def header_problems(mode: str, path: str, status: int, headers: dict[str, str]) -> list[str]:
    problems = []
    if "server" in headers:
        problems.append(f"{path}: Server header {headers['server']!r}")
    # The policy on every answer, an error's too (set outside the header block, below).
    csp = headers.get("content-security-policy")
    text = path.split("?")[0] == TEXT
    if csp != (TEXT_CSP if text else CSP):
        whose = "a plain text's" if text else "the site's"
        problems.append(f"{path}: Content-Security-Policy {csp!r}, expected {whose}")
    if status >= 400:  # an error is answered again by handle_errors, empty and bare
        return problems
    want = {k.lower(): v for k, v in HEADERS.items()}
    if mode == "public":
        want["strict-transport-security"] = "max-age=31536000"
        if path.startswith("/camera/"):  # a page to share, never listed
            want["x-robots-tag"] = "noindex"
        elif "x-robots-tag" in headers:
            problems.append(f"{path}: X-Robots-Tag {headers['x-robots-tag']!r} (not indexable)")
    else:
        want["x-robots-tag"] = "noindex, nofollow, noarchive"
    for name, value in want.items():
        if headers.get(name) != value:
            problems.append(f"{path}: {name} {headers.get(name)!r}, expected {value!r}")
    return problems


def page_problems(base: str, camera: str | None, fetch=anonymous) -> list[str]:
    """The written pages (lacarte-pages) as an engine reads them: robots.txt leads to the sitemap,
    the sitemap to a département's and a commune's page, each under the canonical address it says,
    whatever name its code is asked with; its picture comes; a camera's page too, not listed."""
    problems = []

    def get(path: str, want: int = 200) -> tuple[dict[str, str], str]:
        status, raw, body = fetch(base + path, "GET")
        headers = {k.lower(): v for k, v in raw.items()}
        if status != want:
            problems.append(f"{path}: status {status}, expected {want}")
        problems.extend(header_problems("public", path, status, headers))
        return headers, body.decode("utf-8", "replace")

    def canonical(path: str, asked: str | None = None) -> str:
        _, page = get(asked or path)
        if f'<link rel="canonical" href="{base}{path}" />' not in page:
            problems.append(f"{asked or path}: canonical address is not {path}")
        return page

    _, robots = get("/robots.txt")
    if f"Sitemap: {base}/sitemap.xml" not in robots or "revue" in robots:
        problems.append("/robots.txt: no sitemap, or names /revue")
    _, sitemap = get("/sitemap.xml")
    listed = re.findall(rf"<loc>{re.escape(base)}(/[^<]*)</loc>", sitemap)
    for kind in ("departement", "commune"):
        path = next((p for p in listed if p.startswith(f"/{kind}/")), None)
        if path is None:
            problems.append(f"/sitemap.xml: no {kind}")
            continue
        page = canonical(path)
        canonical(path, f"/{kind}/autre-nom-{path.rpartition('-')[2]}")
        get(f"/{kind}/{'00' if kind == 'departement' else '00000'}", 404)
        picture = re.search(rf'og:image" content="{re.escape(base)}(/[^"]+)"', page)
        if picture is None:
            problems.append(f"{path}: no picture")
        elif get(picture[1])[0].get("content-type") != "image/png":
            problems.append(f"{picture[1]}: not a picture")
    canonical("/sources")
    canonical("/")
    if camera:
        canonical(f"/camera/{camera}")
    return problems


def check(
    base: str,
    builds: tuple[str, str] | None = None,
    mode: str = "preview",
    site_ip: str | None = None,
    resolve=addresses,
    fetch=anonymous,
    index: bool = True,
    old: tuple[str, ...] | list[str] = (),
    pages: bool = False,
    camera: str | None = None,
) -> list[str]:
    """Problems seen by someone without the password, and a build mismatch between the
    served tiles and the participation database; empty when all is well. `resolve(host,
    family)` gives the host's addresses, `fetch(url, method)` makes a request (tests pass
    their own: no network, a local Caddy). `index`: the site holds the index (SITE_INDEX);
    in public mode its register is then open, otherwise nothing of it is served. `old`: the
    addresses the site had (OLD_HOSTS), public mode only. `pages`: the release has its written
    pages (page_problems), `camera` one whose page is asked for."""
    base = base.rstrip("/")
    problems = []
    if builds is not None and builds[0] != builds[1]:
        problems.append(f"build: tiles/meta.json {builds[0]!r} != database {builds[1]!r}")
    if leaks(base):
        problems.append(f"host name: {leaks(base)}")
    host = urlsplit(base).hostname or ""
    if mode == "public" and not is_ip(host):
        problems += dns_problems(host, site_ip, resolve)
        problems += www_problems(base, fetch)
        for was in old:
            name = urlsplit(was if "://" in was else f"https://{was}").hostname or ""
            problems += dns_problems(name, site_ip, resolve)
            problems += old_problems(base, was, fetch)
    if base.startswith("https://"):
        names = certificate_names(base)
        if leaks(names):
            problems.append(f"certificate: {leaks(names)}")
    gated = PROBES if mode == "preview" else REVIEW_PROBES
    opened: tuple[tuple[str, str], ...] = ()
    if mode == "public":
        opened = (*OPEN_PROBES, *(INDEX_PROBES if index else NO_INDEX_GONE))
        if not index:
            opened += (("GET", NO_INDEX_PAGE),)
    answers = {}
    for method, path in (*gated, *opened):
        status, raw, body = fetch(base + path, method)
        answers[path] = (status, body)
        headers = {k.lower(): v for k, v in raw.items()}
        problems += header_problems(mode, path, status, headers)
        if (method, path) in gated:
            problems += gate_problems(path, status, headers, body)
        elif status == 401 or "www-authenticate" in headers:
            # The site itself is open: a password asked here would lock everyone out.
            problems.append(f"{path}: status {status}, a password asked outside /revue")
    if mode == "public" and pages:
        problems += page_problems(base, camera, fetch)
    if mode == "public" and not index:
        for _, path in NO_INDEX_GONE:
            if answers[path][0] != 404:
                problems.append(f"{path}: status {answers[path][0]}, expected 404 (no index)")
        if answers[NO_INDEX_PAGE] != answers["/"] or answers["/"][0] != 200:
            problems.append(f"{NO_INDEX_PAGE}: not the map's page (no index)")
    return problems


def main(argv: list[str]) -> int:
    if argv[:1] == ["render"]:
        sys.stdout.write(render())
        return 0
    camera = None
    if argv[:1] == ["check"] and argv[-2:-1] == ["--camera"]:
        camera, argv = argv[-1] or None, argv[:-2]
    if argv[:1] == ["check"] and len(argv) in (2, 5) and (len(argv) == 2 or argv[2] == "--builds"):
        mode = site_mode(dict(os.environ))
        problems = check(argv[1], (argv[3], argv[4]) if len(argv) == 5 else None, mode,
                         os.environ.get("SITE_IP") or None,
                         index=os.environ.get("SITE_INDEX") == "on",
                         pages=os.environ.get("SITE_PAGES") == "on", camera=camera,
                         old=old_hosts(dict(os.environ)))  # fmt: skip
        for p in problems:
            print(p, file=sys.stderr)
        moved = ", the old addresses too" if os.environ.get("OLD_HOSTS") else ""
        ok = {"preview": "anonymous view: generic 401 only",
              "public": "public view: open, headers set, /revue behind its password, "
                        f"www redirected{moved}"}  # fmt: skip
        print(ok[mode] if not problems else "PROBLEM", file=sys.stderr)
        return 1 if problems else 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
