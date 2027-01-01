"""The text of a commune's and a département's page (catalogue `lieu.*`), as HTML: what is read
before the map shows, without it, by the engines and by a screen reader."""

from __future__ import annotations

from datetime import date

from lacarte_pages import places
from lacarte_pages.catalogue import day, number, t, texts
from lacarte_pages.facts import LEAST
from lacarte_pages.shell import esc


def kind_words(kinds: dict[str, int]) -> str:
    """« Tube 368 · demi-boule 203 · inconnue 68 »: the most common first, the unknown last."""
    order = sorted(kinds, key=lambda k: (k == "unknown", -kinds[k], k))
    said = " · ".join(f"{t(f'go.commune.kind.{k}')}\u00a0{number(kinds[k])}" for k in order)
    return said[:1].upper() + said[1:]


def link(href: str, words: str) -> str:
    return f'<a href="{esc(href)}">{esc(words)}</a>'


def table(heads: list[str], rows: list[list[str]], label: str, named: bool = True) -> str:
    """Rows of HTML cells; `named`: a row's first cell names it."""
    out = [f'<table aria-label="{esc(label)}"><thead><tr>']
    out += [f'<th scope="col">{esc(h)}</th>' for h in heads]
    out.append("</tr></thead><tbody>")
    for row in rows:
        cells = [
            f'<th scope="row">{c}</th>' if named and i == 0 else f"<td>{c}</td>"
            for i, c in enumerate(row)
        ]
        out.append(f"<tr>{''.join(cells)}</tr>")
    out.append("</tbody></table>")
    return "".join(out)


def lead(f: dict, where: str, on: date) -> str:
    said = [t("lieu.count", n=f["cameras"], where=where, date=day(on))]
    if f["per_1000"]:
        said.append(t("lieu.per_1000", n=f["per_1000"]))
    said.append(t("lieu.share", n=f["cameras"], share=f["share"]))
    return f"<p>{esc(' '.join(said))}</p>"


def owners(f: dict) -> str:
    title = t("lieu.who")
    heads = [t(f"lieu.who.{k}") for k in ("public", "private", "unknown")]
    row = [number(f[k]) for k in ("public", "private", "unknown")]
    return f"<h2>{esc(title)}</h2>{table(heads, [row], title, named=False)}"


def shapes(f: dict) -> str:
    return f"<h2>{esc(t('lieu.shape'))}</h2><p>{esc(kind_words(f['kinds']))}</p>"


def area_rows(facts: dict, rows: list[list]) -> list[list[str]]:
    """[code, cameras, per 1 000] as cells: the name leads to the place."""
    return [
        [
            link(places.path(code, facts["names"][code]), facts["names"][code]),
            number(cameras),
            number(each, 1) if each else "",
        ]
        for code, cameras, each in rows
    ]


def around(facts: dict, title: str, col: str, rows: list[list]) -> str:
    if not rows:
        return ""
    heads = [t(f"lieu.col.{col}"), t("lieu.col.cameras"), t("lieu.col.per_1000")]
    return f"<h2>{esc(title)}</h2>{table(heads, area_rows(facts, rows), title)}"


def foot(links: list[tuple[str, str]]) -> str:
    items = "".join(f"<li>{link(h, w)}</li>" for h, w in links)
    return f'<p>{esc(t("lieu.missing"))}</p><ul class="txl">{items}</ul>'


def upper(text: str) -> str:
    return text[:1].upper() + text[1:]


def at(f: dict, zoom: int) -> str:
    lon, lat = f["centre"]
    return f"#{zoom}/{lat:.5f}/{lon:.5f}"


def its_own_dep(code: str, f: dict) -> bool:
    """Paris, and its arrondissements: their département says nothing more."""
    return places.city_of(code) == "75056"


def commune_where(code: str, f: dict, brackets: bool = False) -> str:
    """« à Villeurbanne, dans le Rhône », or « à Villeurbanne (Rhône) »."""
    at_it = places.at_place(f["name"])
    if its_own_dep(code, f):
        return at_it
    return at_it + (f" ({f['dep_name']})" if brackets else f", {t('lieu.in.' + f['dep'])}")


def commune(facts: dict, code: str) -> str:
    f = facts["communes"][code]
    parts = [
        [p, facts["communes"][p]["cameras"], facts["communes"][p]["per_1000"]]
        for p in f["parts"]
        if p in facts["communes"]
    ]
    streets = "".join(f"<li>{esc(name)}, {number(n)}</li>" for name, n in f["streets"])
    dep = facts["departements"][f["dep"]]
    return "\n".join(
        x
        for x in [
            f"<h1>{esc(t('lieu.h1', where=places.at_place(f['name'])))}</h1>",
            lead(f, commune_where(code, f), date.fromisoformat(facts["date"])),
            owners(f),
            shapes(f),
            f"<h2>{esc(t('lieu.streets'))}</h2><ol>{streets}</ol>" if streets else "",
            around(facts, t("lieu.arrondissements"), "arrondissement", ranked(parts)),
            around(facts, t("lieu.around"), "commune", f["around"]),
            foot([
                (f"/{at(f, 13)}", t("lieu.link.map")),
                (f"/?ajouter{at(f, 15)}", t("lieu.link.add")),
                (places.path(f["dep"], dep["name"]), upper(t(f"lieu.dep.{f['dep']}"))),
                ("/sources", t("lieu.link.sources")),
            ]),
        ]
        if x
    )  # fmt: skip


def ranked(rows: list[list]) -> list[list]:
    return sorted(rows, key=lambda r: (-r[1], r[0]))


def listed(facts: dict, dep: str) -> tuple[str, list[list]]:
    """What a département's page lists: its communes with a page, a city standing for its
    arrondissements; Paris, its arrondissements (go/commune/model.ts areaRows)."""
    own = {c: f for c, f in facts["communes"].items() if f["dep"] == dep}
    one_city = dep == "75"
    keep = [c for c in own if (places.city_of(c) != c) == one_city]
    rows = ranked([[c, own[c]["cameras"], own[c]["per_1000"]] for c in keep])
    return ("arrondissement" if one_city else "commune"), rows


def departement(facts: dict, dep: str) -> str:
    f = facts["departements"][dep]
    where = t(f"lieu.in.{dep}")
    col, rows = listed(facts, dep)
    assert all(r[1] >= LEAST for r in rows)
    return "\n".join(
        x
        for x in [
            f"<h1>{esc(t('lieu.h1', where=where))}</h1>",
            lead(f, where, date.fromisoformat(facts["date"])),
            owners(f),
            shapes(f),
            around(facts, t(f"lieu.{col}s"), col, rows),
            foot([
                (f"/{at(f, 9)}", t("lieu.link.map")),
                (f"/?ajouter{at(f, 15)}", t("lieu.link.add")),
                ("/sources", t("lieu.link.sources")),
            ]),
        ]
        if x
    )  # fmt: skip


def image_words(f: dict) -> str:
    return t("lieu.image_alt", name=f["name"], n=f["cameras"], share=f["share"])


def app() -> str:
    return texts()["app.name"]
