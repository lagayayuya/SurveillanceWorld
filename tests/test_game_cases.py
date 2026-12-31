"""Frozen game cases shared with the browser: Python (lacarte_jeu) is the reference,
tests/fixtures/game-cases.json holds its inputs and results, and web/tests/game.test.ts
checks that web/src/go/game/ gives the same, to the character.

    UPDATE_GAME_CASES=1 uv run pytest tests/test_game_cases.py   # regenerate the file
"""

import json
import os
import random
from dataclasses import asdict
from pathlib import Path

from lacarte_jeu import badges, names, points, rarity, rules, tiers

FILE = Path(__file__).parent / "fixtures" / "game-cases.json"
KINDS = rules.game()["rarity"]["kinds"]["values"]
CLASSES = rules.game()["rarity"]["owner_classes"]["values"]
STEPS = list(rules.STEPS)


def camera_ids() -> list[str]:
    rnd = random.Random(20261217)
    ids = ["n1", "n123", "w456", "r789", "c0123456789ab", "c000000000000", "cffffffffffff"]
    ids += ["n30317092", "n247046425", "w9999999999", "r1"]
    ids += [f"n{rnd.randrange(1, 13_000_000_000)}" for _ in range(120)]
    ids += [f"w{rnd.randrange(1, 1_400_000_000)}" for _ in range(30)]
    ids += [f"r{rnd.randrange(1, 19_000_000)}" for _ in range(10)]
    ids += [f"c{rnd.getrandbits(48):012x}" for _ in range(60)]
    return ids


def name_cases() -> list[dict]:
    cases = []
    for i, cid in enumerate(camera_ids()):
        kind = [*KINDS, "satellite"][i % (len(KINDS) + 1)]  # an unknown kind: the fantôme
        for n in (0, 1, 2) if i % 4 else (0, 1, 2, 5, 72, 73, 1000):
            cases.append(
                {"id": cid, "kind": kind, "n": n, "text": names.camera_name(cid, kind, n).text}
            )
    return cases


def many_names() -> list[dict]:
    """10,000 ids of every form, drawn with every kind in turn: the browser works out the same
    names, compared by a digest per thousand (web/tests/game.test.ts makes the same ids)."""
    out = []
    for block in range(10):
        texts = []
        for i in range(block * 1000, (block + 1) * 1000):
            h = names.mix(f"case:{i}")
            cid = f"c{h:08x}{i:04x}" if i % 4 == 3 else f"{'nwr'[i % 4]}{h}"
            texts.append(names.camera_name(cid, KINDS[i % len(KINDS)], i % 3).text)
        assert max(map(len, texts)) <= 24
        out.append({"block": block, "first": texts[0], "mix": names.mix("\n".join(texts))})
    return out


def draw_cases() -> list[dict]:
    """The hash and the index alone, also with adjective counts that are not prime (the
    step's gcd loop)."""
    out = []
    for cid in camera_ids()[:20]:
        for count in (2, 10, 12, 73):
            out.append(
                {
                    "id": cid,
                    "count": count,
                    "mix_adjective": names.mix("adjective:" + cid),
                    "mix_step": names.mix("step:" + cid),
                    "indexes": [names.adjective_index(cid, n, count) for n in range(count + 2)],
                }
            )
    for text in ("", "a", "é", "n123", "€ ü 😀", "c0123456789ab:7"):
        out.append({"text": text, "fnv": names.fnv1a32(text.encode()), "mix": names.mix(text)})
    return out


NAMES = [
    "Sainte Vigilance",
    "Madame Coupole",
    "Méduse Patiente",
    "  Périscope   Bavard  ",
    "Chouette\tGrand-Angle",
    "Hydre Curieuse",
    "Méduse",
    "L’Œil Fixe",
    "l'œil",
    "Jean Dupont",
    "jean-pierre hydre",
    "Hydre Marie",
    "M Dupont",
    "Mme Coupole",
    "Monsieur",
    "Docteur Zoom",
    "Maître Cyclope",
    "Nathalie",
    "Zoé Zoom",
    "",
    "   ",
    "ab",
    "a b",
    "abc",
    "Œil",
    "Sainte Vigilances",
    "Un nom bien trop long",
    "Abcdefghijklmnop",
    "Abcdefghijklmnopq",
    "Concierge Imperturbable",
    "Abcdefghijklmnopqrstuvwx",
    "Abcdefghijklmnopqrstuvwxy",
    "www exemple",
    "www.exemple",
    "http://cam",
    "exemple.fr",
    "EXEMPLE.FR",
    "a@b",
    "Cam.io",
    "x.y",
    "Rue 12",
    "Caméra 3",
    "R2D2",
    "dix-neuf",
    "Vingt Et Un",
    "---",
    "- '",
    "Ψ dome",
    "Hydre 😀",
    "Méduse!",
    "Méduse_Bleue",
    "Hydre ×2",
    "Ok​ok",
    "Ça Va",
    "Łódź Zoom",
    "Ştefan",
    "ÆØÅ",
    "﻿Hydre Calme　",
]


WORDS = ["Sale Con", "Gros-Connard", "l’enculé", "BÂTARD", "Conne-de-Labarde", "Pique-Nique",
         "Bitche", "Constance", "Quel con’"]  # fmt: skip
ALERTS = ["Jean-Michel Œil", "Hydre Rose", "Michel-Ange", "Jean Michel", "Marie", "Pierre Fixe",
          "Claire Méduse", "jean-pierre", "Sainte Vigilance", "Madame Coupole"]  # fmt: skip


def drawable() -> list[str]:
    """Every default name a camera can be drawn: each creature with each adjective."""
    n = rules.names()
    return [
        names.capitalised(f"{c['word']} {a[0 if c['gender'] == 'm' else 1]}")
        for three in n["creatures"]["by_kind"].values()
        for c in three
        for a in n["adjectives"]["values"]
    ]


def check_cases() -> list[dict]:
    texts = [*NAMES, *ALERTS, *WORDS, *drawable()]
    return [{"text": t, **asdict(names.check_name(t))} for t in texts]


def rarity_tables() -> dict:
    """A small made-up table: one pair per step, communes of every flag."""
    total = 10_000
    counts = {
        "dome": {"public": 5000, "private_outdoor": 500, "private_indoor": 499, "unknown": 100},
        "fixed": {"public": 99, "private_outdoor": 10, "private_indoor": 9, "unknown": 0},
    }
    pairs = {
        k: {c: rarity.frequency_step(counts.get(k, {}).get(c, 0), total) for c in CLASSES}
        for k in KINDS
    }
    return {
        "kinds": KINDS,
        "pairs": pairs,
        "communes": {
            "69382": [120, 240, 0, [20, 0, 15, 2, 1, 1, 0, 1]],
            "01001": [5, 18, 1, [1, 0, 2, 0, 0, 0, 0, 0]],
            "75101": [12, 36, 0, [0, 0, 1, 0, 0, 0, 0, 5]],
        },
        "parents": {"69382": "69123", "75101": "75056"},
    }


def rarity_cases() -> dict:
    tables = rarity_tables()
    freq = [
        {"count": c, "total": t, "step": rarity.frequency_step(c, t)}
        for c, t in [
            (500, 10_000),
            (499, 10_000),
            (100, 10_000),
            (99, 10_000),
            (10, 10_000),
            (9, 10_000),
            (0, 10_000),
            (0, 0),
            (5, 0),
            (1, 1),
            (3851, 76_987),
            (3849, 76_987),
            (770, 76_987),
            (769, 76_987),
            (77, 76_987),
            (76, 76_987),
        ]
    ]
    little = [
        {"surveyed": s, "lines": n, "little": rarity.is_little_surveyed(s, n)}
        for s, n in [(0, 0), (1, 6), (2, 6), (3, 6), (13, 42), (14, 42), (15, 42), (4312, 25872)]
    ]
    direct = []
    for kind in KINDS:
        for cls in CLASSES:
            for shape_count in (0, 1, 2, 7):
                for little_surveyed in (False, True):
                    direct.append(
                        {
                            "kind": kind,
                            "owner": cls,
                            "shape_count": shape_count,
                            "little_surveyed": little_surveyed,
                            "step": rarity.rarity(
                                kind,
                                cls,
                                shape_count=shape_count,
                                little_surveyed=little_surveyed,
                                pairs=tables["pairs"],
                            ),
                        }
                    )
    direct.append(
        {
            "kind": "satellite",
            "owner": "public",
            "shape_count": 3,
            "little_surveyed": False,
            "step": rarity.rarity(
                "satellite", "public", shape_count=3, little_surveyed=False, pairs=tables["pairs"]
            ),
        }
    )
    commune = []
    for kind in KINDS:
        for cls in ("public", "private_indoor"):
            for code in ("69382", "01001", "75101", "99999", None):
                for counted in (True, False):
                    commune.append(
                        {
                            "kind": kind,
                            "owner": cls,
                            "commune": code,
                            "counted": counted,
                            "step": rarity.commune_rarity(kind, cls, code, tables, counted=counted),
                        }
                    )
    multipliers = {s: rarity.multiplier_pct(s) for s in STEPS}
    tile = {code: rarity.owner_class_of_tile(code) for code in ("pub", "pro", "pri", "unk", "x")}
    return {
        "tables": tables,
        "frequency": freq,
        "little": little,
        "direct": direct,
        "commune": commune,
        "multiplier_pct": multipliers,
        "owner_of_tile": tile,
    }


TILES = [
    {},
    {"k": "dome", "kc": 1, "o": "pub", "hc": 0, "dc": 0},
    {"k": "dome", "kc": 1, "o": "pub", "hc": 1, "dc": 1, "t": "slight"},
    {"k": "fixed", "kc": 2, "o": "unk", "hc": 0, "dc": 1, "t": ""},
    {"k": "multidome", "kc": 1, "o": "pro", "hc": 0, "dc": 0},
    {"k": "multidome", "kc": 1, "o": "pri", "hc": 1, "dc": 1, "t": "steep"},
    {"k": "alpr", "kc": 1, "o": "pub", "dc": 1},
    {"k": "unknown", "kc": 0, "o": "unk", "hc": 0, "dc": 0},
    {"k": "ptz", "kc": 1, "o": "pro", "hc": 2, "dc": 0, "t": "horizon"},
]


def points_cases() -> dict:
    lines = [
        {"state": s, "step": st, "points": points.line_points(s, st)}
        for s in points.STATES
        for st in STEPS
    ]
    still = {st: points.still_there_points(st) for st in STEPS}
    sheets = []
    for p, new in [(p, False) for p in TILES] + [(p, True) for p in TILES[1:6]]:
        known = points.known_from_tile(p)
        states = points.line_states(p.get("k", "unknown"), known, new)
        sheets.append(
            {
                "tile": p,
                "new": new,
                "known": known,
                "states": states,
                "surveyed": points.surveyed_count(states),
                "sheets": {st: points.sheet_points(states, st) for st in STEPS},
            }
        )
    multiply = [
        {"base": b, "step": st, "points": points.multiply(b, st)}
        for b in (0, 1, 2, 3, 5, 7, 20, 45)
        for st in STEPS
    ]
    return {
        "lines": lines,
        "still_there": still,
        "sheets": sheets,
        "multiply": multiply,
        "contributions": contribution_cases(),
        "sends": send_cases(),
    }


def contribution_cases() -> list[dict]:
    """Every shape change (old kind to new kind) on a few known lines, a few answers, two
    rarities, mapped or being added; the first is board 2.9's « 1 modification +45 »."""
    knowns = [
        {"shape": True, "owner": True},
        {"shape": True, "owner": True, "direction": True, "height": True},
        {},
        {"shape": True, "owner": True, "height": True, "direction": True, "tilt": True},
    ]
    answers = [["shape"], ["shape", "height", "owner"], ["shape", "tilt", "direction"]]
    out = [{"old": "dome", "new_kind": "multidome", "known": knowns[0], "answered": ["shape"],
            "step": "common", "new": False}]  # fmt: skip
    for i, old in enumerate(KINDS):
        for j, new_kind in enumerate(KINDS):
            for k, known in enumerate(knowns):
                answered = answers[(i + j + k) % len(answers)]
                step = STEPS[(i + 2 * j + k) % len(STEPS)]
                out.append({"old": old, "new_kind": new_kind, "known": known,
                            "answered": answered, "step": step, "new": False})  # fmt: skip
        out.append({"old": "unknown", "new_kind": old, "known": {},
                    "answered": ["position", "shape", "owner"], "step": "common",
                    "new": True})  # fmt: skip
    for c in out:
        c["points"] = points.contribution_points(
            c["old"], c["new_kind"], c["known"], c["answered"], c["step"], new=c["new"]
        )
    assert sum(out[0]["points"].values()) == 45
    return out


def send_cases() -> list[dict]:
    """Whole sends, piece by piece, on the made-up tables of `rarity_cases`: a new camera and a
    mapped one of every kind, in a commune of each flag and in none, a few lines known or
    already paid, a few answers in the order the browser sends them."""
    tables = rarity_tables()
    kinds = [None, *KINDS]
    owners = [None, "public", "private_outdoor"]
    rest = [[], ["direction"], ["height", "tilt"], ["direction", "height", "tilt"]]
    known = [{}, {"shape": True, "owner": True}, {"shape": True, "direction": True, "height": True}]
    paid = [[], ["position"], ["shape", "direction"]]
    codes = ["69382", "01001", "75101", None]
    out = []

    def add(camera: dict, kind: str | None, owner: str | None, others: list[str], tabs) -> None:
        pieces = [
            *([{"line": "position"}] if camera["new"] else []),
            *([{"line": "shape", "kind": kind}] if kind else []),
            *([{"line": "owner", "owner": owner}] if owner else []),
            *({"line": i} for i in others),
        ]
        worth = points.send_points(camera, pieces, tables if tabs else None)
        out.append({"camera": camera, "pieces": pieces, "tables": tabs, **worth})

    for i, kind in enumerate(kinds):
        for j, code in enumerate(codes):
            for k, owner in enumerate(owners):
                new = {"kind": "unknown", "owner": "unknown", "known": {}, "commune": code,
                       "counted": False, "paid": [], "new": True}  # fmt: skip
                add(new, kind, owner, rest[(i + j + k) % len(rest)], (i + j + k) % 9 != 0)
                was = KINDS[(i + 3 * j + k) % len(KINDS)]
                mapped = {"kind": was, "owner": CLASSES[(i + k) % len(CLASSES)],
                          "known": known[(i + j) % len(known)], "commune": code,
                          "counted": (i + k) % 4 != 0, "paid": paid[(j + k) % len(paid)],
                          "new": False}  # fmt: skip
                add(mapped, kind, owner, rest[(i + j + k + 1) % len(rest)], True)
    return out


def tier_cases() -> list[dict]:
    return [
        {"at": p, "tier": tiers.tier_of(p)}
        for p in (-5, 0, 1, 99, 100, 101, 140, 200, 299, 300, 301, 999, 1000, 1001, 5000)
    ]


def badge_cases() -> list[dict]:
    out = []
    for b in rules.game()["badges"]:
        for n in sorted({0, 1, *(t + d for t in b["thresholds"] for d in (-1, 0, 1)), 10_000}):
            counts = {b["counter"]: n}
            out.append(
                {"counts": counts, "badges": badges.badges(counts), "earned": badges.earned(counts)}
            )
    board = {
        "cameras_added": 41,
        "cameras_updated": 137,
        "public_cameras_added": 12,
        "towns_discovered": 7,
        "cameras_confirmed": 264,
        "communes_pioneered": 2,
        "shapes_met": 6,
    }
    out.append({"counts": board, "badges": badges.badges(board), "earned": badges.earned(board)})
    return out


def compute() -> dict:
    return {
        "adjective_count": len(rules.names()["adjectives"]["values"]),
        "names": name_cases(),
        "many": many_names(),
        "draws": draw_cases(),
        "checks": check_cases(),
        "rarity": rarity_cases(),
        "points": points_cases(),
        "tiers": tier_cases(),
        "badges": badge_cases(),
    }


def dump(value, depth: int = 0) -> str:
    """One case per line: readable diffs, a small file."""
    compact = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if depth >= 2 or len(compact) < 100:
        return compact
    if isinstance(value, list):
        return "[\n" + ",\n".join(dump(v, depth + 1) for v in value) + "\n]"
    if isinstance(value, dict):
        members = (
            f"{json.dumps(k, ensure_ascii=False)}:{dump(v, depth + 1)}" for k, v in value.items()
        )
        return "{\n" + ",\n".join(members) + "\n}"
    return compact


def test_the_shared_cases_are_python_s_results():
    expected = json.loads(json.dumps(compute(), ensure_ascii=False))
    if os.environ.get("UPDATE_GAME_CASES") == "1":
        FILE.write_text(dump(expected) + "\n")
    stored = json.loads(FILE.read_text())
    for key in expected:
        assert stored[key] == expected[key], f"{key}: run UPDATE_GAME_CASES=1"


def test_the_cases_cover_every_branch():
    c = compute()
    assert len({n["id"] for n in c["names"]}) >= 200
    assert {n["kind"] for n in c["names"]} >= set(KINDS)
    assert {x["reason"] for x in c["checks"]} == {None, *rules.REASONS}
    assert any(x["maybe_person"] and x["ok"] for x in c["checks"])
    alert = {x["text"]: x["maybe_person"] for x in c["checks"]}
    assert alert["Jean-Michel Œil"] and alert["jean-pierre"]
    assert not any(alert[t] for t in ("Hydre Rose", "Madame Coupole", "Sainte Vigilance"))
    assert not any(alert[t] for t in drawable()), [t for t in drawable() if alert[t]]
    assert len(drawable()) == 24 * c["adjective_count"]
    r = c["rarity"]
    assert {x["step"] for x in r["direct"]} == set(STEPS)
    assert {x["step"] for x in r["commune"]} == set(STEPS)
    assert {x["step"] for x in r["frequency"]} == set(STEPS[:-1])
    assert {x["little"] for x in r["little"]} == {True, False}
    bumped = [x for x in r["direct"] if x["little_surveyed"] and x["shape_count"] > 1]
    assert any(x["step"] != r["tables"]["pairs"][x["kind"]][x["owner"]] for x in bumped)
    assert {t["tier"]["tier"] for t in c["tiers"]} == {t["tier"] for t in rules.game()["tiers"]}
    assert {b["badges"][f]["level"] for b in c["badges"] for f in b["badges"]} == {0, 1, 2, 3}
