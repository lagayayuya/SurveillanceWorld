"""The only way to the network: one request at a time, paced per host (Wikimedia's robot policy).

- Who asks: the User-Agent is `BLASONS_USER_AGENT`, else a generic one naming no project,
  address or person.
- How fast: at least `interval` seconds between two requests to the same host.
- MediaWiki APIs get `maxlag=5`; a lagged server answers with an error `maxlag` (in the JSON
  body, sometimes with a 200): it is waited out like a 429.
- Slower after a refusal: a 429 or a 5xx doubles that host's interval (up to 8 times);
  each later success brings it back by 5 %.
- Trying again: a 429, a 5xx, a maxlag or a network error waits `Retry-After` when given
  (bounded), else a doubling delay; after `tries` attempts the request fails (GiveUp). After
  `max_failures` failed requests in a row the client refuses to go on (GiveUp too): the
  caller stops cleanly, its cache kept, and a later run resumes.
- A 404 is no failure: the caller records the file as missing.

The clock and the transport are injected: the tests run the pacing with a fake clock.
"""

from __future__ import annotations

import email.utils
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Protocol

UA_ENV = "BLASONS_USER_AGENT"
DEFAULT_UA = "blasons-build/0.1 (coat-of-arms thumbnails for an open-source map)"
RETRY_STATUS = frozenset({429, 500, 502, 503, 504})
SLOW_MAX = 8  # a refused host's interval grows to at most 8 times the base one
MAX_WAIT_S = 3600.0  # a Retry-After is honoured up to an hour


class GiveUp(RuntimeError):
    """The server keeps refusing or failing: stop, keep what is cached, resume later."""


class HttpError(RuntimeError):
    def __init__(self, url: str, status: int):
        super().__init__(f"HTTP {status}: {url}")
        self.url, self.status = url, status


class Clock(Protocol):
    def monotonic(self) -> float: ...
    def sleep(self, seconds: float) -> None: ...


class RealClock:
    def monotonic(self) -> float:
        return time.monotonic()

    def sleep(self, seconds: float) -> None:
        if seconds > 0:
            time.sleep(seconds)


@dataclass
class Response:
    status: int
    headers: dict[str, str]
    body: bytes


# (url, headers) -> Response; raises OSError on a network failure.
Transport = Callable[[str, dict[str, str]], Response]


def urllib_transport(url: str, headers: dict[str, str]) -> Response:
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return Response(r.status, {k.lower(): v for k, v in r.headers.items()}, r.read())
    except urllib.error.HTTPError as e:
        body = e.read() if e.fp else b""
        return Response(e.code, {k.lower(): v for k, v in (e.headers or {}).items()}, body)


def user_agent() -> str:
    return os.environ.get(UA_ENV, "").strip() or DEFAULT_UA


def retry_after(value: str | None, now_epoch: float | None = None) -> float | None:
    """Seconds to wait from a Retry-After header (seconds or an HTTP date), None if absent."""
    if not value:
        return None
    value = value.strip()
    if value.isdigit():
        return float(value)
    try:
        when = email.utils.parsedate_to_datetime(value)
    except (TypeError, ValueError):
        return None
    now = time.time() if now_epoch is None else now_epoch
    return max(0.0, when.timestamp() - now)


@dataclass
class Stats:
    requests: Counter = field(default_factory=Counter)  # per host
    statuses: Counter = field(default_factory=Counter)  # "host status"
    retries: int = 0
    waited_s: float = 0.0
    bytes: int = 0

    def as_dict(self) -> dict[str, Any]:
        return {
            "requests": dict(self.requests),
            "statuses": dict(self.statuses),
            "retries": self.retries,
            "waited_s": round(self.waited_s, 1),
            "bytes": self.bytes,
        }


class Polite:
    def __init__(
        self,
        transport: Transport = urllib_transport,
        clock: Clock | None = None,
        *,
        interval: float = 1.0,
        tries: int = 5,
        base_delay: float = 5.0,
        max_failures: int = 5,
        ua: str | None = None,
        log: Callable[[str], None] | None = None,
    ):
        self.transport = transport
        self.clock = clock or RealClock()
        self.interval = interval
        self.tries = tries
        self.base_delay = base_delay
        self.max_failures = max_failures
        self.ua = ua or user_agent()
        self.last: dict[str, float] = {}
        self.slow: dict[str, float] = {}  # a host's own interval, larger after a refusal
        self.failures = 0
        self.stats = Stats()
        self.log = log

    def _wait(self, host: str) -> None:
        last = self.last.get(host)
        if last is not None:
            gap = last + self.slow.get(host, self.interval) - self.clock.monotonic()
            if gap > 0:
                self.clock.sleep(gap)
                self.stats.waited_s += gap

    def _backoff(self, attempt: int, header: str | None) -> None:
        wait = retry_after(header)
        if wait is None:
            wait = self.base_delay * 2**attempt
        wait = min(max(wait, self.interval), MAX_WAIT_S)
        self.stats.retries += 1
        self.stats.waited_s += wait
        if self.log and wait >= 30:
            self.log(f"waiting {wait:.0f} s before trying again")
        self.clock.sleep(wait)

    def get(self, url: str, *, accept: str = "*/*", json_api: bool = False) -> Response:
        """The response of a GET (2xx or 404), after pacing and retries; GiveUp otherwise."""
        if self.failures >= self.max_failures:
            raise GiveUp(f"{self.failures} failed requests in a row: stopping")
        host = urllib.parse.urlsplit(url).hostname or ""
        headers = {"User-Agent": self.ua, "Accept": accept}
        for attempt in range(self.tries):
            self._wait(host)
            self.stats.requests[host] += 1
            try:
                r = self.transport(url, headers)
            except OSError:
                self.last[host] = self.clock.monotonic()
                self.stats.statuses[f"{host} network"] += 1
                self._backoff(attempt, None)
                continue
            self.last[host] = self.clock.monotonic()
            self.stats.statuses[f"{host} {r.status}"] += 1
            self.stats.bytes += len(r.body)
            lagged = json_api and r.status == 200 and _maxlag(r.body)
            if r.status in RETRY_STATUS or lagged:
                # Slower on this host from now on (doubled, up to SLOW_MAX times), then the wait.
                cur = self.slow.get(host, self.interval)
                self.slow[host] = min(cur * 2, self.interval * SLOW_MAX)
                self._backoff(attempt, r.headers.get("retry-after"))
                continue
            if 200 <= r.status < 300 or r.status == 404:
                self.failures = 0
                if host in self.slow:  # back towards the base pace, slowly
                    self.slow[host] = max(self.interval, self.slow[host] * 0.95)
                return r
            self.failures += 1
            raise HttpError(url, r.status)
        self.failures += 1
        raise GiveUp(f"no answer after {self.tries} tries: {url}")

    def get_json(self, url: str, params: dict[str, str], *, api: bool = True) -> Any:
        """A MediaWiki API (maxlag=5, JSON) or a SPARQL endpoint (api=False) as JSON."""
        q = dict(params)
        if api:
            q.update(format="json", formatversion="2", maxlag="5")
        full = url + "?" + urllib.parse.urlencode(q)
        accept = "application/json" if api else "application/sparql-results+json"
        r = self.get(full, accept=accept, json_api=api)
        if r.status != 200:
            raise HttpError(full, r.status)
        return json.loads(r.body)


def _maxlag(body: bytes) -> bool:
    if b"maxlag" not in body[:2000]:
        return False
    try:
        err = json.loads(body).get("error") or {}
    except (ValueError, AttributeError):
        return False
    return err.get("code") == "maxlag"
