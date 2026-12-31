"""A camera's drawn name and the check of a hand-written one (rules/names.yaml; board
« Noms »). The draw is defined in names.yaml `draw`; web/src/go/game/names.ts is the same."""

from __future__ import annotations

import math
import re
import unicodedata
from dataclasses import dataclass
from functools import cache

from lacarte_jeu import rules

MASK = 0xFFFFFFFF
# Once lower-cased: a scheme, « www. », an address, or « exemple.fr » (rules/names.yaml).
LINK = re.compile(r"://|www\.|@|[a-z0-9]\.[a-z]{2}")
DIGIT = re.compile(r"[0-9]")


def fnv1a32(data: bytes) -> int:
    h = 0x811C9DC5
    for b in data:
        h = ((h ^ b) * 0x01000193) & MASK
    return h


def fmix32(h: int) -> int:
    """MurmurHash3's finaliser: spreads FNV's weak low bits before a modulo."""
    h ^= h >> 16
    h = (h * 0x85EBCA6B) & MASK
    h ^= h >> 13
    h = (h * 0xC2B2AE35) & MASK
    h ^= h >> 16
    return h


def mix(text: str) -> int:
    return fmix32(fnv1a32(text.encode("utf-8")))


def adjective_index(camera_id: str, n: int = 0, count: int | None = None) -> int:
    """The adjective of draw `n` (0: the default name) among
    `count` (the rules' adjectives): `count` consecutive draws never repeat one."""
    if n < 0:
        raise ValueError("n >= 0")
    count = count if count is not None else len(rules.names()["adjectives"]["values"])
    start = mix("adjective:" + camera_id) % count
    if count == 1:
        return 0
    step = 1 + mix("step:" + camera_id) % (count - 1)
    while math.gcd(step, count) != 1:
        step = step % (count - 1) + 1
    return (start + (n % count) * step) % count


def capitalised(text: str) -> str:
    """Each part of each word, after a space or a hyphen, with a capital first letter."""
    return "".join(ch.upper() if i == 0 or text[i - 1] in " -" else ch for i, ch in enumerate(text))


@dataclass(frozen=True)
class CameraName:
    creature: str  # lower case, as in the rules
    adjective: str  # agreed with the creature's gender, lower case
    text: str  # the display form: « Héron Patient »


def camera_name(camera_id: str, kind: str, n: int = 0) -> CameraName:
    """The name drawn for a camera (`n` > 0: another adjective, the same creature). An unknown
    kind takes the unknown shape's creatures."""
    r = rules.names()
    by_kind = r["creatures"]["by_kind"]
    three = by_kind.get(kind, by_kind["unknown"])
    creature = three[mix("creature:" + camera_id) % len(three)]
    forms = r["adjectives"]["values"][adjective_index(camera_id, n)]
    adjective = forms[0 if creature["gender"] == "m" else 1]
    return CameraName(creature["word"], adjective, capitalised(f"{creature['word']} {adjective}"))


def _in_ranges(cp: int, ranges: list) -> bool:
    return any(lo <= cp <= hi for lo, hi in ranges)


def normalised(text: str) -> str:
    """NFC, every run of white space (rules/names.yaml `whitespace`) one space, trimmed."""
    ws = rules.names()["validation"]["whitespace"]
    out: list[str] = []
    for ch in unicodedata.normalize("NFC", text):
        if _in_ranges(ord(ch), ws):
            if out and out[-1] != " ":
                out.append(" ")
        else:
            out.append(ch)
    return "".join(out).strip(" ")


def fold(text: str) -> str:
    """Lower case without accents (NFD, combining marks U+0300–U+036F removed), ’ as ', œ and æ
    as the two letters most keyboards write."""
    decomposed = unicodedata.normalize("NFD", text)
    bare = "".join(ch for ch in decomposed if not 0x300 <= ord(ch) <= 0x36F)
    return bare.lower().replace("’", "'").replace("œ", "oe").replace("æ", "ae")


@dataclass(frozen=True)
class NameCheck:
    ok: bool
    reason: str | None  # one of rules.REASONS when not ok
    name: str  # the normalised text, what is stored when ok
    maybe_person: bool  # an alert for the team page, never a refusal


@cache
def first_names() -> frozenset[str]:
    """The first names, folded, once: a large city asks for every operator it has."""
    return frozenset(fold(f) for f in rules.names()["first_names"]["values"])


def maybe_person(text: str) -> bool:
    """A word of the name, whole and folded (« Jean-Michel » is one word), among the first
    names (rules/names.yaml): perhaps a person's."""
    first = first_names()
    return any(w in first for w in fold(normalised(text)).split(" ") if w)


@cache
def refused_words() -> tuple[frozenset[str], frozenset[str]]:
    r = rules.names()["refused_words"]
    return frozenset(map(fold, r["values"])), frozenset(map(fold, r["alone"]))


def says_a_refused_word(text: str) -> bool:
    """A whole word of the name, folded, among rules/names.yaml `refused_words`: between spaces,
    hyphens and apostrophes; one of `alone` only when no hyphen ties it to another."""
    anywhere, alone = refused_words()
    words = [w for w in re.split("[ ']", fold(normalised(text))) if w]
    return any(w in alone or any(part in anywhere for part in w.split("-")) for w in words)


def person_operator(name: str) -> bool:
    """An operator that reads as a private person (rules/names.yaml operator_persons): a
    civility first, two words or more, all first names, a first name then a particle (« X de
    Family »), or two people of one family (« X et first name Family »). The site never shows
    it."""
    rule = rules.names()["operator_persons"]
    words = [w for w in fold(normalised(name)).split(" ") if w]
    first = first_names()
    return len(words) > 1 and (
        words[0] in rule["civilities"]
        or all(w in first for w in words)
        or (
            len(words) > 2
            and words[0] in first
            and words[0] not in rule["particles_not_after"]
            and words[1] in rule["particles"]
        )
        or (len(words) > 3 and words[1] == "et" and words[2] in first)
    )


def check_name(text: str) -> NameCheck:
    """A hand-written name (« 3 à 24 signes : ni lien, ni numéro, ni nom de personne »):
    the first failing check of link, number, characters (a sign outside the letters and
    the others), too_short, too_long, characters (no letter at all), word (an insult)."""
    v = rules.names()["validation"]
    name = normalised(text)
    letters = [_in_ranges(ord(ch), v["letters"]) for ch in name]
    reason = None
    if LINK.search(name.lower()):
        reason = "link"
    elif DIGIT.search(name):
        reason = "number"
    elif any(
        not is_letter and ch not in v["others"] for ch, is_letter in zip(name, letters, strict=True)
    ):
        reason = "characters"
    elif len(name) < v["min_signs"]:
        reason = "too_short"
    elif len(name) > v["max_signs"]:
        reason = "too_long"
    elif not any(letters):
        reason = "characters"
    elif says_a_refused_word(name):
        reason = "word"
    return NameCheck(reason is None, reason, name, maybe_person(name))


def _titled(pseudonym: str, titles: list[str]) -> bool:
    """Whether its first or last word is one of `titles`, perhaps in the plural or in
    pieces (« moderateur.rice »): words end at a sign, a digit or a capital after a small
    letter."""
    text = re.sub(r"(?<=[a-zà-ÿ])(?=[A-ZÀ-Þ])", " ", unicodedata.normalize("NFC", pseudonym))
    words = re.findall(r"[a-z]+", fold(text))
    ours = {form for w in titles for form in (w, w + "s")}
    ends = [cut for n in range(1, len(words) + 1) for cut in (words[:n], words[-n:])]
    return any("".join(cut) in ours for cut in ends)


def reserved(pseudonym: str) -> bool:
    """Whether an account's name is the team's, the site's or OpenStreetMap's
    (rules/names.yaml `reserved_pseudonyms`), whatever its case, accents, signs and digits:
    its letters are these words and the `attached` ones, one of these at least; or its first
    or last word is a title (« Admin_ivo »)."""
    r = rules.names()["reserved_pseudonyms"]
    own = [*r["values"], *r["prefixes"]]
    plain = re.sub(r"[^a-z]", "", fold(pseudonym))
    if plain.startswith(tuple(r["prefixes"])) or _titled(pseudonym, r["titles"]):
        return True
    # Where a run of words may end, and whether one of them is reserved.
    ends = {0: False}
    for i in range(len(plain)):
        if i not in ends:
            continue
        for words, ours in ((own, True), (r["attached"], False)):
            for w in words:
                for form in (w, w + "s"):
                    if plain.startswith(form, i):
                        end = i + len(form)
                        ends[end] = ends.get(end, False) or ends[i] or ours
    return ends.get(len(plain), False)
