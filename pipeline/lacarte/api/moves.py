"""What a gesture of the team page touches, worked out once: moves() says which rows change and
how, from things as they are; the page's question counts them (effect()) and the gesture makes
exactly those (do()), so that what is announced is what is done.

A gesture is a list of steps (plan() gives those that reverse a journal line):
- `undo`: a published row undone;
- `take_back`: the same, and waiting to be decided on again (a request granted, a name kept);
  nothing else (Row.decided_on): it would wait where no one sees it;
- `restore`: an undone row published again. Not one that waits: it is the team's to decide.
  A written name goes to « à trancher » instead (« laisser » alone publishes it), unless its
  text is in force already through another line; so does the name an add comes back with.
  Not what its author undid herself, the last word on it: hers to publish again;
- `put_back`: `restore`, for what a merge undone gives back, unless someone took it back since.
  A written name comes back as it was, in force, replaced or refused: the merge said nothing
  of it. To « à trancher » only when the team refused its text since;
- `wait`: a refused or undone request or name to decide on again, and nothing else. Not a name
  whose text is in force since:
  there is nothing left to put back, and waiting would take it off the map;
- `unwait`: a row put back to decide, left undone as it was;
- `bring_back`: a change a merge took to another camera (lacarte.api.merging), published
  again unless someone took it back there since.

A change published again goes where it belongs (merging.place): of a change and its copies one
is published — the last place asked for, of several —, the other that was is undone with it
(`moved`)."""

import copy
from collections import Counter, defaultdict
from dataclasses import dataclass, field

from lacarte.api import lifecycle, merging, written

REMOVAL = "c.kind = 'verify' AND c.answer = 'not_found'"
WHAT = (
    "CASE WHEN c.kind = 'add' THEN 'add'"
    " WHEN c.kind = 'verify' AND c.answer = 'not_found' THEN 'removal'"
    " WHEN c.kind = 'verify' THEN 'seen' ELSE 'change' END"
)
ROWS_SQL = f"""
SELECT c.uuid::text, c.camera_id, {WHAT}, c.status, {lifecycle.WAITS}, {lifecycle.WRITTEN},
       CASE WHEN c.kind = 'add' THEN c.payload->>'name' WHEN {lifecycle.WRITTEN} THEN c.answer END,
       {written.ADD_NAME} IS NOT NULL, c.author_id IS NULL
FROM contributions c WHERE c.uuid = ANY(%s::uuid[])
"""
# What puts a camera on the map or takes it off: its published add, its published removals.
STANDS_SQL = f"""
SELECT c.camera_id, c.uuid::text, {WHAT} FROM contributions c
WHERE c.camera_id = ANY(%s) AND c.status = 'published' AND (c.kind = 'add' OR ({REMOVAL}))
"""


@dataclass(frozen=True)
class Row:
    uuid: str
    camera: str
    what: str  # add, change, seen, removal
    status: str
    waits: bool
    written: bool  # a name someone wrote
    text: str | None  # that name, or the one an add was sent with
    bears: bool  # an add that says its name itself
    orphan: bool  # its author's account is gone

    @property
    def decided_on(self) -> bool:
        """« À trancher » holds it (game.DECIDED_ON)."""
        return self.what == "removal" or self.written

    @property
    def name(self) -> tuple[str, str]:
        return self.camera, written.key(self.text)


class Facts:
    """Things as they are: the rows asked about, the names written on their cameras, what
    keeps those cameras on the map."""

    def __init__(self, conn, uuids) -> None:
        self.families = merging.families(conn, uuids)
        uuids = {*uuids, *self.families}
        self.rows = {r[0]: Row(*r) for r in conn.execute(ROWS_SQL, (sorted(set(uuids)),))}
        cams = sorted({r.camera for r in self.rows.values()})
        self.own = lifecycle.taken_back(conn, uuids)
        # Undone by a merge, nothing said since: the number of that event.
        self.merged = dict(conn.execute(
            "SELECT c.uuid::text, (SELECT max(seq) FROM contribution_events WHERE uuid = c.uuid)"
            f" FROM contributions c WHERE c.uuid = ANY(%s::uuid[]) AND {lifecycle.MERGED}",
            (sorted(uuids),)).fetchall())  # fmt: skip
        self.texts = written.of_many(conn, [r.camera for r in self.rows.values() if r.text])
        self.waited = {(cam, written.key(ln.text)) for cam, texts in self.texts.items()
                       for ln in texts.lines if ln.waits}  # fmt: skip
        self.stands: dict[str, dict[str, str]] = defaultdict(dict)
        for cam, uid, what in conn.execute(STANDS_SQL, (cams,)):
            self.stands[cam][uid] = what
        self.built = {c for (c,) in conn.execute(
            "SELECT camera_id FROM cameras WHERE camera_id = ANY(%s)", (cams,))}  # fmt: skip
        self.hidden = {c for (c,) in conn.execute(
            "SELECT camera_id FROM hidden_cameras WHERE camera_id = ANY(%s)", (cams,))}  # fmt: skip

    def without(self, cameras) -> "Facts":
        """The same, these cameras off the hidden list (« remettre la caméra »)."""
        there = copy.copy(self)
        there.hidden = self.hidden - set(cameras)
        return there

    def asked(self, steps, *names: str) -> list[Row]:
        uuids = dict.fromkeys(u for step, us in steps if step in names for u in us)
        return [self.rows[u] for u in uuids if u in self.rows]

    def on_map(self, cam: str, stands: dict[str, str]) -> bool:
        whats = stands.values()
        return (cam not in self.hidden and (cam in self.built or "add" in whats)
                and "removal" not in whats)  # fmt: skip

    def after(self, undone: list[Row], adds: list[Row]):
        """on_map(camera), whether a camera is there (in the build, or its add published)
        once these rows are undone and these adds published again."""
        gone, back = {r.uuid for r in undone}, {r.camera for r in adds}

        def there(cam: str) -> bool:
            stands = (w for u, w in self.stands[cam].items() if u not in gone)
            return cam in self.built or cam in back or "add" in stands

        return there


@dataclass
class Moves:
    """The rows a gesture changes, by what becomes of them."""

    undo: list[Row] = field(default_factory=list)
    publish: list[Row] = field(default_factory=list)  # names in force already among them
    unwait: list[Row] = field(default_factory=list)
    wait: dict[str, Row | None] = field(default_factory=dict)  # None: a line not asked about
    names: set[tuple[str, str]] = field(default_factory=set)  # those that wait after it
    lost: set[tuple[str, str]] = field(default_factory=set)  # gone for good with an account
    moved: list[Row] = field(default_factory=list)  # undone here, published where they belong
    as_was: set[str] = field(default_factory=set)  # of `publish`, with its name as it was

    @property
    def touched(self) -> set[str]:
        rows = (*self.undo, *self.publish, *self.unwait, *self.moved)
        return {r.uuid for r in rows} | set(self.wait)


def moves(steps: list[tuple[str, list[str]]], facts: Facts) -> Moves:
    m = Moves()
    taken = [r for r in facts.asked(steps, "take_back") if r.decided_on]
    m.undo = [r for r in dict.fromkeys([*facts.asked(steps, "undo"), *taken])
              if r.status == "published"]  # fmt: skip
    withdrawn = {r.name for r in m.undo if r.text}

    def in_force(r: Row) -> bool:
        return r.name not in withdrawn and facts.texts[r.camera].public(r.text, but=r.uuid)

    def wait(r: Row) -> None:
        m.wait[r.uuid] = r
        if r.written:
            m.names.add(r.name)

    for r in taken:
        if r.status == "published":
            wait(r)
    m.unwait = [r for r in facts.asked(steps, "unwait") if r.waits]
    for r in facts.asked(steps, "wait"):
        if (
            r.decided_on
            and (r.status == "rejected" or (r.status == "undone" and not r.waits))
            and not (r.written and in_force(r))
        ):
            wait(r)
    back = {r.uuid for r in facts.asked(steps, "restore")}
    put_back = {r.uuid for r in facts.asked(steps, "put_back")}
    asked = [r for r in facts.asked(steps, "restore", "put_back", "bring_back")
             if r.uuid not in facts.own]  # fmt: skip
    adds = [r for r in asked if r.what == "add" and r.status == "undone" and not r.waits]
    there = facts.after(m.undo, adds)
    uuids, placed = {r.uuid for r in asked}, set()
    for r in asked:
        if family := facts.families.get(r.uuid):
            if family[0].uuid in placed:
                continue
            placed.add(family[0].uuid)
            here = merging.living(family)
            last = max((x for x in family if x.uuid in uuids), key=lambda x: x.seq)
            to = merging.place(last.uuid, family, there)
            left = not any(x.uuid in back for x in family) and merging.taken_back(family)
            if left or to is here:
                continue
            m.publish.append(facts.rows[to.uuid])
            if here is not None and facts.rows[here.uuid] not in m.undo:
                m.moved.append(facts.rows[here.uuid])
            continue
        texts = facts.texts[r.camera]
        if (r.uuid in put_back and r.text and r.uuid in facts.merged
                and not texts.refused(r.text, since=facts.merged[r.uuid])):  # fmt: skip
            m.publish.append(r)
            m.as_was.add(r.uuid)
        elif r.status == "undone" and not r.waits:
            if r.written and not in_force(r):
                wait(r)
            else:
                m.publish.append(r)
        elif (r.written and r.status == "published" and texts.refused(r.text)
                and not texts.waiting(r.text)):  # fmt: skip
            wait(r)  # in force through nothing: to decide on
    for r in m.publish:
        if r.what != "add" or r.text is None or r.uuid in m.as_was:
            continue
        texts = facts.texts[r.camera]
        if r.bears and not r.orphan and not in_force(r):
            m.names.add(r.name)  # held beside it (lifecycle.hold_names)
        elif r.bears and not in_force(r):
            m.lost.add(r.name)
        # A line of the same text still in force once the team withdrew it with the add: one
        # of them waits, or nothing in « à trancher » would say why the camera lost its name.
        same = [ln for ln in texts.of(r.text) if ln.stands and ln.kind == "name"]
        if (same and texts.refused(r.text) and r.name not in m.names
                and not texts.waiting(r.text)):  # fmt: skip
            m.wait[same[-1].uuid] = None
            m.names.add(r.name)
            m.lost.discard(r.name)
    return m


def effect(steps: list[tuple[str, list[str]]], facts: Facts) -> dict:
    """What a gesture would do as things are now, counted for the question the page asks:
    `off` (undone) and `on` (published again), `wait` (goes to « à trancher ») — each by what
    it is: cameras of an `add` or a `removal` that really leave the map or come back, a
    `name` (a text on a camera, however many lines say it: `times`), a `change`, a `seen` —,
    `drop` (leaves « à trancher », undone as it was), `lost`, the names of deleted accounts
    that do not come back with their add (lifecycle.hold_names), `kept`, the cameras other
    requests keep removed and how many, `same`, the rows that change nothing on the
    map (a camera removed already, a name in force already or refused already), `moved`, the
    informations that go back from the camera a merge had taken them to, and `n`, how many
    rows. What it would leave as it is, is not counted."""
    m = moves(steps, facts)
    out: dict[str, dict] = {k: defaultdict(set) for k in ("off", "on", "wait", "lost", "drop")}
    same: set[str] = set()
    still = {"cameras": 0, "requests": 0}
    after = {}

    def shown(cam: str) -> bool:
        if cam not in after:
            gone = {r.uuid for r in m.undo}
            stands = {u: w for u, w in facts.stands[cam].items() if u not in gone}
            stands |= {r.uuid: r.what for r in m.publish
                       if r.camera == cam and r.what in ("add", "removal")}  # fmt: skip
            after[cam] = facts.on_map(cam, stands), sum(w == "removal" for w in stands.values())
        return after[cam][0]

    for where, rows in (("off", m.undo), ("on", m.publish)):
        cameras = defaultdict(list)
        for r in rows:
            if r.what in ("add", "removal"):
                cameras[r.camera].append(r)
            elif not r.written:
                out[where][r.what].add(r.uuid)
        for cam, rs in cameras.items():
            was, now = facts.on_map(cam, facts.stands[cam]), shown(cam)
            whats = {r.what for r in rs}
            # Undone, an add takes its camera off the map and a removal brings it back;
            # published again, the reverse: the page's words say which (`off.removal`…).
            moved = "add" if was != now and now == (where == "on") else "removal"
            if was != now and moved in whats:
                out[where][moved].add(cam)
            elif was == now:
                if where == "off" and "removal" in whats and after[cam][1]:
                    still["cameras"] += 1
                    still["requests"] += after[cam][1]
                else:
                    same.update(r.uuid for r in rs)
    times = 0
    for name in {r.name for r in m.undo if r.written}:
        cam = name[0]
        rows = [r for r in m.undo if r.written and r.name == name]
        text, texts = rows[0].text, facts.texts[cam]
        if texts.public(text) and shown(cam):
            out["off"]["name"].add(name)
            times += sum(ln.stands for ln in texts.of(text))
        elif shown(cam) or not facts.on_map(cam, facts.stands[cam]):
            same.update(r.uuid for r in rows)  # else it leaves with its camera
    for r in m.publish:
        if r.uuid not in m.as_was:
            same.update([r.uuid] if r.written else [])
        elif r.written and facts.on_map(r.camera, facts.stands[r.camera]):
            out["on"]["name"].add(r.name)  # else it comes back with its camera
    out["wait"]["name"] = m.names - facts.waited
    for r in m.wait.values():
        if r is not None and not r.written:
            out["wait"][r.what].add(r.camera if r.what in ("add", "removal") else r.uuid)
        elif r is not None and r.name in facts.waited:
            same.add(r.uuid)
    out["lost"]["name"] = m.lost
    left = defaultdict(set)
    for r in m.unwait:
        if r.written:
            left[r.name].add(r.uuid)
        else:
            out["drop"][r.what].add(r.camera if r.what in ("add", "removal") else r.uuid)
    for (cam, _), uuids in left.items():
        text = facts.rows[next(iter(uuids))].text
        if {ln.uuid for ln in facts.texts[cam].waiting(text)} <= uuids:
            out["drop"]["name"].add((cam, text))
        else:
            same |= uuids

    def what(uid: str) -> str:
        return "name" if facts.rows[uid].written else facts.rows[uid].what

    said = {k: {w: len(v) for w, v in sorted(by.items()) if v} for k, by in out.items()}
    drop = said.pop("drop")
    return {**said, "n": len(m.touched), **({"drop": drop} if drop else {}),
            **({"times": times} if times > len(out["off"]["name"]) else {}),
            **({"same": dict(Counter(what(u) for u in sorted(same)))} if same else {}),
            **({"moved": len(m.moved)} if m.moved else {}),
            **({"kept": still} if still["cameras"] else {})}  # fmt: skip


@dataclass(frozen=True)
class Done:
    undone: list[str]
    restored: list[str]
    waiting: list[str]  # the rows that wait since
    effect: dict

    @property
    def to_decide(self) -> int:
        """How many new items « à trancher » holds."""
        return sum(self.effect["wait"].values())


def do(conn, actor_id: str, steps: list[tuple[str, list[str]]], why: str = "team") -> Done:
    """The gesture, in the caller's transaction: the cameras locked, then what moves() says of
    things as they are then, no more."""
    uuids = sorted({u for _, us in steps for u in us if u})
    lifecycle.lock_family(conn, uuids)
    facts = Facts(conn, uuids)
    m, x = moves(steps, facts), effect(steps, facts)
    undone = lifecycle.undo(conn, actor_id, [r.uuid for r in m.undo], why) if m.undo else {}
    if m.moved:
        lifecycle.undo(conn, actor_id, [r.uuid for r in m.moved], merging.WHY)
    left = [r.uuid for r in m.unwait]
    lifecycle.events(conn, left, "undo", True, "team")
    names = [r.uuid for r in m.publish if r.written and r.uuid not in m.as_was]
    rows = [r.uuid for r in m.publish if not r.written and r.uuid not in m.as_was]
    restored = {**lifecycle.restore(conn, actor_id, sorted(m.as_was), by_team=True, decided=True,
                                    why=merging.WHY),
                **lifecycle.restore(conn, actor_id, rows, by_team=True),
                **lifecycle.restore(conn, actor_id, names, by_team=True, decided=True)}  # fmt: skip
    return Done(sorted([*undone, *left]), sorted(restored),
                lifecycle.wait(conn, actor_id, list(m.wait)), x)  # fmt: skip


def plan(action: str, detail: dict, target: str | None) -> list[tuple[str, list[str]]]:
    """The steps that reverse a line of the journal."""
    d = detail
    if action == "publish":
        return [("take_back", [target])]
    if action == "restore":
        return [("unwait" if d.get("to") == "waiting" else "undo", [target])]
    if action == "revert":
        return [("restore", [target])]
    if action == "refuse":
        return [("wait", [target])]
    if action == "merge":
        carried = {c["from"] for c in d.get("carried") or []}
        return [
            ("put_back", [u for u in d.get("undone") or [] if u not in carried]),
            ("bring_back", sorted({*carried, *(d.get("away") or [])})),
            ("wait", d.get("refused") or []),
        ]
    if action == "removal":
        return [("take_back" if d.get("decision") == "remove" else "wait", d.get("lines") or [])]
    if action in ("sweep", "settle"):
        return [("restore", d.get("undone") or []), ("wait", d.get("refused") or [])]
    if action == "name" and d.get("decision") == "refuse":
        return [("wait", d.get("lines") or [d.get("carrier") or d["uuid"]])]
    if action == "name" and d.get("from") == "held":
        return [("take_back", d.get("lines") or [d["uuid"]])]
    return []
