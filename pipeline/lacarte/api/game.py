"""The game's hooks in the lifecycle (Surveillance Go, spec section 4): what a change is
worth, what an account's tier allows, what a camera's sheet adds for the person reading it,
and a name's check. Stubs until the game's rules (the package `lacarte_jeu`, rules/game.yaml
and rules/names.yaml) are plugged in: every right allowed, no points, no rarity, a name
checked for its shape only. The lifecycle (lacarte.api.lifecycle, lacarte.api.state) calls
them where the spec says; nothing else does.

- `award(conn, row)`: called once, before a contribution is inserted in `live` mode,
  published or pending (a deletion signal); its result is written in `points`. None keeps
  the column NULL, which today means « a legacy row ».
- `allows(conn, account_id, right)`: the tier's rights, RIGHTS; False makes the route answer
  403 with the reason `tier_<right>`.
- `camera_extras(conn, camera_id, state, who)`: merged into GET /api/camera's answer.
- `checked_name(text)`: a name as stored, or None (422 name).
"""

from __future__ import annotations

import unicodedata

# The rights a tier unlocks (spec section 1): renaming a camera (100 points), moving another
# person's camera (300), asking for a deletion (1 000).
RIGHTS = ("rename", "move_other", "request_removal")
NAME_MAX = 40  # characters, until rules/names.yaml says otherwise


def allows(conn, account_id: str, right: str) -> bool:
    """Whether the account's tier allows `right` (one of RIGHTS). TODO(game): the tier from
    counted and legacy points (rules/game.yaml)."""
    if right not in RIGHTS:
        raise ValueError(right)
    return True


def award(conn, row: dict) -> int | None:
    """What the contribution about to be inserted is worth (`row`: its kind, camera, answer,
    status, author_id, on_site, prior). TODO(game): base × rarity (rules/game.yaml)."""
    return None


def camera_extras(conn, camera_id: str, state: dict, who) -> dict:
    """What GET /api/camera adds for its reader (`who`: the session's account or None): the
    camera's rarity, the points each line is worth to the reader, the author's pending
    points box. TODO(game)."""
    return {"rarity": None, "points": None, "pending_points": None}


def checked_name(text: str) -> str | None:
    """A camera's name as stored: one line, spaces folded, 1 to NAME_MAX characters, no
    control character; None otherwise. TODO(game): lacarte_jeu.names.validate (and its
    `maybe_person`, which holds a name for the team)."""
    if any(unicodedata.category(ch)[0] == "C" for ch in text):
        return None
    name = " ".join(text.split())
    return name if 1 <= len(name) <= NAME_MAX else None
