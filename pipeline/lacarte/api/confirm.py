"""Agreement on proposals, and validation (DECISIONS.md 2026-09-29).

A proposal is a move, a "not found" verify, or an add (phase "Ajouter": a camera the map
does not have). Other contributors agree or disagree with it
through their own contributions and through opinions (kinds agree / disagree, `target` =
the proposal). Counted per distinct author other than the proposal's:

- not found: agree = other "not found" verifies + agree opinions;
             disagree = other "present" verifies + disagree opinions;
- move:      agree = other moves within `move_within_m` + agree opinions;
             disagree = disagree opinions (a move elsewhere is another proposal);
- add:       agree = agree opinions; disagree = disagree opinions (another add nearby is
             another proposal, the phone shows it before sending).

A "Compléter" answer (phase D2: shape, direction, operator) is agreed by another author's
answer to the same question (rules/participation.yaml confirm): the same shape (and the
same number of domes when both « Multi-boules » give one), the same operator (class, and
the name when both give one), a direction within `direction_within_deg`;
another answer disagrees. "Je ne sais pas" and "Je ne vois pas" neither agree nor disagree.
A disabled account's contributions (lot 2: an administrator disabled or suspended it)
neither agree nor disagree with anything; its own proposals are still counted.

The counts decide nothing: they are said beside a proposal, and exported with it.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

PROPOSAL_ANSWERS = ("not_found",)
D2_KINDS = ("shape", "direction", "operator", "height", "tilt")  # height, tilt: phase D3
NO_ANSWER = ("unknown", "not_visible")  # "Je ne sais pas", "Je ne vois pas"
# Statuses after which a contribution says nothing any more (rejected; withdrawn by its
# author, migration 008; undone, migration 028).
CLOSED = ("rejected", "withdrawn", "undone")


@dataclass(frozen=True)
class Row:
    uuid: str
    kind: str  # verify | move | add | agree | disagree | shape | direction | operator
    author: str
    status: str  # pending | validated | rejected | applied | superseded | conflict | withdrawn
    answer: str | None = None  # verify
    x: float = math.nan  # move: new position, metres
    y: float = math.nan
    target: str | None = None  # agree / disagree: the proposal; on an added camera: its add
    decided: bool = False  # the review account decided it
    direction_deg: int | None = None  # direction
    operator_name: str | None = None  # operator
    on_site: bool | None = None  # made on site, as the phone said (true / false / unknown)
    disabled: bool = False  # its author's account is disabled: its voice never counts
    dome_count: int | None = None  # shape multidome: its number of domes, if given


def answered(r: Row) -> bool:
    """A D2 contribution that says something: not "Je ne sais pas" nor "Je ne vois pas"."""
    return r.kind in D2_KINDS and r.answer not in NO_ANSWER


def angle_between(a: float, b: float) -> float:
    return abs((a - b + 180) % 360 - 180)


def same_answer(a: Row, b: Row, within_deg: float) -> bool:
    """Two answers to the same D2 question agree (both answered)."""
    if a.kind == "direction":
        return angle_between(a.direction_deg, b.direction_deg) <= within_deg
    if a.kind == "operator" and a.operator_name and b.operator_name:
        return a.answer == b.answer and a.operator_name == b.operator_name
    if a.kind == "shape" and a.dome_count and b.dome_count:
        return a.answer == b.answer and a.dome_count == b.dome_count
    return a.answer == b.answer


def d2_agreements(rows: list[Row], within_deg: float) -> dict[str, tuple[int, int]]:
    """(agree, disagree) for every answered D2 contribution of one camera: distinct other
    authors answering the same question the same way, or another way."""
    live = [r for r in rows if r.status not in CLOSED and answered(r)]
    out = {}
    for p in live:
        agree, disagree = set(), set()
        for o in live:
            if o.kind != p.kind or o.author == p.author or o.disabled:
                continue
            (agree if same_answer(p, o, within_deg) else disagree).add(o.author)
        out[p.uuid] = (len(agree), len(disagree))
    return out


OPINIONS = ("agree", "disagree")


def is_proposal(r: Row) -> bool:
    return r.kind in ("move", "add") or (r.kind == "verify" and r.answer in PROPOSAL_ANSWERS)


def agreements(rows: list[Row], move_within_m: float) -> dict[str, tuple[int, int]]:
    """(agree, disagree) for every proposal of one camera: distinct other authors."""
    live = [r for r in rows if r.status not in CLOSED]
    out = {}
    for p in live:
        if not is_proposal(p):
            continue
        agree, disagree = set(), set()
        for o in live:
            if o.author == p.author or o.uuid == p.uuid or o.disabled:
                continue
            if o.kind in OPINIONS and o.target == p.uuid:
                (agree if o.kind == "agree" else disagree).add(o.author)
            elif p.kind == "move" and o.kind == "move":
                if math.hypot(o.x - p.x, o.y - p.y) <= move_within_m:
                    agree.add(o.author)
            elif p.kind == "verify" and o.kind == "verify":
                if o.answer == p.answer:
                    agree.add(o.author)
                elif o.answer == "present":
                    disagree.add(o.author)
        out[p.uuid] = (len(agree), len(disagree))
    return out
