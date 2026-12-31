"""The site's written pages, put into its build after `vite build` (deploy/deploy.sh): one per
commune of five cameras or more, one per département, « le projet » and the four of the site's
own texts, each the map's page with its title, its address, its picture and its text; then what
tells the engines: sitemap.xml, robots.txt, the public key of the changes' notice (notice.py).

    dist/commune/69266.html     the page of a commune, by its code (deploy/preview.caddy answers
                                /commune/<anything>-69266 with it)
    dist/commune/69001.none     a commune that exists and has no page: the map's page answers
    dist/departement/69.html
    dist/projet.html, sources.html, …
    dist/partage/<digest>.png   the pictures (draw.py)

The build in place is read, nothing of it computed again; what takes time (facts.py, draw.py) is
kept in the work folder under the build's id.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from xml.sax.saxutils import escape

from lacarte_pages import facts as places_facts
from lacarte_pages import notice, places, shell, text
from lacarte_pages.catalogue import t

WEB = Path(__file__).parents[2] / "web"
PICTURE = (1200, 630)
PICTURES = "partage"


def texts(armorial: bool) -> list[dict]:
    """The pages of text, as the site's own code composes them (web/scripts/page-texts.ts), with
    the build's variables (VITE_CONTACT_EMAIL, VITE_SITE_INDEX) from the environment."""
    done = subprocess.run(
        ["node", "scripts/page-texts.ts"],
        cwd=WEB,
        env={**os.environ, "ARMORIAL": "on" if armorial else "off"},
        capture_output=True,
        text=True,
        check=False,
    )
    if done.returncode:
        raise SystemExit(f"page-texts: {done.stderr.strip()}")
    return json.loads(done.stdout)


def has_armorial(dist: Path) -> bool:
    """Drawings of Armorial de France among the coats of arms served (go/pages/legal.ts)."""
    credits = dist / "data" / "blasons" / "attributions.json"
    return credits.exists() and '"armorial"' in credits.read_text(encoding="utf-8")


def _place(it: dict, shell_html: str, site: str, code: str, picture: Path | None) -> str:
    """The page of a commune (five signs) or of a département."""
    big = len(code) == 2
    f = it["departements" if big else "communes"][code]
    home = ("/", text.app())
    if big:
        where = short = t(f"lieu.in.{code}")
        body, steps = text.departement(it, code), [home]
    else:
        where, short = text.commune_where(code, f, brackets=True), places.at_place(f["name"])
        body, steps = text.commune(it, code), [home]
        dep, city = f["dep"], places.city_of(code)
        steps.append((places.path(dep, it["departements"][dep]["name"]),
                      it["departements"][dep]["name"]))  # fmt: skip
        if city != code:
            steps.append((places.path(city, it["names"][city]), it["names"][city]))
    path = places.path(code, f["name"])
    steps.append((path, f["name"]))
    image = None
    if picture:
        image = (f"/{PICTURES}/{picture.name}", *PICTURE, "image/png", text.image_words(f))
    return shell.page(
        shell_html,
        site=site,
        path=path,
        at=f"/{'departement' if big else 'commune'}/{code}",
        title=t("lieu.title", where=short),
        description=t("lieu.description", n=f["cameras"], where=where),
        body=body,
        image=image,
        crumbs=shell.breadcrumb(site, [(name, at) for at, name in steps]),
    )


def sitemap(site: str, dated: list[str], others: list[str], day: str) -> str:
    """The addresses with a page, the places' dated by the data they say."""
    rows = [f"<url><loc>{escape(site + p)}</loc><lastmod>{day}</lastmod></url>" for p in dated]
    rows += [f"<url><loc>{escape(site + p)}</loc></url>" for p in others]
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(rows)
        + "\n</urlset>\n"
    )


def robots(site: str) -> str:
    """Open to all, the assistants' robots too; the API holds nothing to read."""
    return f"User-agent: *\nDisallow: /api/\n\nSitemap: {site}/sitemap.xml\n"


def _fresh(folder: Path) -> Path:
    if folder.exists():
        shutil.rmtree(folder)
    folder.mkdir(parents=True)
    return folder


def _link(source: Path, dest: Path) -> None:
    """The same file, its time kept: the server's copy is not sent again (rsync)."""
    try:
        os.link(source, dest)
    except OSError:
        shutil.copy2(source, dest)


def run(build_dir: Path, dist: Path, site: str, work: Path, pictures: bool = True) -> dict:
    """Writes the pages into `dist`; what was written, counted."""
    shell.checked_site(site)
    build_dir, dist, work = Path(build_dir), Path(dist), Path(work)
    shell_html = (dist / "index.html").read_text(encoding="utf-8")
    own = places_facts.with_page(build_dir)
    drawn: dict[str, Path] = {}
    # The figures beside the pictures: each takes its time the first time.
    with ProcessPoolExecutor(1) as beside:
        reading = beside.submit(places_facts.load, build_dir, work)
        if pictures:
            from lacarte_pages import draw

            drawn = draw.all(build_dir, own, work / PICTURES)
        it = reading.result()
    if own != [*it["departements"], *it["communes"]]:
        raise SystemExit("the figures kept are not this build's: remove the work folder")

    folder = _fresh(dist / PICTURES)
    for name in {p.name for p in drawn.values()}:
        _link(work / PICTURES / name, folder / name)
    folders = {n: _fresh(dist / d) for n, d in ((5, "commune"), (2, "departement"))}
    said: dict[str, str] = {}
    for code in own:
        page = _place(it, shell_html, site, code, drawn.get(code))
        f = it["communes"].get(code) or it["departements"][code]
        said[places.path(code, f["name"])] = _print(page)
        (folders[len(code)] / f"{code}.html").write_text(page, encoding="utf-8")
    # Their time is the build's: an empty file already on the server is not sent again.
    when = (build_dir / "areas.parquet").stat().st_mtime
    without = [c for c in it["names"] if c not in it["communes"]]
    for code in without:
        mark = folders[5] / f"{code}.none"
        mark.touch()
        os.utime(mark, (when, when))

    written = texts(has_armorial(dist))
    for w in written:
        page = shell.page(
            shell_html,
            site=site,
            path=w["path"],
            at=w["path"],
            title=w["title"],
            description=w["description"],
            body=w["html"],
            image=_own_image(shell_html, site),
            crumbs=shell.breadcrumb(site, [(text.app(), "/"), (w["name"], w["path"])]),
        )
        said[w["path"]] = _print(page)
        (dist / f"{w['path'][1:]}.html").write_text(page, encoding="utf-8")

    dated = ["/"] + [p for p in said if p.startswith(("/departement/", "/commune/"))]
    listed = sitemap(site, dated, [w["path"] for w in written], it["date"])
    (dist / "sitemap.xml").write_text(listed, encoding="utf-8")
    (dist / "robots.txt").write_text(robots(site), encoding="utf-8")
    key = notice.key_of(site)
    (dist / f"{key}.txt").write_text(key, encoding="utf-8")
    # What each page says, for the notice to know the changed ones; not of the site.
    notice.keep(work, site, {"/": f"{it['date']}", **said})
    return {
        "communes": len(it["communes"]),
        "departements": len(it["departements"]),
        "without": len(without),
        "texts": len(written),
        "pictures": len({p.name for p in drawn.values()}),
        "build_id": it["build_id"],
    }


def _own_image(shell_html: str, site: str) -> tuple[str, int, int, str, str]:
    return ("/og.jpg", *PICTURE, "image/jpeg", t("share.image_alt"))


def _print(page: str) -> str:
    """A page's digest without the names of the build's scripts: they change at every build."""
    head = shell.TITLE.search(page)
    main = shell.MAIN.search(page)
    parts = [head[0] if head else "", *shell.OWN.findall(page), main[0] if main else ""]
    return hashlib.sha256("\n".join(parts).encode()).hexdigest()[:16]
