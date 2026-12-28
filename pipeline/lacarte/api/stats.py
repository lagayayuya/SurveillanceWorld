"""The site's counters (migration 021) and /revue's « Statistiques » (lot 4, plan-revue
§6 bis, and the « go » of 17/10): rules/stats.yaml.

A counter is a time, a name and a number, nothing else: POST /api/hit adds one to each
counter the page's event names (`map` or `welcome`; with a map load `phone` or `computer`
and `from:…`; `sheet`, `add`, `dep:…`: migration 036) unless the request's User-Agent names
a robot (read for that test, never kept nor logged) or the cap is reached; the API adds one
to `signin` when it opens a session of someone outside the team (app.open_session). Only
`map` and `welcome` are kept by the hour: every other counter by the Paris day alone, never
the hour (« le jour, jamais l'heure », DECISIONS 2026-10-16), for an hour's would give back
that of its author's contribution. No counter is crossed with another. Older hours are
folded into Paris days, older days into months (lacarte_retention(), migration 023)."""

from __future__ import annotations

import logging
import re
from datetime import UTC, date, datetime, timedelta
from fractions import Fraction
from zoneinfo import ZoneInfo

import psycopg
import psycopg_pool
import yaml

from lacarte import regions

log = logging.getLogger("lacarte.api")

PARIS = ZoneInfo("Europe/Paris")
COUNTERS = ("map", "welcome", "signin")  # migration 021's three, the blocks of 17/10
HOURLY = ("map", "welcome")  # the only two kept by the hour
# Migration 036's, plus the two families `from:…` and `dep:…`.
ADDED = ("phone", "computer", "sheet", "add")
# What POST /api/hit accepts: never `signin`.
PAGE_EVENTS = ("map", "welcome", "sheet", "add", "dep")
# The départements' codes (INSEE): 01 to 19, 2A, 2B, 21 to 95, and overseas.
DEPARTEMENT = re.compile(r"0[1-9]|1[0-9]|2[AB1-9]|[3-8][0-9]|9[0-5]|97[12346]")
# A hit waits no longer than this for a connection or a row: a count lost is better than
# a page or a send held up.
HIT_WAIT_S = 0.5


def rules() -> dict:
    return yaml.safe_load((regions.ROOT / "rules" / "stats.yaml").read_text())


def utc_now() -> datetime:
    return datetime.now(UTC)


def paris_day() -> date:
    """The day in Paris now: the counters' day, whatever the server's time zone."""
    return utc_now().astimezone(PARIS).date()


def is_bot(user_agent: str | None, conf: dict) -> bool:
    """Whether a hit with this User-Agent is left out: none (count_without_user_agent), or
    one holding a substring of `bots` (any case)."""
    if not user_agent:
        return not conf["count_without_user_agent"]
    ua = user_agent.lower()
    return any(b in ua for b in conf["bots"])


def this_hour() -> datetime:
    """The start of the current hour, in UTC: Paris's offsets are whole hours, so a Paris
    hour starts on a UTC hour (site_counters_hour's CHECK)."""
    return utc_now().replace(minute=0, second=0, microsecond=0)


HIT_SQL = """
INSERT INTO site_counters_hour AS s (at, counter, n) VALUES (%s, %s, 1)
ON CONFLICT (at, counter) DO UPDATE SET n = s.n + 1 WHERE s.n < %s
"""


DAY_SQL = """
INSERT INTO site_counters AS s (day, counter, n) VALUES (%s, %s, 1)
ON CONFLICT (day, counter) DO UPDATE SET n = s.n + 1 WHERE s.n < %s
"""


def hit(conn, counter: str, cap: int, at: datetime | None = None) -> bool:
    """One more on `counter` (of HOURLY) for the hour (`at`, the current one by default),
    unless it reached `cap`; whether it was counted."""
    return conn.execute(HIT_SQL, (at or this_hour(), counter, cap)).rowcount == 1


def hit_day(conn, counter: str, cap: int) -> bool:
    """One more on `counter` for today in Paris, no hour, unless it reached `cap`."""
    return conn.execute(DAY_SQL, (paris_day(), counter, cap)).rowcount == 1


def page_counters(
    event: str, device: str | None, source: str | None, dep: str | None, conf: dict
) -> list[str]:
    """The counters one event of the page adds one to, always in this order (two loads at
    once take their rows in the same order). A source outside the list is `other`: its
    name is not kept."""
    if event == "dep":
        return [f"dep:{dep}"] if dep and DEPARTEMENT.fullmatch(dep) else []
    out = [event]
    if event == "map":
        if device:
            out.append(device)
        if source:
            known = ("direct", "search", *conf["sources"])
            out.append(f"from:{source if source in known else 'other'}")
    return out


def count(pool, counters: list[str], conf: dict) -> None:
    """One more on each of `counters`, in one transaction, by the hour (HOURLY) or by the
    day; nothing, said in the log by the error's kind alone, when the database is busy or
    away."""
    try:
        with pool.connection(timeout=HIT_WAIT_S) as conn:
            conn.execute(f"SET LOCAL lock_timeout = {round(HIT_WAIT_S * 1000)}")
            for counter in counters:
                if counter in HOURLY:
                    hit(conn, counter, conf["hourly_cap"])
                else:
                    hit_day(conn, counter, conf["daily_cap"])
    except (psycopg_pool.PoolTimeout, psycopg.OperationalError) as e:
        log.warning("a count was not kept: %s", type(e).__name__)


# --- /revue « Statistiques » --------------------------------------------------------------
#
# One block per question (plan-revue §6 bis), each with its count `n`, `need` (the
# thresholds of rules/stats.yaml under the measures' keys) and `enough`: whether every
# measure reaches its need. Counts have no threshold (lot M, 2026-10-17: an
# administrators' screen of totals shows them from the first one, `need` empty, always
# enough); only the computed values do — the queue's median wait (`n`, `n_weeks`), the
# contributors' top-three share, the share published on OSM —, and `enough` speaks of
# them only: the page shows them all the same, said to rest on few figures. Test
# accounts are left out everywhere; a « Modifier » send (its pieces share a batch) counts
# once; the queue counts decidable contributions only (no opinion, no « Je ne sais pas »).

ACCEPTED = ("validated", "applied", "superseded")
# A send: its batch, or the contribution itself.
SEND = "coalesce(c.batch, c.uuid)::text"
NOT_TEST = "NOT coalesce(a.test, false)"
FROM = "FROM contributions c LEFT JOIN accounts a ON a.id = c.author_id"


def block(enough_on: dict[str, int], need: dict[str, int], **data) -> dict:
    return {"enough": all(enough_on[k] >= v for k, v in need.items()), **enough_on,
            "need": need, **data}  # fmt: skip


def days_back(today: date, n: int) -> list[date]:
    """The `n` days up to today, oldest first."""
    return [date.fromordinal(today.toordinal() - i) for i in range(n - 1, -1, -1)]


def monday(d: date) -> date:
    return date.fromordinal(d.toordinal() - d.weekday())


def month_of(d: date) -> str:
    return d.strftime("%Y-%m")


# --- the site's use: hours, days, weeks, months (the « go » of 17/10) ---------------------
#
# Each block: `rows`, oldest first, zero-filled over its whole window (24 hours, 30 days,
# the Mondays of 13 months, 13 months); counted visits and sessions, never people.
# `contributions`: the sends received that day (a « Modifier » counts once, opinions and
# « Je ne sais pas » included, a withdrawn one too: it was received), dated by their first
# piece; `decisions`: the decidable sends decided that day (decided_on; a withdrawal is not
# a decision). Test accounts left out of both.


def zero(counters: tuple[str, ...] = COUNTERS) -> dict[str, int]:
    return dict.fromkeys(counters, 0)


# The readers ask for the counters they know by name: a later migration may add others, and
# the version before it must still read its own after a rollback.


def counter_days(conn, first: date, last: date) -> dict[date, dict[str, int]]:
    """The counters of each Paris day from `first` to `last`: its day row (folded), plus
    its hours not folded yet (migration 023 folds the hours of a day 7 days on): the same
    whether the retention ran or not, since a folded hour is deleted in the same
    statement."""
    out: dict[date, dict[str, int]] = {}
    for d, counter, n in conn.execute(
        "SELECT d, counter, sum(n) FROM (SELECT day AS d, counter, n FROM site_counters"
        " UNION ALL SELECT (at AT TIME ZONE 'Europe/Paris')::date, counter, n"
        " FROM site_counters_hour) t WHERE d BETWEEN %s AND %s AND counter = ANY(%s)"
        " GROUP BY 1, 2",
        (first, last, list(COUNTERS)),
    ):
        out.setdefault(d, zero())[counter] = int(n)
    return out


def activity(conn, first: date, last: date, decidable: str) -> tuple[dict, dict]:
    """(sends received, sends decided) by Paris day from `first` to `last`."""
    received: dict[date, int] = {}
    for (d,) in conn.execute(
        f"SELECT min(c.day) {FROM} WHERE {NOT_TEST} GROUP BY {SEND}"
        " HAVING min(c.day) BETWEEN %s AND %s", (first, last)):  # fmt: skip
        received[d] = received.get(d, 0) + 1
    decided: dict[date, int] = {}
    for d, _ in conn.execute(
        f"SELECT DISTINCT c.decided_on, {SEND} {FROM} WHERE {decidable}"
        f" AND c.status <> 'withdrawn' AND c.decided_on BETWEEN %s AND %s AND {NOT_TEST}",
        (first, last),
    ).fetchall():
        decided[d] = decided.get(d, 0) + 1
    return received, decided


def hours(conn, now: datetime, today: date, keep_days: int, floor: int) -> dict:
    """The last 24 hours (the current one included) of the counters kept by the hour
    (HOURLY: a `signin` of an hour before 2026-12-28 is not said), each with `ref`: the
    mean of the same Paris hour over the 7 days before, counted over the days whose hour
    was counted (since the first hour counted, not yet folded: today and the `keep_days`
    before are kept); null with none. On the night summer time ends, Paris's 02:00 holds
    two hours (both summed into it); on the night it starts there is no 02:00 (that day is
    left out). Under `floor` openings over the 24 hours, no hour is said: `n` alone."""
    hour = timedelta(hours=1)
    shown = [now - hour * i for i in range(23, -1, -1)]
    since = now - timedelta(days=8, hours=2)
    by_at: dict[datetime, dict[str, int]] = {}
    for at, counter, n in conn.execute(
        "SELECT at, counter, n FROM site_counters_hour WHERE at >= %s AND at <= %s"
        " AND counter = ANY(%s)",
        (since, now, list(HOURLY)),
    ):
        by_at.setdefault(at.astimezone(UTC), zero(HOURLY))[counter] = n
    first = conn.execute("SELECT min(at) FROM site_counters_hour").fetchone()[0]
    cut = date.fromordinal(today.toordinal() - keep_days)
    slots: dict[tuple[date, int], list[datetime]] = {}
    t = since
    while t <= now:
        local = t.astimezone(PARIS)
        slots.setdefault((local.date(), local.hour), []).append(t)
        t += hour
    rows = []
    for at in shown:
        local = at.astimezone(PARIS)
        seen = []
        for k in range(1, 8):
            slot = (date.fromordinal(local.date().toordinal() - k), local.hour)
            ts = slots.get(slot)
            if not ts or first is None or min(ts) < first or slot[0] < cut:
                continue
            day = zero(HOURLY)
            for t in ts:
                for c, n in by_at.get(t, {}).items():
                    day[c] += n
            seen.append(day)
        ref = ({c: round(sum(d[c] for d in seen) / len(seen), 2) for c in HOURLY}
               if seen else None)  # fmt: skip
        rows.append({"at": local.isoformat(), **by_at.get(at, zero(HOURLY)), "ref": ref})
    n = sum(r["map"] for r in rows)
    if n < floor and any(r[c] for r in rows for c in HOURLY):
        rows = []
    return block({"n": n}, {}, rows=rows)


def days(conn, today: date, conf: dict, decidable: str) -> dict:
    """The last `window_days` Paris days, today included (its hours counted already)."""
    window = days_back(today, conf["window_days"])
    counts = counter_days(conn, window[0], today)
    received, decided = activity(conn, window[0], today, decidable)
    rows = [{"day": d.isoformat(), **counts.get(d, zero()), "contributions": received.get(d, 0),
             "decisions": decided.get(d, 0)} for d in window]  # fmt: skip
    return block({"n": sum(r["map"] for r in rows)}, {}, rows=rows)


def months_back(today: date, n: int) -> list[date]:
    """The first days of the `n` months up to today's, oldest first."""
    k = today.year * 12 + today.month - 1
    return [date((k - i) // 12, (k - i) % 12 + 1, 1) for i in range(n - 1, -1, -1)]


def weeks(conn, today: date, conf: dict, decidable: str) -> dict:
    """The weeks (from Monday) of the last `months` months: from the Monday of the week of
    its first day (kept: days are kept the 13 whole months before the current one) to this
    week, the days' figures added up."""
    first = monday(months_back(today, conf["months"])[0])
    counts = counter_days(conn, first, today)
    received, decided = activity(conn, first, today, decidable)
    rows = []
    w = first
    while w <= today:
        span = [date.fromordinal(w.toordinal() + i) for i in range(7)]
        row = {"week": w.isoformat(), **zero(), "contributions": 0, "decisions": 0}
        for d in span:
            for c, n in counts.get(d, {}).items():
                row[c] += n
            row["contributions"] += received.get(d, 0)
            row["decisions"] += decided.get(d, 0)
        rows.append(row)
        w = date.fromordinal(w.toordinal() + 7)
    return block({"n": sum(r["map"] for r in rows)}, {}, rows=rows)


def months(conn, today: date, conf: dict) -> dict:
    """Sign-ups by month over the last `months` months (accounts.created_month: the only
    date an account keeps), test accounts and unclaimed placeholders left out."""
    window = months_back(today, conf["months"])
    got = dict(conn.execute(
        "SELECT created_month, count(*) FROM accounts WHERE NOT test"
        " AND (password_hash IS NOT NULL OR osm_id IS NOT NULL) AND created_month >= %s"
        " GROUP BY 1", (window[0],)).fetchall())  # fmt: skip
    rows = [{"month": m.strftime("%Y-%m"), "signups": got.get(m, 0)} for m in window]
    return block({"n": sum(r["signups"] for r in rows)}, {}, rows=rows)


def sends(conn, decidable: str) -> dict[str, dict]:
    """Every decidable send not withdrawn, of no test account: its day (the earliest of its
    pieces), when it was decided (the latest decision, once every piece has one), whether a
    piece waits now."""
    out: dict[str, dict] = {}
    for key, day, decided, status in conn.execute(
        f"SELECT {SEND}, c.day, c.decided_on, c.status {FROM}"
        f" WHERE {decidable} AND c.status <> 'withdrawn' AND {NOT_TEST}"
    ):
        s = out.setdefault(key, {"day": day, "decided": [], "waiting": False})
        s["day"] = min(s["day"], day)
        s["decided"].append(decided)
        s["waiting"] |= status == "pending"
    for s in out.values():
        s["decided"] = None if None in s["decided"] else max(s["decided"])
    return out


def queue(conn, today: date, conf: dict, decidable: str) -> dict:
    """« La file grossit-elle ? »: sends in and decided a week (weeks from Monday), how many
    waited each day (made by then, not decided by then), what waits now, the oldest, and
    the median wait of the sends decided over the window."""
    all_ = list(sends(conn, decidable).values())
    window = days_back(today, conf["window_days"])
    weeks = []
    w = monday(window[0])
    while w <= today:
        end = date.fromordinal(w.toordinal() + 6)
        weeks.append({"week": w.isoformat(),
                      "in": sum(w <= s["day"] <= end for s in all_),
                      "decided": sum(s["decided"] is not None and w <= s["decided"] <= end
                                     for s in all_)})  # fmt: skip
        w = date.fromordinal(w.toordinal() + 7)
    pending_by_day = [{"day": d.isoformat(), "n": sum(
        s["day"] <= d and (s["decided"] is None or s["decided"] > d) for s in all_)}
        for d in window]  # fmt: skip
    waiting = [s["day"] for s in all_ if s["waiting"]]
    waits = sorted((s["decided"] - s["day"]).days for s in all_
                   if s["decided"] is not None and window[0] <= s["decided"] <= today)  # fmt: skip
    first = min((s["day"] for s in all_), default=None)
    measures = {"n": len(all_), "n_weeks": (today - first).days // 7 if first else 0}
    return block(measures, {"n": conf["contributions"], "n_weeks": conf["weeks"]},
                 weekly=weeks, pending_by_day=pending_by_day, pending_now=len(waiting),
                 oldest_days=(today - min(waiting)).days if waiting else None,
                 median_wait_days=median(waits))  # fmt: skip


def median(values: list[int]) -> float | None:
    if not values:
        return None
    mid = len(values) // 2
    return float(values[mid]) if len(values) % 2 else (values[mid - 1] + values[mid]) / 2


def contributors(conn, today: date, conf: dict, decidable: str) -> dict:
    """« Qui contribue ? »: accounts active a month (any contribution not withdrawn) and new
    ones (their first contribution that month), over the last 13 months; over the window,
    the share of accepted sends made by its three first accounts and its top by accepted
    sends (made in the window, accepted since)."""
    rows = conn.execute(
        f"SELECT c.author_id::text, c.day, {SEND}, c.status = ANY(%s) AND {decidable} {FROM}"
        f" WHERE c.author_id IS NOT NULL AND c.status <> 'withdrawn' AND {NOT_TEST}",
        (list(ACCEPTED),),
    ).fetchall()
    first_month: dict[str, str] = {}
    active: dict[str, set[str]] = {}
    for author, day, _, _ in rows:
        m = month_of(day)
        active.setdefault(m, set()).add(author)
        first_month[author] = min(first_month.get(author, m), m)
    months = sorted(active)[-13:]
    if months:
        months = [m for m in month_range(months[0], month_of(today))][-13:]
    monthly = [{"month": m, "active": len(active.get(m, ())),
                "new": sum(f == m for f in first_month.values())} for m in months]  # fmt: skip
    since = days_back(today, conf["window_days"])[0]
    recent = [r for r in rows if since <= r[1] <= today]
    accepted: dict[str, set[str]] = {}
    for author, _, send, ok in recent:
        if ok:
            accepted.setdefault(author, set()).add(send)
    ranked = sorted(((len(s), a) for a, s in accepted.items()), key=lambda t: (-t[0], t[1]))
    names = dict(conn.execute("SELECT id::text, pseudonym FROM accounts WHERE id::text = ANY(%s)",
                              ([a for _, a in ranked[: conf["top"]]],)).fetchall())  # fmt: skip
    top = [{"id": a, "pseudonym": names.get(a), "accepted": n} for n, a in ranked[: conf["top"]]]
    total = sum(n for n, _ in ranked)
    share = round(sum(n for n, _ in ranked[:3]) / total, 3) if total else None
    measures = {"n": len({r[0] for r in recent})}
    return block(measures, {"n": conf["active"]}, monthly=monthly, top3_share=share, top=top)


def month_range(first: str, last: str) -> list[str]:
    y, m = map(int, first.split("-"))
    out = []
    while f"{y:04d}-{m:02d}" <= last:
        out.append(f"{y:04d}-{m:02d}")
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


def osm(conn, conf: dict, decidable: str, server: str | None) -> dict:
    """« Quelle part part sur OSM ? »: the accepted sends, and among them those published on
    the server writing is offered on (the live one when none is), in conflict there, being
    sent, uncertain (a sending the job could not match, migration 022), and those that stay
    on Surveillance World. A send takes its pieces' furthest state: conflict, then
    uncertain, then sending, then published."""
    on = server or "live"
    states: dict[str, set[str]] = {}
    for send, state in conn.execute(
        f"SELECT {SEND}, p.state {FROM} LEFT JOIN osm_publications p ON p.uuid = c.uuid"
        f" AND p.server = %s WHERE c.status = ANY(%s) AND {decidable} AND {NOT_TEST}",
        (on, list(ACCEPTED)),
    ):
        states.setdefault(send, set()).add(state)
    counts = dict.fromkeys(("published", "conflict", "sending", "uncertain"), 0)
    for got in states.values():
        for state in ("conflict", "uncertain", "sending", "published"):
            if state in got:
                counts[state] += 1
                break
    accepted = len(states)
    return block({"n": accepted}, {"n": conf["accepted"]}, offered=server is not None,
                 server=on, accepted=accepted, **counts,
                 stays=accepted - sum(counts.values()))  # fmt: skip


def hidden(conn) -> dict:
    """« Retraits »: the cameras hidden now, by the month they were hidden."""
    monthly = [{"month": m, "n": n} for m, n in conn.execute(
        "SELECT to_char(added_on, 'YYYY-MM'), count(*) FROM hidden_cameras GROUP BY 1"
        " ORDER BY 1")]  # fmt: skip
    return block({"n": sum(r["n"] for r in monthly)}, {}, monthly=monthly)


# --- the suivi's « statistiques » (board 4.4, 2026-12-28) -----------------------------------
#
# One period at a time: its points (hours, days or months), its totals, the period before
# it, and the splits beside the charts. A number from before its counter was counted is
# None, never 0: `since` says from which day. Only the openings have an hour, so over 24 h
# the splits are today's (Paris). Nothing is split over fewer than `min_openings` openings,
# nor are the hours said, and a line under that many is "few", never its number
# (rules/stats.yaml). Where a sum or a difference of the figures shown would give a hidden
# one back, others are "withheld" with it (withheld()).

PERIODS = {"24h": 24, "7d": 7, "30d": 30, "13m": 13}
MAP, ADDED_GROUP = "map", "added"  # the two starts of counting: 021's, 036's
KNOWN = "(counter = ANY(%(known)s) OR counter LIKE 'from:%%' OR counter LIKE 'dep:%%')"
CLAIMED = "(password_hash IS NOT NULL OR osm_id IS NOT NULL)"
# A visitor's or a contributor's: not the team's, not a test account's.
OUTSIDE_TEAM = f"coalesce(a.role, 'contributor') = 'contributor' AND {NOT_TEST}"
SPLIT = ("opened", "phone", "computer", "sheet", "add", "received")


def every_day(conn, first: date, last: date) -> dict[date, dict[str, int]]:
    """counter_days, with migration 036's counters: {Paris day: {counter: n}}."""
    out: dict[date, dict[str, int]] = {}
    for d, counter, n in conn.execute(
        "SELECT d, counter, sum(n) FROM (SELECT day AS d, counter, n FROM site_counters"
        " UNION ALL SELECT (at AT TIME ZONE 'Europe/Paris')::date, counter, n"
        " FROM site_counters_hour) t WHERE d BETWEEN %(first)s AND %(last)s"
        f" AND {KNOWN} GROUP BY 1, 2",
        {"first": first, "last": last, "known": [*COUNTERS, *ADDED]},
    ):
        out.setdefault(d, {})[counter] = int(n)
    return out


def folded_months(conn, first: date) -> dict[date, dict[str, int]]:
    """The months already folded, from `first` on."""
    out: dict[date, dict[str, int]] = {}
    for month, counter, n in conn.execute(
        f"SELECT month, counter, n FROM site_counters_month WHERE month >= %(first)s AND {KNOWN}",
        {"first": first, "known": [*COUNTERS, *ADDED]},
    ):
        out.setdefault(month, {})[counter] = int(n)
    return out


def counting_since(conn) -> dict[str, tuple[date | None, datetime | None]]:
    """For `map` and for migration 036's counters: the first day counted (of a month folded,
    its first day) and, while that day is still kept by the hour, its first hour."""
    out = {}
    for group, where in ((MAP, "counter = 'map'"), (ADDED_GROUP, "counter <> ALL(%(known)s)")):
        args = {"known": list(COUNTERS)}
        day = conn.execute(
            "SELECT min(d) FROM (SELECT month AS d, counter FROM site_counters_month"
            " UNION ALL SELECT day, counter FROM site_counters"
            " UNION ALL SELECT (at AT TIME ZONE 'Europe/Paris')::date, counter"
            f" FROM site_counters_hour) t WHERE {where}", args).fetchone()[0]  # fmt: skip
        at = conn.execute(f"SELECT min(at) FROM site_counters_hour WHERE {where}", args
                          ).fetchone()[0]  # fmt: skip
        first_hour = at if at and at.astimezone(PARIS).date() == day else None
        out[group] = (day, first_hour)
    return out


def total(values: list[int | None]) -> int | None:
    """The sum of the values counted; None when none was."""
    known = [v for v in values if v is not None]
    return sum(known) if known else None


def received_by_day(conn, first: date, last: date) -> dict[date, int]:
    """The new cameras the API received each day from `first` to `last`, read in the
    contributions themselves: nothing of them is counted apart. The team's and test
    accounts' are left out, as their visits are, and those cancelled since (withdrawn,
    refused, undone)."""
    return dict(conn.execute(
        f"SELECT coalesce(c.received_on, c.day) AS d, count(*) {FROM} WHERE c.kind = 'add'"
        " AND c.merged_from IS NULL AND c.status NOT IN ('withdrawn', 'rejected', 'undone')"
        f" AND {OUTSIDE_TEAM} AND coalesce(c.received_on, c.day) BETWEEN %s AND %s GROUP BY d",
        (first, last)).fetchall())  # fmt: skip


# --- what is hidden beside the small figures -------------------------------------------------
#
# Every block that splits the openings (24 h, 7 days, 30 days, 13 months, each month of the
# export) says sums of the same days, and a load has one device and one source, so a day's
# lines of each add up to its openings, which the charts draw. So, split by split: a block
# with one line hidden hides its next smallest too; then, while the figures said, put
# together, give back a hidden one or a few days' own under the floor, one more is withheld
# among those it comes from (a short period before a month, a month before the 13).


def add(row: dict, other: dict, f: Fraction) -> None:
    """row += f * other, the zeros left out."""
    for k, c in other.items():
        row[k] = row.get(k, 0) + f * c
        if not row[k]:
            del row[k]


def eliminated(sums: list[tuple[dict, tuple | None]]) -> dict:
    """Gauss-Jordan, exact, of sums of unknowns, each with the figure said that states it
    (None: known to anyone): {pivot: (its row, {figure: its share of the row})}."""
    pivots: dict = {}
    for terms, figure in sums:
        row = {k: Fraction(c) for k, c in terms.items()}
        made = {figure: Fraction(1)} if figure else {}
        for k in [k for k in row if k in pivots]:
            f = row[k]
            add(made, pivots[k][1], -f)
            add(row, pivots[k][0], -f)
        if not row:
            continue
        k = next(iter(row))
        f = row[k]
        row = {j: c / f for j, c in row.items()}
        made = {j: c / f for j, c in made.items()}
        for other, by in pivots.values():
            if k in other:
                g = other[k]
                add(by, made, -g)
                add(other, row, -g)
        pivots[k] = (row, made)
    return pivots


def given_by(pivots: dict, target: dict) -> set:
    """The figures said from which the sum `target` comes; empty when it does not, or comes
    from what anyone knows."""
    rest = {k: Fraction(c) for k, c in target.items()}
    made: dict = {}
    for k in [k for k in rest if k in pivots]:
        f = rest[k]
        add(made, pivots[k][1], f)
        add(rest, pivots[k][0], -f)
    return set() if rest else set(made)


def opened(counts: dict[str, int]) -> int:
    return counts.get("phone", 0) + counts.get("computer", 0)


def hidden_in(family: tuple, days_: list, views: list, floor: int) -> set[tuple]:
    """The (view, line) no block says, of one split's lines (`family`). `days_` is [(the
    views a few days are in, their counts)]; `views` in the order they are withheld in."""
    inside = {v: [i for i, (names, _) in enumerate(days_) if v in names] for v in views}
    value = {(v, line): sum(days_[i][1].get(line, 0) for i in inside[v])
             for v in views for line in family}  # fmt: skip
    total = {v: sum(opened(days_[i][1]) for i in inside[v]) for v in views}
    split, source = len(family) > 1, family[0].startswith("from:")
    hidden = {(v, line) for (v, line), n in value.items() if n < floor or total[v] < floor}
    if split:
        for v in views:
            there = [(v, line) for line in family if value[v, line] or not source]
            shown = [k for k in there if k not in hidden]
            if len(there) - len(shown) == 1 and shown:
                hidden.add(min(shown, key=lambda k: (value[k], k[1])))

    def of(v, line) -> dict:
        return {(i, line): 1 for i in inside[v]}

    # Known to anyone: a few days' openings (and that without any there is nothing), and,
    # of a period's screen, that a source it does not list has none.
    known = []
    for i, (_, counts) in enumerate(days_):
        if split:
            known.append(({(i, line): 1 for line in family}, None))
        if not opened(counts) and family[0] != "received":
            known += [({(i, line): 1}, None) for line in family]
    if source:
        known += [(of(v, line), None) for v in views for line in family
                  if isinstance(v, str) and total[v] >= floor and not value[v, line]]  # fmt: skip
    few = [{(i, line): 1} for i, (_, counts) in enumerate(days_) for line in family
           if 0 < counts.get(line, 0) < floor]  # fmt: skip
    while True:
        pivots = eliminated(known + [(of(*k), k) for k in value if k not in hidden])
        for target in (*few, *[of(*k) for k in sorted(hidden, key=repr) if value[k]]):
            used = given_by(pivots, target)
            if used:
                hidden.add(min(used, key=lambda k: (views.index(k[0]), value[k], k[1])))
                break
        else:
            return hidden


def split_figures(conn, today: date, added: date | None, floor: int) -> dict:
    """{view: (its counts, the lines withheld)} of every block that splits the openings:
    "24h", "7d", "30d", "13m" and each month (its first day) since `added`, when migration
    036's counting began; {} before."""
    if added is None or added > today:
        return {}
    window = months_back(today, PERIODS["13m"])
    first = max(window[0], added)
    days_ = every_day(conn, first, today)
    for month, counts in folded_months(conn, window[0]).items():
        if month >= added.replace(day=1):
            at = days_.setdefault(month, {})
            for counter, n in counts.items():
                at[counter] = at.get(counter, 0) + n
    for d, n in received_by_day(conn, first, today).items():
        days_.setdefault(d, {})["received"] = n
    months_ = [m for m in window if m >= added.replace(day=1)]
    recent = {p: date.fromordinal(today.toordinal() - n + 1)
              for p, n in (("7d", 7), ("30d", 30), ("24h", 1))}  # fmt: skip
    views = [*recent, *months_, "13m"]
    # The days no figure tells apart are one.
    alike: dict[tuple, dict[str, int]] = {}
    for d, counts in days_.items():
        names = ("13m", d.replace(day=1), *(p for p, start in recent.items() if d >= start))
        at = alike.setdefault(names, {})
        for counter, n in counts.items():
            at[counter] = at.get(counter, 0) + n
    parts = list(alike.items())
    lines = {line for _, counts in parts for line in counts}
    families = [
        ("phone", "computer"),
        tuple(sorted(c for c in lines if c.startswith("from:"))),
        *[(c,) for c in ("sheet", "add", "received")],
        *[(c,) for c in sorted(lines) if c.startswith("dep:")],
    ]
    out: dict = {v: ({}, set()) for v in views}
    for names, counts in parts:
        for v in names:
            if v in out:
                for counter, n in counts.items():
                    out[v][0][counter] = out[v][0].get(counter, 0) + n
    for family in filter(None, families):
        for v, line in hidden_in(family, parts, views, floor):
            out[v][1].add(line)
    return out


def splits(counts: dict[str, int] | None, kept_back: set, floor: int) -> dict:
    """What is split, of the period's `counts` (None: not counted yet; the adds `received`
    with them): nothing under `floor` openings (`few`), no line under it ("few"), none of
    `kept_back` ("withheld"), a département named from the floor."""
    none = {"few": False, "sources": [], "departements": []}
    if counts is None:
        return {**none, "parts": dict.fromkeys(SPLIT)}
    if opened(counts) < floor:
        return {**none, "few": True, "parts": dict.fromkeys(SPLIT, "few")}

    def said(line: str, n: int):
        return "few" if n < floor else "withheld" if line in kept_back else n

    def shown(line: str, n: int) -> bool:
        return n >= floor and line not in kept_back

    sources = [(k, v) for k, v in counts.items() if k.startswith("from:") and v]
    # « autres sites » last; the hidden lines after the others, by name: no order says a size.
    sources.sort(key=lambda t: (t[0] == "from:other", not shown(*t),
                                -t[1] if shown(*t) else 0, t[0]))  # fmt: skip
    deps = sorted(
        ((k, v) for k, v in counts.items() if k.startswith("dep:") and shown(k, v)),
        key=lambda t: (-t[1], t[0]),
    )
    return {
        "few": False,
        "parts": {
            "opened": opened(counts),
            **{name: said(name, counts.get(name, 0)) for name in SPLIT[1:]},
        },
        "sources": [{"source": k.removeprefix("from:"), "n": said(k, v)} for k, v in sources],
        "departements": [{"code": k.removeprefix("dep:"), "n": v} for k, v in deps[:4]],
    }


def signups_by_day(conn, first: date, last: date) -> tuple[dict[date, int], date | None]:
    """Accounts made a day (test accounts and placeholders left out), and the day from which
    they are all dated: an account made before migration 028 has its month only."""
    days_ = dict(conn.execute(
        f"SELECT created_on, count(*) FROM accounts WHERE NOT test AND {CLAIMED}"
        " AND created_on BETWEEN %s AND %s GROUP BY 1", (first, last)).fetchall())  # fmt: skip
    undated, dated_from = conn.execute(
        "SELECT coalesce(bool_or(created_on IS NULL AND created_month >= %s), false),"
        f" min(created_on) FROM accounts WHERE NOT test AND {CLAIMED}",
        (first.replace(day=1),)).fetchone()  # fmt: skip
    return days_, (dated_from or last) if undated else None


def hour_points(conn, now: datetime, since: tuple) -> tuple[list, list, list]:
    """The map's loads of the last 24 hours and of the 24 before, hour by hour, None where
    not counted yet; and the starts of the last 24 (Paris time)."""
    hour = timedelta(hours=1)
    slots = [now - hour * i for i in range(47, -1, -1)]
    got = {at.astimezone(UTC): n for at, n in conn.execute(
        "SELECT at, n FROM site_counters_hour WHERE counter = 'map' AND at BETWEEN %s AND %s",
        (slots[0], now))}  # fmt: skip
    day, first_hour = since

    def loads(at: datetime) -> int | None:
        before = first_hour is not None and at < first_hour
        if day is None or at.astimezone(PARIS).date() < day or before:
            return None
        return got.get(at, 0)

    values = [loads(at) for at in slots]
    return values[24:], values[:24], [at.astimezone(PARIS) for at in slots[24:]]


def screen(conn, period: str, conf: dict, decidable: str) -> dict:
    """GET /api/review/stats?period=: see the block above."""
    now = this_hour()
    today = now.astimezone(PARIS).date()
    since = counting_since(conn)
    map_from, added_from = since[MAP][0], since[ADDED_GROUP][0]
    n = PERIODS[period]
    signups_since = None

    def loads(days_: list[date], got: dict) -> list[int | None]:
        return [None if map_from is None or d < map_from else got.get(d, {}).get("map", 0)
                for d in days_]  # fmt: skip

    if period == "24h":
        maps, before, ats = hour_points(conn, now, since[MAP])
        keys = [at.isoformat() for at in ats]
        start = ats[0].date()
        received, _ = activity(conn, today, today, decidable)
        changes = [None] * len(keys)
        changes_total = received.get(today, 0)
        made, signups_since = signups_by_day(conn, today, today)
        signups = [None] * len(keys)
        signups_total = made.get(today, 0)
        signups_before = None
        counted_before = before[0] is not None
    elif period == "13m":
        months_ = months_back(today, n)
        start = months_[0]
        kept = folded_months(conn, start)
        by_month = {m: kept.get(m, {}).get("map", 0) for m in months_}
        for d, counts in every_day(conn, start, today).items():
            by_month[d.replace(day=1)] += counts.get("map", 0)
        maps = [None if map_from is None or m < map_from.replace(day=1) else by_month[m]
                for m in months_]  # fmt: skip
        keys = [month_of(m) for m in months_]
        received, _ = activity(conn, start, today, decidable)
        changes = [sum(v for d, v in received.items() if month_of(d) == k) for k in keys]
        changes_total = sum(changes)
        made = {r["month"]: r["signups"] for r in months(conn, today, {"months": n})["rows"]}
        signups = [made[k] for k in keys]
        signups_total = sum(signups)
        before, signups_before, counted_before = [], None, False
    else:
        window = days_back(today, n)
        start = window[0]
        previous = days_back(date.fromordinal(start.toordinal() - 1), n)
        got = every_day(conn, previous[0], today)
        maps, before = loads(window, got), loads(previous, got)
        keys = [d.isoformat() for d in window]
        received, _ = activity(conn, start, today, decidable)
        changes = [received.get(d, 0) for d in window]
        changes_total = sum(changes)
        made, signups_since = signups_by_day(conn, previous[0], today)
        signups = [None if signups_since and d < signups_since else made.get(d, 0)
                   for d in window]  # fmt: skip
        signups_total = sum(n for n in signups if n is not None)
        signups_before = (None if signups_since and signups_since > previous[0]
                          else sum(made.get(d, 0) for d in previous))  # fmt: skip
        counted_before = map_from is not None and map_from <= previous[0]

    floor = conf["min_openings"]
    blocks = split_figures(conn, today, added_from, floor)
    split = splits(*blocks.get(period, (None, set())), floor=floor)
    points = [{"at": k, "map": m, "changes": c, "signups": s}
              for k, m, c, s in zip(keys, maps, changes, signups, strict=True)]  # fmt: skip
    # An hour drawn beside « 1 changement » would date it: none under the floor.
    hours_few = period == "24h" and total(maps) is not None and total(maps) < floor
    last_month = months_back(today, 2)[0]
    devices = None
    # The month before as a whole, or not at all, and as the months say it.
    if period != "13m" and last_month in blocks:
        seen, held = blocks[last_month]
        if opened(seen) >= floor and all(
            seen.get(c, 0) >= floor and c not in held for c in ("phone", "computer")
        ):
            devices = {"month": month_of(last_month), "phone": seen["phone"],
                       "computer": seen["computer"]}  # fmt: skip
    return {
        "period": period,
        "today": today.isoformat(),
        "start": start.isoformat(),
        "since": {
            "map": map_from and map_from.isoformat(),
            "added": added_from and added_from.isoformat(),
            "signups": signups_since and signups_since.isoformat(),
        },
        "points": [] if hours_few else points,
        "hours_few": hours_few,
        "totals": {"map": total(maps), "changes": changes_total, "signups": signups_total},
        "before": {
            "map": total(before) if counted_before else None,
            "signups": signups_before,
        },
        "month_before": devices,
        **split,
        "min_openings": floor,
    }


def review_stats(conn, decidable: str, server: str | None) -> dict:
    """GET /api/review/stats, now: `decidable`, the review's SQL condition (app.DECIDABLE);
    `server`, the OSM server writing is offered on, None when it is not."""
    every = rules()
    conf = every["blocks"]
    now = this_hour()
    today = now.astimezone(PARIS).date()
    return {
        "today": today.isoformat(),
        "hours": hours(conn, now, today, every["hour_retention_days"], every["min_openings"]),
        "days": days(conn, today, conf["days"], decidable),
        "weeks": weeks(conn, today, conf["weeks"], decidable),
        "months": months(conn, today, conf["months"]),
        "queue": queue(conn, today, conf["queue"], decidable),
        "contributors": contributors(conn, today, conf["contributors"], decidable),
        "osm": osm(conn, conf["osm"], decidable, server),
        "hidden": hidden(conn),
    }
