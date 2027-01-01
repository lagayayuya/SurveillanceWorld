"""A page of its own made from the map's (web/dist/index.html, as built): its title, what its links
show, its address, and its text in place of the welcome's. Nothing else changes, the page's scripts
open the map on the address as they do on « / ». Shared by the deploy (site.py) and by the API's
camera page (lacarte.api.camera_page), so it reads nothing and imports nothing but the standard
library.
"""

from __future__ import annotations

import html
import json
import re

TITLE = re.compile(r"<title>.*?</title>", re.S)
# What one page alone may say; og:type, og:locale and og:site_name are the site's.
OWN = re.compile(
    r'\s*<meta (?:name="(?:description|robots)"'
    r'|property="og:(?:title|description|url|image)(?::\w+)?")[^>]*>'
    r'|\s*<link rel="canonical"[^>]*>',
    re.S,
)
MAIN = re.compile(r'<main id="texte".*?</main>', re.S)
SITE = re.compile(r"https?://[a-z0-9.-]+(:\d+)?")


def esc(text: str) -> str:
    return html.escape(text, quote=True)


def checked_site(site: str) -> str:
    if not SITE.fullmatch(site):
        raise ValueError(f"the site's address: https://<host> expected, got {site!r}")
    return site


def data(value: object) -> str:
    """JSON for a <script type="application/ld+json">: no sign that could end it."""
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    return text.replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")


def breadcrumb(site: str, steps: list[tuple[str, str]]) -> str:
    """The page's place in the site, for the engines: (name, path) from the welcome down."""
    items = [
        {"@type": "ListItem", "position": i, "name": name, "item": site + path}
        for i, (name, path) in enumerate(steps, start=1)
    ]
    return data(
        {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": items}
    )


def page(
    shell: str,
    *,
    site: str,
    path: str,
    at: str,
    title: str,
    description: str,
    body: str,
    image: tuple[str, int, int, str, str] | None = None,
    crumbs: str | None = None,
    hidden: bool = False,
) -> str:
    """`path` is the page's address, `at` the screen it is the text of (paths.ts screenOf),
    `body` its text (HTML), `image` (path, width, height, type, words), `hidden` for a page no
    engine lists."""
    url = esc(checked_site(site) + path)
    head = [
        f"<title>{esc(title)}</title>",
        f'<meta name="description" content="{esc(description)}" />',
        f'<link rel="canonical" href="{url}" />',
        f'<meta property="og:title" content="{esc(title)}" />',
        f'<meta property="og:description" content="{esc(description)}" />',
        f'<meta property="og:url" content="{url}" />',
    ]
    if hidden:
        head.append('<meta name="robots" content="noindex" />')
    if image:
        src, width, height, kind, words = image
        head += [
            f'<meta property="og:image" content="{esc(site + src)}" />',
            f'<meta property="og:image:type" content="{kind}" />',
            f'<meta property="og:image:width" content="{width}" />',
            f'<meta property="og:image:height" content="{height}" />',
            f'<meta property="og:image:alt" content="{esc(words)}" />',
        ]
    if crumbs:
        head.append(f'<script type="application/ld+json">{crumbs}</script>')
    out = OWN.sub("", shell)
    out, titles = TITLE.subn(lambda _: "\n    ".join(head), out, count=1)
    main = f'<main id="texte" class="txt" data-at="{esc(at)}">\n{body.strip()}\n</main>'
    out, mains = MAIN.subn(lambda _: main, out, count=1)
    if not (titles and mains):
        raise ValueError('the map\'s page has no <title> or no <main id="texte">')
    return out
