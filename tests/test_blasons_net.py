"""lacarte_blasons.net: the pace per host and the back-off, on a fake clock and transport."""

from __future__ import annotations

import json

import pytest

from lacarte_blasons import net


class FakeClock:
    def __init__(self):
        self.t = 1000.0
        self.sleeps: list[float] = []

    def monotonic(self) -> float:
        return self.t

    def sleep(self, s: float) -> None:
        self.sleeps.append(s)
        self.t += s


class FakeTransport:
    def __init__(self, clock: FakeClock, answers=None, cost: float = 0.1):
        self.clock = clock
        self.answers = list(answers or [])
        self.calls: list[tuple[float, str, dict]] = []
        self.cost = cost

    def __call__(self, url, headers):
        self.calls.append((self.clock.t, url, headers))
        self.clock.t += self.cost
        a = self.answers.pop(0) if self.answers else net.Response(200, {}, b"{}")
        if isinstance(a, Exception):
            raise a
        return a


def client(answers=None, **kw):
    clock = FakeClock()
    tr = FakeTransport(clock, answers)
    return net.Polite(tr, clock, ua="test-agent", **kw), tr, clock


def test_two_requests_to_one_host_are_a_second_apart_others_are_not_held():
    c, tr, _ = client()
    c.get("https://a.example/1")
    c.get("https://a.example/2")
    c.get("https://b.example/1")
    c.get("https://a.example/3")
    times = {}
    for t, url, _ in tr.calls:
        times.setdefault(url.split("/")[2], []).append(t)
    a = times["a.example"]
    assert all(later - earlier >= 1.0 - 1e-9 for earlier, later in zip(a, a[1:], strict=False))
    # b.example was asked right after a.example's second request, without waiting a second.
    assert times["b.example"][0] - a[1] < 0.5


def test_a_429_waits_its_retry_after_then_succeeds():
    c, tr, clock = client(
        [net.Response(429, {"retry-after": "120"}, b""), net.Response(200, {}, b"ok")]
    )
    r = c.get("https://a.example/x")
    assert r.body == b"ok" and len(tr.calls) == 2
    assert tr.calls[1][0] - tr.calls[0][0] >= 120
    assert c.stats.retries == 1


def test_a_503_without_retry_after_doubles_its_wait():
    c, tr, _ = client(
        [net.Response(503, {}, b"")] * 3 + [net.Response(200, {}, b"ok")], base_delay=5
    )
    c.get("https://a.example/x")
    gaps = [b[0] - a[0] for a, b in zip(tr.calls, tr.calls[1:], strict=False)]
    assert gaps[0] >= 5 and gaps[1] >= 10 and gaps[2] >= 20


def test_a_lagged_api_answer_is_waited_out_like_a_429():
    lag = json.dumps({"error": {"code": "maxlag", "info": "Waiting"}}).encode()
    c, tr, _ = client(
        [net.Response(200, {"retry-after": "7"}, lag), net.Response(200, {}, b'{"q": 1}')]
    )
    assert c.get_json("https://api.example/w/api.php", {"action": "query"}) == {"q": 1}
    assert "maxlag=5" in tr.calls[0][1] and "format=json" in tr.calls[0][1]
    assert tr.calls[1][0] - tr.calls[0][0] >= 7


def test_retry_after_is_bounded():
    c, _, clock = client(
        [net.Response(429, {"retry-after": "999999"}, b""), net.Response(200, {}, b"")]
    )
    c.get("https://a.example/x")
    assert max(clock.sleeps) <= net.MAX_WAIT_S


def test_a_request_gives_up_after_its_tries_and_the_client_after_repeated_failures():
    c, tr, _ = client([net.Response(503, {}, b"")] * 100, tries=3, max_failures=2)
    with pytest.raises(net.GiveUp):
        c.get("https://a.example/1")
    assert len(tr.calls) == 3
    with pytest.raises(net.GiveUp):
        c.get("https://a.example/2")
    n = len(tr.calls)
    with pytest.raises(net.GiveUp, match="in a row"):
        c.get("https://a.example/3")
    assert len(tr.calls) == n  # nothing more is asked


def test_a_network_error_is_retried():
    c, tr, _ = client([OSError("reset"), net.Response(200, {}, b"ok")])
    assert c.get("https://a.example/x").body == b"ok"


def test_a_404_is_an_answer_and_a_403_an_error():
    c, _, _ = client([net.Response(404, {}, b""), net.Response(403, {}, b"")])
    assert c.get("https://a.example/x").status == 404
    with pytest.raises(net.HttpError):
        c.get("https://a.example/y")


def test_the_user_agent_names_no_project(monkeypatch):
    monkeypatch.delenv(net.UA_ENV, raising=False)
    assert net.user_agent() == net.DEFAULT_UA
    for word in ("carte", "surveillance", "http", "@"):
        assert word not in net.DEFAULT_UA.lower()
    monkeypatch.setenv(net.UA_ENV, "other/1.0")
    assert net.user_agent() == "other/1.0"
    c, tr, _ = client()
    c.get("https://a.example/x")
    assert tr.calls[0][2]["User-Agent"] == "test-agent"


def test_retry_after_reads_seconds_and_dates():
    assert net.retry_after("30") == 30
    assert net.retry_after(None) is None
    assert net.retry_after("Thu, 01 Jan 2026 00:01:00 GMT", now_epoch=1767225600) == 60


def test_a_refused_host_is_asked_more_slowly_afterwards():
    answers = [net.Response(429, {"retry-after": "1"}, b"")] + [net.Response(200, {}, b"")] * 3
    c, tr, _ = client(answers)
    c.get("https://a.example/1")
    c.get("https://a.example/2")
    c.get("https://b.example/1")
    t = [x[0] for x in tr.calls]
    assert t[2] - t[1] >= 1.9  # a.example: about twice the base interval
    assert 1.0 < c.slow["a.example"] < 2.0 and "b.example" not in c.slow
