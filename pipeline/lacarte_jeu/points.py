"""A camera's six lines and what each is worth (rules/game.yaml `infos`, `offered`,
`points`): a line is empty, surveyed or offered; its points are its base times the camera's
rarity multiplier, rounded half up. web/src/go/game/points.ts is the same."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any

from lacarte_jeu import rarity, rules

STATES = ("empty", "surveyed", "offered")


def known_from_tile(props: Mapping[str, Any]) -> dict[str, bool]:
    """Which informations a camera feature's properties hold as surveyed (rules/game.yaml
    `infos`): kind certainty `kc` > 0, owner `o` not unk, height certainty `hc` > 0,
    direction certainty `dc` > 0, a tilt class `t`. The position always."""
    return {
        "position": True,
        "shape": int(props.get("kc") or 0) > 0,
        "owner": (props.get("o") or "unk") != "unk",
        "height": int(props.get("hc") or 0) > 0,
        "direction": int(props.get("dc") or 0) > 0,
        "tilt": props.get("t") not in (None, ""),
    }


def line_states(kind: str, known: Mapping[str, bool], new: bool = False) -> dict[str, str]:
    """Each information's line, in the rules' order: offered for the lines the kind never
    asks (rules.offered: a multi-dome's direction and tilt…), surveyed when `known` says
    so, else empty (an assumed value is not known). The position is surveyed on a mapped
    camera; on a camera being added (`new`) every line but the offered ones is empty. A
    kind outside the rules offers nothing."""
    offered = set(rules.offered().get(kind, []))
    out = {}
    for info in rules.game()["infos"]["order"]:
        if info in offered:
            out[info] = "offered"
        elif not new and (info == "position" or known.get(info, False)):
            out[info] = "surveyed"
        else:
            out[info] = "empty"
    return out


def surveyed_count(states: Mapping[str, str]) -> int:
    """The « n » of « n / 6 relevés »: surveyed and offered lines."""
    return sum(1 for s in states.values() if s != "empty")


def multiply(base: int, step: str) -> int:
    """`base` times the step's multiplier, rounded half up, on whole numbers."""
    return (base * rarity.multiplier_pct(step) + 50) // 100


def line_points(state: str, step: str) -> int:
    """What surveying a line is worth: 20 on an empty line, 5 on a surveyed one (a
    correction, a move), 0 on an offered one, times the rarity."""
    if state not in STATES:
        raise ValueError(f"unknown line state {state!r}")
    return multiply(rules.game()["points"][state]["value"], step)


def still_there_points(step: str) -> int:
    """What « toujours là ? » answered is worth on a camera of this rarity."""
    return multiply(rules.game()["points"]["still_there"]["value"], step)


def contribution_points(
    old_kind: str,
    new_kind: str,
    known: Mapping[str, bool],
    answered: Iterable[str],
    step: str,
    *,
    new: bool = False,
) -> dict[str, int]:
    """What one contribution earns, line by line (every line, 0 included), on a camera of
    kind `old_kind` whose surveyed lines are `known` (`new`: a camera being added), when its
    sender answers the lines `answered` and the shape ends `new_kind` (`old_kind` when the
    shape is not answered or unchanged). A line the new shape offers that the old one did
    not: the empty points if it was empty, else 0 (rules/game.yaml `offered`). An answered
    line: its points as the new shape asks it (empty 20, surveyed 5, offered 0: an offered
    line cannot be corrected). Any other line: 0. Times the rarity `step` (the camera's as
    shown when the contribution is sent)."""
    before = line_states(old_kind, known, new)
    after = line_states(new_kind, known, new)
    answered = set(answered)
    out = {}
    for info, state in after.items():
        if state == "offered" and before[info] != "offered":
            out[info] = line_points("empty", step) if before[info] == "empty" else 0
        elif info in answered:
            out[info] = line_points(state, step)
        else:
            out[info] = 0
    return out


def send_points(
    camera: Mapping[str, Any],
    pieces: Iterable[Mapping[str, Any]],
    tables: Mapping[str, Any] | None,
) -> dict[str, Any]:
    """What a send of several contributions earns, one after the other as the API takes them
    (lacarte.api.game.award): each is paid at the rarity the camera has just before it, by the
    kind, the owner and the lines the ones before have given it. `camera`: its `kind`, `owner`,
    `known` lines (surveyed, those its kind offers now but a new one would ask included),
    `commune`, `counted` (the build holds it), the lines already `paid` to the sender, `new` (a
    camera the send creates: its first piece is its position). `pieces`: the `line` each one
    answers, with the `kind` or the `owner` it gives; « je ne sais pas » is none. `tables`:
    jeu/tables.json; None: no rarity, every line at ×1. Returns the points by `lines`, their
    `total` and the `step` the camera ends with (None without tables)."""
    kind, owner = camera["kind"], camera["owner"]
    known = dict(camera.get("known") or {})
    paid = set(camera.get("paid") or ())
    new = bool(camera.get("new"))
    lines = dict.fromkeys(rules.game()["infos"]["order"], 0)

    def step() -> str | None:
        if tables is None:
            return None
        return rarity.commune_rarity(
            kind, owner, camera["commune"], tables, counted=bool(camera.get("counted", True))
        )

    for piece in pieces:
        line = piece["line"]
        after = piece.get("kind", kind)
        split = contribution_points(kind, after, known, [line], step() or "common", new=new)
        for info, value in split.items():
            if value and info not in paid:
                lines[info] += value
                paid.add(info)
        known[line] = True
        kind, owner, new = after, piece.get("owner", owner), False
    return {"lines": lines, "total": sum(lines.values()), "step": step()}


def sheet_points(states: Mapping[str, str], step: str) -> dict[str, int]:
    """Every line's points as the sheet prints them, and `still_there`."""
    out = {info: line_points(state, step) for info, state in states.items()}
    out["still_there"] = still_there_points(step)
    return out
