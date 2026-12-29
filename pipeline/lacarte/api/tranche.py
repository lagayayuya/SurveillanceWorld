"""« À trancher », on the team page: one item opened (the list is lacarte.api.suivi.watch, which
carries no field). Its sheet says what there is to choose from, with each camera as the map
draws it (lacarte.api.views):

- `duplicate`: both cameras side by side, line by line, who said each and when, and for each
  one that may stay what it would take from the other (lacarte.api.merging);
- `removal`: who no longer saw it, who did, what OpenStreetMap says, what the camera bears;
- `disagreement`: the opinions on one line, OpenStreetMap's among them, each with its field;
- `burst`: an account's day, its points on the map, its streets;
- `name`: the camera's name today, the one proposed, why it waits.

Never a camera's position from who asked, never a time of day."""

from collections import Counter, defaultdict
from datetime import date
from types import ModuleType
from typing import Annotated

from fastapi import Depends, Query

from lacarte import participation
from lacarte.api import changes, live, merging, places, state, suivi, views, written
from lacarte_jeu import names as jeu_names

STREETS = 3  # the streets a burst names, the others together
POINTS_MAX = 2000

# The day she said it: a request granted, then put back to decide, was not said that day.
WHO_COLS = f"a.id::text, a.pseudonym, c.on_site IS TRUE, {suivi.SEEN}"


def by(row) -> dict:
    """(account id, pseudonym, on site, day) as a sheet says who; None: a deleted account."""
    aid, pseudonym, on_site, day = row
    return {"account": {"id": aid, "pseudonym": pseudonym} if aid else None,
            "on_site": on_site, "day": day.isoformat()}  # fmt: skip


def sayers(conn, uuids) -> dict[str, dict]:
    return {u: by(r) for u, *r in conn.execute(
        f"SELECT c.uuid::text, {WHO_COLS} FROM contributions c LEFT JOIN accounts a"
        " ON a.id = c.author_id WHERE c.uuid = ANY(%s::uuid[])",
        (sorted({u for u in uuids if u}),))}  # fmt: skip


# --- « doublon » -----------------------------------------------------------------------------


def duplicate(conn, i: dict) -> dict:
    a, b = i["cameras"]
    st = {c: s for c, s in views.states(conn, {c: {"camera": c} for c in (a, b)}).items()}
    says = sayers(conn, [ln["by"] for s in st.values() for ln in s["lines"].values()])
    added = {c: says.get(st[c]["lines"]["position"]["by"]) for c in (a, b)}
    # An add moved since: its arrival is its own row's.
    for c, uid in conn.execute(
        "SELECT camera_id, uuid::text FROM contributions WHERE kind = 'add'"
        " AND status = 'published' AND camera_id = ANY(%s)", ([a, b],)):  # fmt: skip
        added[c] = sayers(conn, [uid])[uid]
    sides = []
    for letter, c in zip("ab", (a, b), strict=True):
        v = views.view(conn, st[c])
        for ln in state.LINES:
            v["lines"][ln]["said"] = says.get(st[c]["lines"][ln]["by"])
        sides.append({**v, "side": letter, "arrived": added[c]})
    differ, alike = [], []
    for ln in state.LINES[1:]:
        one, two = (s["lines"][ln] for s in sides)
        both = [x["status"] in state.COUNTED for x in (one, two)]
        same = one["value"] == two["value"] if all(both) else not any(both)
        (alike if same else differ).append(ln)
    seen = suivi.mark_of(conn, a, b)
    keep = []
    for stay, go in ((a, b), (b, a)):
        may = participation.is_added(go) and st[go]["added"]
        takes = merging.takes(st[stay], st[go]) if may else []
        # A camera whose shape nobody knew takes the drawn name of what it is.
        then = views.states(
            conn, {"then": {"camera": stay, "take": [u for _, u in takes], "from": go}}
        )["then"]
        name = then["name"]["value"]
        keep.append({"keep": stay, "drop": go, "allowed": may,
                     "renamed": name if name != st[stay]["name"]["value"] else None,
                     "why_not": None if may else "from_the_base",
                     "take": [ln for ln, _ in takes], "seen": seen})  # fmt: skip
    return {"sides": sides, "differ": differ, "alike": alike, "keep": keep}


# --- « suppression » -------------------------------------------------------------------------

SIGHTINGS_SQL = f"""
SELECT DISTINCT ON (coalesce(c.author_id, c.uuid)) {{what}}, {WHO_COLS}
FROM contributions c LEFT JOIN accounts a ON a.id = c.author_id
WHERE c.camera_id = %(cam)s AND {{where}}
ORDER BY coalesce(c.author_id, c.uuid), c.on_site IS TRUE DESC, {suivi.SEEN} DESC, c.uuid
"""


def removal(conn, i: dict) -> dict:
    cam = i["camera"]
    gone = conn.execute(SIGHTINGS_SQL.format(
        what="coalesce(c.payload->>'request' = 'remove', false)",
        where=f"{suivi.lifecycle.OPEN} AND {suivi.REMOVAL}"), {"cam": cam}).fetchall()  # fmt: skip
    asked = {r[1] for r in gone}
    # Who saw it: anything someone said of it that stands, but her who asks.
    saw = conn.execute(SIGHTINGS_SQL.format(
        what=suivi.WHAT, where=f"{changes.APPEARED} AND c.status <> 'undone'"
        f" AND NOT ({suivi.REMOVAL}) AND c.kind <> 'name'"), {"cam": cam}).fetchall()  # fmt: skip
    st = views.states(conn, {"now": {"camera": cam}})["now"]
    named = st and st["name"]["by"]
    osm = conn.execute("SELECT to_char(osm_timestamp, 'YYYY-MM'), coalesce(osm_version, 1) > 1"
                       " FROM cameras WHERE camera_id = %s AND osm_type IS NOT NULL",
                       (cam,)).fetchone()  # fmt: skip
    order = lambda e: (e["on_site"], e["day"])  # noqa: E731
    return {
        "view": views.view(conn, st),
        "gone": sorted(({"explicit": e, **by(r)} for e, *r in gone), key=order, reverse=True),
        "saw": sorted(({"what": w, **by(r)} for w, *r in saw if r[0] not in asked),
                      key=order, reverse=True),
        "osm": {"month": osm[0], "edited": osm[1]} if osm else None,
        "named_by": sayers(conn, [named]).get(named) if named else None,
    }  # fmt: skip


# --- « désaccord » ---------------------------------------------------------------------------


def disagreement(conn, i: dict) -> dict:
    """The opinions, the first said first: OpenStreetMap's (`keep: "base"`) when the map's base
    has one surveyed, then each value sent, who said it, and the camera as it would have it."""
    cam, line = i["camera"], i["facts"]["line"]
    kind = suivi.LINE_KINDS[line]
    disputed = [u for (u,) in conn.execute(
        "SELECT uuid::text FROM contributions WHERE camera_id = %s AND kind = %s"
        " AND status = 'published'", (cam, kind))]  # fmt: skip
    values: dict[str, list] = defaultdict(list)
    for r in i["detail"]["rows"]:
        key = written.key(r["value"]) if line == "name" else suivi.json.dumps(r["value"])
        values[key].append(r)
    asked = {"base": {"camera": cam, "without": disputed}, "now": {"camera": cam}}
    for rs in values.values():
        last = rs[-1]["uuid"]
        asked[last] = {"camera": cam, "without": [u for u in disputed if u != last],
                       "with": [last]}  # fmt: skip
    st = views.states(conn, asked)
    says = sayers(conn, [r["uuid"] for rs in values.values() for r in rs])
    now = st["now"]["name"]["by"] if line == "name" else st["now"]["lines"][line]["by"]
    opinions = []
    base = st["base"]
    if base is not None and line != "name" and base["osm"]:
        ln = base["lines"][line]
        if ln["status"] == state.SURVEYED:
            opinions.append({"keep": "base", "value": state.public_value(line, ln),
                             "source": "osm", "month": base["osm_month"], "said": [],
                             "current": now is None, "view": views.view(conn, base)})  # fmt: skip
    for rs in values.values():
        last = rs[-1]["uuid"]
        opinions.append({"keep": last, "value": rs[-1]["value"], "source": "people", "month": None,
                         "said": [says[r["uuid"]] for r in rs],
                         "current": now in {r["uuid"] for r in rs},
                         "view": views.view(conn, st[last], drawn=line != "name")})  # fmt: skip
    return {"line": line, "opinions": opinions}


# --- « rafale » ------------------------------------------------------------------------------


def burst(conn, i: dict) -> dict:
    """The account's day: every change that counts in it and those undone already, by camera;
    `streets`: the first ones and the others together. Its deletion requests alone, whichever
    day, when they are what the alert is about (`only`)."""
    aid, day = i["account"]["id"], date.fromisoformat(i["day"])
    rows = conn.execute(
        f"SELECT c.uuid::text, c.camera_id, {suivi.WHAT}, c.on_site IS TRUE, c.status,"
        f" ({suivi.UNDONE}) FROM contributions c WHERE c.author_id = %(who)s"
        f" AND {suivi.CHANGE} AND {merging.SAID}"
        f" AND {suivi.ASKS if i['only'] else suivi.SEEN + ' = %(day)s'}"
        " ORDER BY c.published_seq NULLS LAST, c.uuid",
        {"who": aid, "day": day}).fetchall()  # fmt: skip
    yes = suivi.confirmed(conn, [r[0] for r in rows if r[4] == "published"])
    at = {}
    for cam, x, y in conn.execute(
        "SELECT DISTINCT ON (camera_id) camera_id, ST_X(geom), ST_Y(geom) FROM contributions"
        " WHERE camera_id = ANY(%s) ORDER BY camera_id, kind <> 'add', published_seq DESC"
        " NULLS LAST", (sorted({r[1] for r in rows}),)):  # fmt: skip
        at[cam] = list(live.to_lonlat(x, y))
    points: dict[str, dict] = {}
    for uid, cam, what, on_site, status, undone in rows:
        p = points.setdefault(cam, {"camera": cam, "at": at[cam], "what": what, "on_site": False,
                                    "confirmed": False, "undone": True})  # fmt: skip
        p["what"] = "add" if "add" in (what, p["what"]) else p["what"]
        p["on_site"] |= on_site
        p["confirmed"] |= uid in yes
        p["undone"] &= status == "undone"
        p["_undone"] = undone
    where = places.of(conn, list(points))
    streets, communes = Counter(), Counter()
    for cam in points:
        place = where.get(cam)
        streets[place and place.street] += 1
        communes[place and place.commune] += 1
    named = [(s, n) for s, n in streets.most_common() if s is not None]
    shown = [{k: v for k, v in p.items() if k != "_undone"} for p in points.values()]
    return {
        "points": shown[:POINTS_MAX], "left": max(0, len(shown) - POINTS_MAX),
        "cameras": len(shown),
        "undone": sum(1 for r in rows if r[5]),
        "confirmed": sum(p["confirmed"] for p in shown),
        "streets": {"first": [{"street": s, "n": n} for s, n in named[:STREETS]],
                    "others": sum(n for _, n in named[STREETS:]), "none": streets[None]},
        "communes": [{"commune": c, "n": n} for c, n in communes.most_common()],
        "daily_limit": conn.execute("SELECT daily_limit FROM accounts WHERE id = %s",
                                    (aid,)).fetchone()[0],
    }  # fmt: skip


# --- « nom retenu » --------------------------------------------------------------------------


def name(conn, i: dict) -> dict:
    """`today`: the name the camera bears and whether it was drawn; `why`: `person` (it looks
    like a person's name), `refused` (the team refused it here before), `again` (a decision
    was undone), `in_force` (it is on the map already)."""
    cam, facts = i["camera"], i["facts"]
    st = views.states(conn, {"now": {"camera": cam}})["now"]
    texts = written.of(conn, cam)
    bearer = st and st["name"]["by"]
    why = []
    if jeu_names.maybe_person(facts["name"]):
        why.append("person")
    if not facts["held"]:
        why.append("in_force")
    elif facts.get("again"):
        why.append("again")
    elif texts.refused(facts["name"]):
        why.append("refused")
    return {
        "view": views.view(conn, st),
        "today": {"name": st and st["name"]["value"], "drawn": bearer is None,
                  "said": sayers(conn, [bearer]).get(bearer) if bearer else None},
        "proposed": {"name": facts["name"], "said": sayers(conn, [i["uuid"]])[i["uuid"]]},
        "why": why,
    }  # fmt: skip


SHEETS = {"duplicate": duplicate, "removal": removal, "disagreement": disagreement,
          "burst": burst, "name": name}  # fmt: skip


def install(api: ModuleType) -> None:
    Staff = Annotated[object, Depends(api.staff)]  # noqa: N806 — a type

    @api.app.get("/api/review/suivi/item")
    def suivi_item(who: Staff, key: Annotated[str, Query(max_length=160)]):
        """An item of « à trancher » (its `key`), as the list says it and with its `sheet`.
        404 when it waits no more (decided, or dismissed, since)."""
        kind = key.split(":", 1)[0]
        if kind not in SHEETS:
            api.fail(422, "key")
        with api.pool.connection() as conn, conn.transaction():
            suivi.snapshot(conn)
            found = next(iter(suivi.watch(conn, api, only=kind, key=key)["items"]), None)
            sheet = found and SHEETS[kind](conn, found)
        return api.fail(404, "unknown_item") if found is None else {**found, "sheet": sheet}
