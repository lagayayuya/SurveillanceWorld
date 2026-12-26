from dataclasses import replace

from lacarte.api.confirm import Row, agreements, d2_agreements


def v(uuid, author, answer, status="pending", decided=False):
    return Row(uuid, "verify", author, status, answer=answer, decided=decided)


def m(uuid, author, x, y=0.0, status="pending"):
    return Row(uuid, "move", author, status, x=x, y=y)


def op(uuid, author, kind, target, status="pending"):
    return Row(uuid, kind, author, status, target=target)


# --- counting (both modes) ---------------------------------------------------------------


def test_not_found_is_agreed_by_other_not_found_and_disputed_by_present():
    rows = [v("p", "ana", "not_found"), v("a", "bob", "not_found"), v("b", "cy", "present"),
            v("c", "dee", "unsure")]  # fmt: skip
    assert agreements(rows, 3) == {"p": (1, 1), "a": (1, 1)}


def test_moves_agree_within_the_distance_and_opinions_count():
    rows = [m("p", "ana", 0.0), m("near", "bob", 2.9), m("far", "cy", 10.0),
            op("o1", "dee", "agree", "p"), op("o2", "eve", "disagree", "p")]  # fmt: skip
    got = agreements(rows, 3)
    assert got["p"] == (2, 1)  # bob's move, dee's opinion; eve disagrees; cy is elsewhere
    assert got["far"] == (0, 0)


def test_authors_count_once_and_never_for_their_own_proposal():
    rows = [m("p", "ana", 0.0), op("o1", "ana", "agree", "p"), op("o2", "bob", "agree", "p"),
            op("o3", "bob", "agree", "p"), m("again", "bob", 1.0)]  # fmt: skip
    assert agreements(rows, 3)["p"] == (1, 0)


def test_rejected_contributions_count_for_nothing():
    rows = [m("p", "ana", 0.0), op("o1", "bob", "agree", "p", status="rejected")]
    assert agreements(rows, 3) == {"p": (0, 0)}


def test_a_disabled_account_s_voice_counts_for_nothing():
    """Lot 2: an account an administrator disabled or suspended agrees and disagrees with
    nothing any more; its own proposal is still counted."""
    off = lambda row: replace(row, disabled=True)  # noqa: E731
    rows = [m("p", "ana", 0.0), off(op("o1", "bob", "agree", "p")), off(m("near", "cy", 1.0)),
            op("o2", "dee", "disagree", "p"), off(m("q", "eve", 50.0)),
            op("o3", "fay", "agree", "q")]  # fmt: skip
    got = agreements(rows, 3)
    assert got["p"] == (0, 1) and got["q"] == (1, 0)
    d = lambda u, a, deg: Row(u, "direction", a, "pending", direction_deg=deg)  # noqa: E731
    answers = [d("d1", "ana", 90), off(d("d2", "bob", 95)), off(d("d3", "cy", 200))]
    assert d2_agreements(answers, 20)["d1"] == (0, 0)


def test_a_present_verify_is_not_a_proposal():
    assert agreements([v("a", "ana", "present"), v("b", "bob", "present")], 3) == {}
