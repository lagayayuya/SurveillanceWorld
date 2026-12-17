"""« Signaler une erreur » in the register (lot R1b, migration 026): no one reviews the
register's documents (DECISIONS 2026-10-28), so a reader's report is how it gets corrected.
A reader reports; a reviewer accepts or refuses in /revue (« Registre »); an accepted
correction is applied by the next `lacarte-registre construire` (`lacarte-registre
corrections exporter` reads the accepted ones).

POST /api/registre/signalement — a reader reports an error in a document. No account needed
and none kept: nothing about the sender is stored (no address, no user agent, no account,
even signed in; the day only, never a time), and nothing is logged of a report.

    Request: Origin the site's own, Content-Type application/json (the API's guard), body
    {
      "evenement": "216902833000132020_32323500~0",  the document's id (the register's
                     evenement id): [A-Za-z0-9._~-], 1 to 80 characters
      "affaire": "216902833000132020_32323500",     its affaire, whose page is
                     /registre/contrat/<affaire>: the same format
      "category": "montant",   what is wrong: montant, date, entreprise, commune, nom,
                     lien, cameras, zone or autre
      "correction": "…",       what the reader says it should be: 1 to 1000 characters once
                     trimmed (lines kept, other control characters become spaces)
      "source": "https://…",   optional (absent, null or ""): where it is written; an https
                     address, at most 500 characters, no space, no user name
      "contact": "…"           optional (absent, null or ""): how to reach the reader, one
                     line, at most 200 characters; erased when the report is decided, at the
                     latest after 90 days (rules/stats.yaml report_contact_days)
    }
    Answers:
      201 {"ok": true}                          received
      403 {"error": "origin"}                   not the site's Origin (the guard)
      415 {"error": "content_type"}             not JSON (the guard)
      403 {"error": "closed"}                   contributions closed (/revue « Réglages »:
                                                the route is in app.CLOSED_ROUTES)
      403 {"error": "robot"}                    a User-Agent that says it is a robot, or none
                                                (rules/stats.yaml bots, as POST /api/hit)
      422 {"error": "invalid", "fields": [...]} a field missing or wrong: the fields' names
      429 {"error": "rate"}                     over limits.reports_per_minute
                                                (rules/participation.yaml): one bucket for
                                                every reader not signed in (nothing tells
                                                them apart), one per account signed in
      500 {"error": "internal"}

/revue « Registre » (a reviewer's or an administrator's privileged session, app.staff;
anything else 401 privileged, as every /api/review/* route):

GET /api/review/registre — the reports waiting, one row per reported document, the one
waiting longest first:
    200 {"pending": 3,                         reports waiting, every document
         "documents": [{
           "evenement": "…~0", "affaire": "…",   the page: /registre/contrat/<affaire>
           "age_days": 12,                     its oldest report's age, in days
           "reports": [{"id": "<uuid>", "category": "date", "correction": "…",
                        "source": "https://…" | null, "contact": "…" | null,
                        "received_on": "2026-10-17", "age_days": 12}, …]  oldest first
         }, …],
         "fields": ["montant", "date", …]}     what an acceptance may change (FIELDS)

POST /api/review/registre — a decision on one report (Origin and JSON, as every write):
    {"id": "<uuid>", "decision": "accept" | "refuse",
     "field": "montant",      accept only: what the build changes on the document — montant,
                              date, entreprises, insee, beneficiaire, cameras or affaire
     "value": 12000,          accept only: what it puts there, by field: a number of euros
                              (0 to 1e11), "YYYY-MM-DD", a list of SIREN (9 digits each,
                              distinct, at most 50), an INSEE code, a name (one line, 200
                              characters), a whole number of cameras, an affaire's id
     "reason": "…"}           accept only: why (1 to 500 characters, one line), the
                              correction's rationale in the build
    Answers:
      200 {"id": …, "state": "accepted", "field": …, "value": …}  (the value as kept)
      200 {"id": …, "state": "refused"}
      the reader's contact is erased by either; the decision is journalled
      (registre_accept with {report, field}, registre_refuse with {report}; the document's
      id as target, never the reader's text)
      422 {"error": "invalid", "fields": [...]}  a field missing or wrong (an acceptance
                                                 without field, value or reason names them)
      422 {"error": "value"}                     the value does not fit the field
      422 {"error": "uuid"} / {"error": "uuid_v4_only"}
      404 {"error": "unknown_report"}            no such report (or deleted since)
      409 {"error": "decided"}                   decided already (by someone else)
      429 {"error": "rate"}                      limits.review_per_minute, the bucket every
                                                 review decision shares
An accepted report is a correction: `lacarte-registre corrections exporter` writes it to
data/registre/corrections.yaml (db/export_registre_corrections.sql), which `lacarte-registre
construire` applies.

GET /api/registre/recherche?q=&t=&d=&p=&y=&tri=&ordre=&page=&n= — the register's search, all of
France (lot R3, migration 027: one row per document, written by `lacarte-registre
construire`, loaded at the deploy). Read only; no account; nothing of a request is kept or
logged (no query, no address), as the rest of the API.

    q     words (at most 200 characters): every word, accents and case aside, as the start of
          a word of the document (its objet, title, commune, buyer or beneficiary, companies,
          reference), French stemming (PostgreSQL's full text search)
    t     kinds, comma-separated: con, mod, ao, aut, sub
    d     départements: 01 … 95, 2A, 2B, 971 …
    p     devices: vp, csu, vsa, lapi, pi, vv, dr, na
    y     year groups: 2018 … (four digits), <2018
    tri   date (default: the latest first) or montant (the largest counted amount first; a
          decree's cameras, the list of decrees' second sort)
    ordre desc (default) or asc: the sort the other way
    page  1 … 1000 (default 1); n: rows per page, 1 … 500 (default 20); page × n at most
          20 000 (ROWS_MAX: the register's CSV, its longest read, stops there)
    t, d, p, y at most 400 characters each; a value given twice counts once
    Answers:
      200 {"total": 1234, "page": 1, "n": 20,
           "facettes": {"t": {"con": 900, …}, "d": {…}, "p": {…}, "y": {…}},  each family's
                        counts without its own filter (the others and q applied), as the
                        register's home counts its filters
           "par_type": {"con": 12, …},         the selection's documents by kind
           "evenements": [{…}, …],             the page's documents, as the files serve them
           "dico": {"entreprises": {…}, "acheteurs": {…}, "communes": {…},
                    "affaires": {…}}}          the names they need, with their references
      422 {"error": "invalid", "fields": ["t", …]}  a parameter out of its values
      503 {"error": "busy"}, Retry-After: 2       too many searches at once (below)

    Bounded without telling readers apart (DECISIONS 2026-10-10: no address is read, kept or
    logged, so no limit per reader; DECISIONS 2026-10-31): limits.registre_search in
    rules/participation.yaml. At most `concurrent` searches query the database at once,
    `waiting` more wait up to `wait_s` for a slot (in the event loop: no thread, no
    connection held), any other answers 503 at once. Answers are kept in memory by their
    normalised question (the words as searched, each family's values deduplicated and
    sorted, the sort, the page): `cache_entries` and `cache_mb` at most, `cache_ttl_s` each,
    and keyed on the loaded table's version (VERSION_TTL_S): a new load is never mixed with
    the answers of the previous one. A kept answer needs no slot and no query.

Every route above exists only on a site with the index (the register, its drones and its
graph): SITE_INDEX=on in the API's environment (deploy/site_env.sh writes it to site.env, as
deploy.sh's own SITE_INDEX); anything else, or nothing, the public value, leaves them out
(app.py installs them only then): they answer 404, the report is no closed route, and nothing
asks the register's tables.
"""

import asyncio
import math
import os
import re
import threading
import time
import unicodedata
from collections import OrderedDict
from collections.abc import Callable
from datetime import date
from types import ModuleType
from typing import Annotated, Any, Literal
from urllib.parse import urlsplit

from fastapi import Depends, Query, Request
from fastapi.responses import JSONResponse, Response
from psycopg.types.json import Jsonb
from pydantic import AfterValidator, BaseModel, BeforeValidator, Field
from starlette.concurrency import run_in_threadpool

from lacarte import participation
from lacarte.api import stats
from lacarte.api.auth import Account
from lacarte_registre import corrections

CORRECTION_MAX = 1000
SOURCE_MAX = 500
CONTACT_MAX = 200
REASON_MAX = 500
# The rate limit's key for every reader not signed in: nothing tells them apart, by design.
ANONYMOUS = "registre:anonymous"
ID_PATTERN = rf"^{corrections.ID.pattern}$"


def clean(raw: str, lines: bool) -> str:
    """A reader's text as kept: line breaks as \\n (kept when `lines`), every other control
    or format character a space, trimmed."""
    raw = raw.replace("\r\n", "\n").replace("\r", "\n")
    keep = "\n" if lines else ""
    text = "".join(ch if ch in keep or unicodedata.category(ch)[0] != "C" else " " for ch in raw)
    return text.strip()


def bounded(limit: int, lines: bool):
    def check(raw: str) -> str:
        text = clean(raw, lines)
        if not 1 <= len(text) <= limit:
            raise ValueError(f"1 to {limit} characters")
        return text

    return check


def optional(raw: Any) -> Any:
    """Absent, null and "" (once trimmed) alike: none."""
    return None if raw is None or (isinstance(raw, str) and not raw.strip()) else raw


def https(raw: str) -> str:
    url = raw.strip()
    parts = urlsplit(url)
    if (len(url) > SOURCE_MAX or parts.scheme != "https" or not parts.hostname
            or "@" in parts.netloc or any(ch.isspace() or ord(ch) < 32 for ch in url)):  # fmt: skip
        raise ValueError("an https address")
    return url


# Bounded before cleaning too (a text of control characters would shrink to nothing).
Correction = Annotated[str, Field(max_length=4 * CORRECTION_MAX),
                       AfterValidator(bounded(CORRECTION_MAX, lines=True))]  # fmt: skip
Source = Annotated[str, Field(max_length=2 * SOURCE_MAX), AfterValidator(https)]
Contact = Annotated[str, Field(max_length=4 * CONTACT_MAX),
                    AfterValidator(bounded(CONTACT_MAX, lines=False))]  # fmt: skip


Reason = Annotated[str, Field(max_length=4 * REASON_MAX),
                   AfterValidator(bounded(REASON_MAX, lines=False))]  # fmt: skip


class ReportIn(BaseModel):
    evenement: str = Field(pattern=ID_PATTERN)
    affaire: str = Field(pattern=ID_PATTERN)
    category: Literal[corrections.CATEGORIES]
    correction: Correction
    source: Annotated[Source | None, BeforeValidator(optional)] = None
    contact: Annotated[Contact | None, BeforeValidator(optional)] = None


class DecisionIn(BaseModel):
    id: str = Field(max_length=40)
    decision: Literal["accept", "refuse"]
    field: Literal[corrections.FIELDS] | None = None
    value: Any = None
    reason: Annotated[Reason | None, BeforeValidator(optional)] = None


def pending(conn, today: date) -> dict:
    """GET /api/review/registre's answer: the reports waiting, by document."""
    rows = conn.execute(
        "SELECT id::text, evenement, affaire, category, correction, source, contact,"
        " received_on FROM registre_reports WHERE state = 'pending'"
        " ORDER BY received_on, evenement, id"
    ).fetchall()
    docs: dict[str, dict] = {}
    for rid, ev, aff, cat, corr, src, contact, day in rows:
        age = (today - day).days
        d = docs.setdefault(ev, {"evenement": ev, "affaire": aff, "age_days": age,
                                 "reports": []})  # fmt: skip
        d["reports"].append({"id": rid, "category": cat, "correction": corr, "source": src,
                             "contact": contact, "received_on": day.isoformat(),
                             "age_days": age})  # fmt: skip
    return {"pending": len(rows), "documents": list(docs.values()),
            "fields": list(corrections.FIELDS)}  # fmt: skip


FAMILIES = {
    "t": re.compile(r"^(con|mod|ao|aut|sub)$"),
    "d": re.compile(r"^(\d[\dAB]|97\d)$"),
    "p": re.compile(r"^(vp|csu|vsa|lapi|pi|vv|dr|na)$"),
    "y": re.compile(r"^(\d{4}|<2018)$"),
}
Q_MAX = 200
PAGE_MAX = 1000
N_MAX = 500
# page × n at most: the register's CSV (web/src/registre/listes.ts toutDemander) reads 20 000
# rows at most, 40 pages of 500; a list's « Voir plus » 1000 pages of 20.
ROWS_MAX = 20_000
# A family's parameter: every département (101, 2 to 3 characters and a comma) fits.
FILTER_MAX = 400
# How long the loaded table's version is trusted before it is read again (as the site's
# switches, app.SWITCHES_TTL_S): a new load is seen within this delay.
VERSION_TTL_S = 5.0


def _words(q: str) -> list[str]:
    q = unicodedata.normalize("NFKD", q).encode("ascii", "ignore").decode().lower()
    return re.findall(r"[a-z0-9]+", q)[:12]


def _where(words: list[str], f: dict[str, list[str]], skip: str | None = None):
    parts, args = [], []
    if words:
        # each word as the start of a word of the document (to_tsquery's prefix match)
        parts.append("texte @@ to_tsquery('french', %s)")
        args.append(" & ".join(f"{w}:*" for w in words))
    for k in FAMILIES:
        if k != skip and f[k]:
            parts.append(f"{k} = ANY(%s)")
            args.append(f[k])
    return (" AND ".join(parts) or "TRUE"), args


def search(
    conn, q: str, f: dict[str, list[str]], tri: str, page: int, n: int, ordre: str = "desc"
) -> dict:
    """The search's answer (the contract above), from registre_recherche."""
    words = _words(q)
    facets = {}
    for k in FAMILIES:
        where, args = _where(words, f, skip=k)
        rows = conn.execute(
            f"SELECT {k}, count(*) FROM registre_recherche WHERE {where} GROUP BY {k}", args
        ).fetchall()
        facets[k] = {v: c for v, c in rows if v}
    where, args = _where(words, f)
    par_type = dict(conn.execute(
        f"SELECT t, count(*) FROM registre_recherche WHERE {where} GROUP BY t", args
    ).fetchall())  # fmt: skip
    way = "ASC" if ordre == "asc" else "DESC"
    order = f"rang {way}, date DESC, id" if tri == "montant" else f"date {way}, id"
    rows = conn.execute(
        f"SELECT doc, dico FROM registre_recherche WHERE {where} ORDER BY {order}"
        " LIMIT %s OFFSET %s",
        [*args, n, (page - 1) * n],
    ).fetchall()
    dico: dict[str, dict] = {"entreprises": {}, "acheteurs": {}, "communes": {}, "affaires": {}}
    for _doc, d in rows:
        for kind, entries in d.items():
            dico.setdefault(kind, {}).update(entries)
    return {
        "total": sum(par_type.values()),
        "page": page,
        "n": n,
        "facettes": facets,
        "par_type": par_type,
        "evenements": [doc for doc, _ in rows],
        "dico": dico,
    }


def table_version(conn) -> tuple[int, str | None]:
    """The loaded search table's version: its oid (db/load_registre.sh swaps a new table in)
    and the transaction that wrote its rows (one COPY writes them all, and charger() reloads
    in place in one transaction). The table has no build id."""
    return conn.execute(
        "SELECT 'registre_recherche'::regclass::oid::bigint,"
        " (SELECT xmin::text FROM registre_recherche LIMIT 1)"
    ).fetchone()


class Version:
    """The table's version, read at most every VERSION_TTL_S seconds."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self.clock = clock
        self.value: tuple | None = None
        self.read_at = -math.inf
        self.lock = threading.Lock()

    def fresh(self) -> tuple | None:
        with self.lock:
            if self.value is not None and self.clock() - self.read_at < VERSION_TTL_S:
                return self.value
        return None

    def get(self, conn) -> tuple:
        value = self.fresh()
        if value is None:
            value = tuple(table_version(conn))
            with self.lock:
                self.value, self.read_at = value, self.clock()
        return value


class Cache:
    """Answers (their JSON bytes) by key: the least recently used out first beyond `entries`
    or `max_bytes`, each kept `ttl` seconds."""

    def __init__(self, entries: int, max_bytes: int, ttl: float,
                 clock: Callable[[], float] = time.monotonic) -> None:  # fmt: skip
        self.entries, self.max_bytes, self.ttl, self.clock = entries, max_bytes, ttl, clock
        self.items: OrderedDict[tuple, tuple[float, bytes]] = OrderedDict()
        self.size = 0
        self.lock = threading.Lock()

    def get(self, key: tuple) -> bytes | None:
        with self.lock:
            item = self.items.get(key)
            if item is None:
                return None
            if self.clock() - item[0] >= self.ttl:
                self._drop(key)
                return None
            self.items.move_to_end(key)
            return item[1]

    def put(self, key: tuple, body: bytes) -> None:
        if len(body) > self.max_bytes:
            return
        with self.lock:
            if key in self.items:
                self._drop(key)
            self.items[key] = (self.clock(), body)
            self.size += len(body)
            while len(self.items) > self.entries or self.size > self.max_bytes:
                self._drop(next(iter(self.items)))

    def _drop(self, key: tuple) -> None:
        self.size -= len(self.items.pop(key)[1])

    def clear(self) -> None:
        with self.lock:
            self.items.clear()
            self.size = 0


class Slots:
    """At most `running` searches at once and `waiting` more waiting up to `wait_s` for a
    slot; any other refused at once. The counters under a thread lock, the wait a poll in the
    event loop: no thread held, nothing bound to one event loop (the tests start several)."""

    POLL_S = 0.02

    def __init__(self, running: int, waiting: int, wait_s: float) -> None:
        self.max_running, self.max_waiting, self.wait_s = running, waiting, wait_s
        self.running = self.waiting = 0
        self.lock = threading.Lock()

    def _take(self) -> bool:
        with self.lock:
            if self.running < self.max_running:
                self.running += 1
                return True
            return False

    async def enter(self) -> bool:
        if self._take():
            return True
        with self.lock:
            if self.waiting >= self.max_waiting:
                return False
            self.waiting += 1
        try:
            deadline = time.monotonic() + self.wait_s
            while time.monotonic() < deadline:
                await asyncio.sleep(self.POLL_S)
                if self._take():
                    return True
            return False
        finally:
            with self.lock:
                self.waiting -= 1

    def leave(self) -> None:
        with self.lock:
            self.running -= 1


class Bounds:
    """The search's cap, its kept answers and the table's version, from
    limits.registre_search (read once: a change of the rule needs the API restarted)."""

    def __init__(self, rule: dict) -> None:
        self.retry_after = str(rule["retry_after_s"])
        self.slots = Slots(rule["concurrent"], rule["waiting"], float(rule["wait_s"]))
        self.cache = Cache(rule["cache_entries"], rule["cache_mb"] * 1_000_000,
                           float(rule["cache_ttl_s"]))  # fmt: skip
        self.version = Version()

    def busy(self) -> JSONResponse:
        return JSONResponse({"error": "busy"}, status_code=503,
                            headers={"Retry-After": self.retry_after})  # fmt: skip


def question(q: str, f: dict[str, list[str]], tri: str, ordre: str, page: int, n: int) -> tuple:
    """A search's normalised question, its kept answer's key: the words as searched, each
    family's values once and sorted, the sort and the page. Nothing else of the request."""
    return (tuple(_words(q)), *(tuple(sorted(set(f[k]))) for k in FAMILIES), tri, ordre,
            page, n)  # fmt: skip


REPORT_ROUTE = ("POST", "/api/registre/signalement")


def enabled(env: dict[str, str] | None = None) -> bool:
    """The site holds the index: SITE_INDEX is `on` (read once, as the app starts)."""
    return (os.environ if env is None else env).get("SITE_INDEX", "") == "on"


def install(api: ModuleType) -> None:
    """The routes, added to the API's app with its own guards and helpers (`api`:
    lacarte.api.app, which calls this at its end; its pool and limits read at each request,
    as the pool is made at the start). On the app itself, not an APIRouter included: since
    FastAPI 0.141 an included router is one opaque entry of app.routes, and the tests walk
    app.routes for every route (CLOSED_ROUTES among them)."""
    r = api.app
    bounds = Bounds(participation.rules()["limits"]["registre_search"])
    api.registre_bounds = bounds
    family = Query(max_length=FILTER_MAX)

    @r.get("/api/registre/recherche")
    async def registre_search(
        q: Annotated[str, Query(max_length=Q_MAX)] = "",
        t: Annotated[str, family] = "",
        d: Annotated[str, family] = "",
        p: Annotated[str, family] = "",
        y: Annotated[str, family] = "",
        tri: str = "date",
        ordre: str = "desc",
        page: int = 1,
        n: int = 20,
    ):
        """The register's search (the contract above): read only, nothing kept but answers
        by their question, nothing logged; no Request read (no address, no header)."""
        f = {
            k: sorted({v for v in raw.split(",") if v})
            for k, raw in zip(FAMILIES, (t, d, p, y), strict=True)
        }
        bad = [k for k, vs in f.items() if any(not FAMILIES[k].match(v) for v in vs)]
        if tri not in ("date", "montant"):
            bad.append("tri")
        if ordre not in ("desc", "asc"):
            bad.append("ordre")
        if not 1 <= page <= PAGE_MAX:
            bad.append("page")
        if not 1 <= n <= N_MAX:
            bad.append("n")
        if not bad and page * n > ROWS_MAX:
            bad.append("page")
        if bad:
            return JSONResponse({"error": "invalid", "fields": bad}, status_code=422)
        key = question(q, f, tri, ordre, page, n)
        version = bounds.version.fresh()
        kept = None if version is None else bounds.cache.get((version, key))
        if kept is None:
            if not await bounds.slots.enter():
                return bounds.busy()
            try:
                kept = await run_in_threadpool(answer, key, q, f, tri, ordre, page, n)
            finally:
                bounds.slots.leave()
        return Response(kept, media_type="application/json")

    def answer(key: tuple, q: str, f: dict, tri: str, ordre: str, page: int, n: int) -> bytes:
        """A search's JSON, kept by its question and the table's version (another search may
        have kept it while this one waited)."""
        with api.pool.connection() as conn:
            version = bounds.version.get(conn)
            body = bounds.cache.get((version, key))
            if body is None:
                body = JSONResponse(search(conn, q, f, tri, page, n, ordre)).body
                bounds.cache.put((version, key), body)
        return body

    @r.post("/api/registre/signalement", status_code=201)
    def report(body: ReportIn, request: Request,
               who: Annotated[Account | None, Depends(api.visitor)]):  # fmt: skip
        """A reader's report (the contract above): received pending, with the day only."""
        if stats.is_bot(request.headers.get("user-agent"), stats.rules()):
            api.fail(403, "robot")
        per_minute = participation.rules()["limits"]["reports_per_minute"]
        if not api.limits.allow(who.id if who else ANONYMOUS, "report", per_minute):
            api.fail(429, "rate")
        with api.pool.connection() as conn:
            conn.execute(
                "INSERT INTO registre_reports (evenement, affaire, category, correction,"
                " source, contact, received_on) VALUES (%s, %s, %s, %s, %s, %s, %s)",
                (body.evenement, body.affaire, body.category, body.correction, body.source,
                 body.contact, date.today()),
            )  # fmt: skip
        return {"ok": True}

    @r.get("/api/review/registre", dependencies=[Depends(api.staff)])
    def review_registre():
        """« Registre » in /revue: the reports waiting (the contract above)."""
        with api.pool.connection() as conn:
            return pending(conn, date.today())

    @r.post("/api/review/registre")
    def review_registre_decide(body: DecisionIn,
                               who: Annotated[Account, Depends(api.staff)]):  # fmt: skip
        """Accept a report (the field and value the build applies, and why) or refuse it;
        either erases the reader's contact (the contract above)."""
        rid = api.v4(body.id)
        accept = body.decision == "accept"
        value = None
        if accept:
            missing = [k for k in ("field", "value", "reason") if getattr(body, k) is None]
            if missing:
                return JSONResponse({"error": "invalid", "fields": missing}, status_code=422)
            try:
                value = corrections.value(body.field, body.value)
            except ValueError:
                api.fail(422, "value")
        api.review_rate(who)
        with api.pool.connection() as conn, conn.transaction():
            row = conn.execute("SELECT evenement, state FROM registre_reports WHERE id = %s"
                               " FOR UPDATE", (rid,)).fetchone()  # fmt: skip
            if row is None:
                api.fail(404, "unknown_report")
            if row[1] != "pending":
                api.fail(409, "decided")
            if accept:
                conn.execute(
                    "UPDATE registre_reports SET state = 'accepted', decided_on = %s,"
                    " decided_by_id = %s, decided_by = %s, field = %s, value = %s,"
                    " reason = %s, contact = NULL WHERE id = %s",
                    (date.today(), who.id, who.pseudonym, body.field, Jsonb(value),
                     body.reason, rid),
                )  # fmt: skip
                api.journal(conn, who, "registre_accept", target=row[0],
                            detail={"report": rid, "field": body.field})  # fmt: skip
                return {"id": rid, "state": "accepted", "field": body.field, "value": value}
            conn.execute(
                "UPDATE registre_reports SET state = 'refused', decided_on = %s,"
                " decided_by_id = %s, decided_by = %s, contact = NULL WHERE id = %s",
                (date.today(), who.id, who.pseudonym, rid),
            )
            api.journal(conn, who, "registre_refuse", target=row[0], detail={"report": rid})
        return {"id": rid, "state": "refused"}
