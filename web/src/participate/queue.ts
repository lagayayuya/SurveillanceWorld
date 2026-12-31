// Send queue: every contribution is stored in IndexedDB under its uuid first, then sent
// with POST /api/contributions, uuid in the body (never in the URL, which Caddy logs when
// a proxied request fails), idempotent on it: sending twice creates nothing.
// What did not leave is sent again when the network comes back, at startup, when the page
// shows again, after any successful API call, and every 15 s while something waits.
// A definitive refusal (4xx other than 401 and 429) drops the item: sending it again would
// give the same answer (?debug=1 says so). A 401 (no session, or an expired one: lot
// « comptes ») never drops anything: the queue keeps every item, says it needs a login
// (`needsLogin`), and sends nothing more until one (`resume`). A visitor's sends ask nothing of the
// API: they wait here, nobody's, until someone signs in on this device, and leave as theirs: at once
// for an account that exists, once shown for one just made, which may leave them (`leaveAside`) and
// publish them later (`publish`). A piece of a « Modifier » send takes the whole send
// with it, its pieces already arrived withdrawn, and its author is told: one send never
// lands in part. An add leaves before anything else: the answers about the camera it
// creates name it by its id. The rest leaves in the order it was queued (`n`): each piece is
// worth what the ones before it leave the camera with, and the screens have announced it so.
import { debugEvent } from "../debug.ts";
import { noNet } from "../offline/net.ts";
import { ApiError, call, isNetworkError, onReachable, takeBack } from "./api.ts";
import { KEY as REFUSALS, type Refusal, Refusals } from "./refusals.ts";

export type Contribution = {
  kind:
    | "verify"
    // « fausse ou en double »: the team is asked to take the camera off
    | "remove"
    | "move"
    | "agree"
    | "disagree"
    | "shape"
    | "direction"
    | "operator"
    | "add"
    | "height"
    | "tilt";
  /** Every kind but `add`, whose camera id follows from its uuid (addedId). */
  camera?: string;
  build_id: string;
  day: string;
  /** No longer sent (lot 4 of /revue: the gesture's duration is not kept); an item queued
   * by an older page may still hold it, and leaves as it is (the API accepts it, keeps
   * nothing). */
  duration_ms?: number;
  on_site: boolean | null;
  // verify; shape, direction ("not_visible"), operator (phase D2)
  answer?:
    | "present"
    | "not_found"
    | "unsure"
    | "dome"
    | "bullet"
    | "ptz"
    | "multi"
    | "multidome"
    | "unknown"
    | "not_visible"
    | "public"
    | "business"
    | "household"
    // height, tilt (phase D3): classes of rules/questions.yaml
    | "ground"
    | "first"
    | "upper"
    | "pole"
    | "horizon"
    | "slight"
    | "steep";
  // shape « Multi-boules »: its number of domes (questions@6 dome_count); absent: « Je ne
  // sais pas », or another shape
  dome_count?: number;
  // direction: bearing from the camera to the target, whole degrees 0-359
  direction?: number;
  // operator: a name from the list the server offered (public, business), or (punk, the
  // lot of 2026-10-12) a name not listed, shown nowhere before review; never both
  operator_name?: string;
  operator_proposed?: string;
  // move, add: the requested point (the server places it)
  lon?: number;
  lat?: number;
  placement?: "facade" | "free";
  // add (Surveillance Go): the name chosen at creation, hand-written (the rules' check) or the
  // n-th draw kept (« ↻ un autre » n times), never both
  name?: string;
  name_draw?: number;
  // agree / disagree
  target?: string;
  // height, tilt (phase D3): what the same journey answered before, for /revue's field
  aim_kind?: string;
  aim_direction?: number;
  aim_height?: string;
  // « Modifier »: the send this piece belongs to (its pieces leave and are withdrawn
  // together); a direction aimed from where the same send moves the camera
  batch?: string;
  from_lon?: number;
  from_lat?: number;
};
/** `n`: its place in the queue (none on an item an older page queued: before the others).
 * `owner`: the signed-in account's pseudonym (lowercased) when it was queued, so that on a
 * shared phone one person's sends never leave under another's session; none: a visitor's, whoever
 * signs in next has it. */
export type Item = {
  uuid: string;
  body: Contribution;
  tries: number;
  n?: number;
  owner?: string;
  /** An add's street and commune as its screen read them, to name it if it is refused; never
   * sent. */
  place?: string;
  /** What the window that publishes it shows of its camera; never sent. */
  about?: About;
  /** A visitor's, left where it is by who was asked whether it is theirs: it leaves only by
   * `publish`. */
  aside?: boolean;
};
/** A camera as its screen named it when « envoyer » was pressed, and what the send is worth (null:
 * not known here). */
export type About = { name: string; kind: string; place: string; points: number | null };
export type Sending = { uuid: string; body: Contribution; place?: string; about?: About };

const DB = "participation";
const STORE = "outbox";
// While something waits: the "online" event does not always come (CI's WebKit missed it
// once), so the queue also tries again on this timer, when the page shows again, and when
// another API call has just succeeded.
const RETRY_MS = 15_000;
const SEND_MS = 30_000;
// The day's limit reached (429 `brake`, `daily_limit`): nothing leaves before tomorrow.
const LIMITED_MS = 10 * 60_000;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "uuid" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    t.oncomplete = () => {
      db.close();
      resolve(req.result);
    };
    t.onerror = () => reject(t.error);
  });
}

/** Every item seen by `change`: what it returns takes its place, null leaves it as it is. */
async function each(change: (i: Item) => Item | null): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE, "readwrite");
    const store = t.objectStore(STORE);
    const held = store.getAll() as IDBRequest<Item[]>;
    held.onsuccess = () => {
      for (const i of held.result) {
        const now = change(i);
        if (now) store.put(now);
      }
    };
    t.oncomplete = () => {
      db.close();
      resolve();
    };
    t.onerror = () => reject(t.error);
  });
}

/** A try counted on an item still there: one forgotten while it was being sent stays gone. */
const retried = (item: Item) =>
  tx("readwrite", (s) => {
    const held = s.getKey(item.uuid);
    held.onsuccess = () => {
      if (held.result !== undefined) s.put({ ...item, tries: item.tries + 1 });
    };
    return held;
  });

export class Queue {
  /** Items waiting, as last read (for the counter and the pending layer). */
  items: Item[] = [];
  dropped = 0;
  /** The API answered a send 401: what waits stays until a login (resume). */
  needsLogin = false;
  /** Who is signed in (lowercased pseudonym; null signed out or unknown): `items` holds
   * that account's sends only (and those of no one), the others wait for their own. */
  owner: string | null = null;
  /** Nobody is signed in, the API has said so (not merely not heard yet). */
  nobody = false;
  private flushing: Promise<void> | null = null;
  /** Why a flush was asked while one ran (it runs once more), or null. */
  private again: string | null = null;
  private timer = 0;
  /** Being withdrawn: never sent meanwhile (nor, for an add, the answers on its camera). */
  private withheld = new Set<string>();
  /** « Modifier » sends a piece of which left the phone since the page loaded. */
  private leftBatches = new Set<string>();
  /** Contributions the API answered `osm: "will_publish"` (the OSM synchronisation: her
   * choice is on and they can leave once accepted), since the page loaded. */
  private willPublish = new Set<string>();
  /** Told of each uuid added to willPublish (the points' scene, score.ts). */
  private publishWatchers = new Set<(uuid: string) => void>();
  private sentWatchers = new Set<(uuid: string, body: Contribution, answer: unknown) => void>();
  /** Contributions the API answered `osm: "kept"`: her choice is on, but a rule keeps them
   * on Surveillance World (`osm_reason`: multidome_count_unknown, « Multi-boules » without
   * its number), since the page loaded. */
  private keptReasons = new Map<string, string>();
  private keptWatchers = new Set<(uuid: string, reason: string) => void>();
  /** The day on which the API said the account's limit is reached: what waits leaves later. */
  private limitDay: string | null = null;
  /** By camera, what was refused and not read nor taken up yet. */
  private refusals = new Refusals();
  private watchers = new Set<() => void>();
  private sendOf = new Map<string, Item[]>();
  /** By camera, what the API took since the page loaded. */
  private took = new Map<string, Map<string, Contribution>>();
  /** What it answered of each. */
  readonly answers = new Map<string, unknown>();
  /** What waits is leaving, a piece at a time: until the end of it, `items` still holds the pieces
   * already taken. */
  sending = false;
  private refusalWatchers = new Set<(camera: string) => boolean>();

  private onChange: (q: Queue) => void;
  /** A send refused, none of it kept, that no open sheet says (`onRefusal`): its camera. */
  private onRefused: (camera: string) => void;
  /** Something waits and nobody has said yet who is signed in: ask. */
  private askWho: () => void;

  constructor(
    onChange: (q: Queue) => void,
    onRefused: (camera: string) => void = () => {},
    askWho: () => void = () => {},
  ) {
    this.onChange = onChange;
    this.onRefused = onRefused;
    this.askWho = askWho;
    // Waiting for a login, none of these sends: each would be answered 401 again.
    window.addEventListener("online", () => {
      if (!this.needsLogin) void this.flush("online");
    });
    onReachable(() => {
      if (this.items.length && !this.flushing && !this.needsLogin && !this.limited)
        void this.flush("reachable");
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      this.changed();
      if (this.items.length && !this.needsLogin) void this.flush("visible");
    });
    // Another tab read, erased or received a refusal: what says them here says it again.
    window.addEventListener("storage", (e) => {
      if (e.key === REFUSALS || e.key === null) this.changed();
    });
    void this.flush("startup");
  }

  /** The account's sends of the day are used up: what waits leaves tomorrow. */
  get limited(): boolean {
    return this.limitDay === today();
  }

  /** Without network: what waits is waiting for it. */
  get offline(): boolean {
    return noNet();
  }

  /** What waits on the phone about a camera (its own add included). */
  waiting(camera: string): Item[] {
    return this.items.filter(
      (i) => i.body.camera === camera || (i.body.kind === "add" && addedId(i.uuid) === camera),
    );
  }

  /** A visitor's send that somebody has to say theirs before it leaves: nobody is signed in, or who
   * is has left it aside. */
  unclaimed(i: Item): boolean {
    return !i.owner && (this.nobody || i.aside === true);
  }

  /** What the API took about a camera since the page loaded (its own add included), told to nobody
   * that was not listening yet: its sheet may open after its map, once they have left. */
  taken(camera: string): ReadonlyMap<string, Contribution> {
    return this.took.get(camera) ?? new Map();
  }

  /** `watch` told whenever what waits, or why it waits, changes; the returned function stops
   * it. */
  onItems(watch: () => void): () => void {
    this.watchers.add(watch);
    return () => this.watchers.delete(watch);
  }

  /** What was refused about a camera, until taken (`forget`). */
  refusal(camera: string): Refusal | null {
    return this.refusals.get(camera, this.owner);
  }

  forgetRefusal(camera: string): void {
    this.refusals.delete(camera);
    this.changed();
  }

  private changed(): void {
    this.onChange(this);
    for (const w of this.watchers) w();
  }

  /** Her account is deleted: what this device held under it goes with it (never sent: another
   * account may take the same name). */
  static async forgetAccount(owner: string): Promise<void> {
    new Refusals().forget(owner);
    try {
      const all = await tx("readonly", (s) => s.getAll() as IDBRequest<Item[]>);
      for (const i of all) if (i.owner === owner) await tx("readwrite", (s) => s.delete(i.uuid));
    } catch (e) {
      debugEvent(`queue unreadable (${e instanceof Error ? e.name : "?"})`);
    }
  }

  /** The latest refusal not opened yet: its camera. */
  unseenRefusal(): string | null {
    return this.refusals.unseen(this.owner);
  }

  /** The adds refused and neither taken up again nor erased, by camera. */
  refusedAdds(): [string, Refusal][] {
    return this.refusals.adds(this.owner);
  }

  /** She has opened what says the refusal about `camera`. */
  seeRefusal(camera: string): void {
    if (this.refusals.see(camera)) this.onChange(this);
  }

  /** `watch` told of a camera whose send was refused; true when it says so itself (its sheet,
   * open): the map's counter then keeps quiet. The returned function stops it. */
  onRefusal(watch: (camera: string) => boolean): () => void {
    this.refusalWatchers.add(watch);
    return () => this.refusalWatchers.delete(watch);
  }

  private sayRefused(items: Item[], code: string): void {
    const camera = cameraOf(items[0]);
    if (!camera) return;
    this.refusals.set(camera, { code, items });
    if (![...this.refusalWatchers].map((w) => w(camera)).some(Boolean)) this.onRefused(camera);
  }

  /** The sends nobody has claimed on this device, in the order they were queued: what a new account
   * is shown before anything is published under it. Read from the store: no queue is needed. */
  static async nobodys(): Promise<Item[]> {
    const all = await tx("readonly", (s) => s.getAll() as IDBRequest<Item[]>).catch(() => []);
    return all.filter((i) => !i.owner).sort((a, b) => (a.n ?? 0) - (b.n ?? 0));
  }

  /** An account is about to be made: nothing of nobody's leaves by itself any more (a page closed
   * before the end of it included). The uuids it has set aside, for `putBack` where none is made. */
  static async leaveAside(): Promise<string[]> {
    const set: string[] = [];
    await each((i) => {
      if (i.owner || i.aside) return null;
      set.push(i.uuid);
      return { ...i, aside: true };
    });
    return set;
  }
  static async putBack(uuids: string[], owner?: string): Promise<void> {
    await each((i) => {
      if (i.owner || !uuids.includes(i.uuid)) return null;
      const { aside: _, ...rest } = i;
      return owner ? { ...rest, owner: owner.toLowerCase() } : rest;
    });
  }

  /** « publier » what was left aside about `camera`: the account's from now on. */
  async publish(camera: string): Promise<void> {
    const { owner } = this;
    if (!owner) return;
    await each((i) => {
      if (i.owner || cameraOf(i) !== camera) return null;
      const { aside: _, ...rest } = i;
      return { ...rest, owner };
    });
    await this.flush("publish");
  }

  /** Signed in (again): what waited for a login leaves. */
  resume(): void {
    if (!this.needsLogin) return;
    this.needsLogin = false;
    void this.flush("login");
  }

  /** `uuid`: chosen beforehand for an add, whose camera id comes from it. */
  async add(body: Contribution, uuid: string = crypto.randomUUID()): Promise<string> {
    // v4: no time inside
    await this.addAll([{ uuid, body }]);
    return uuid;
  }

  /** Several contributions in one IndexedDB transaction (an add and its answers, phase
   * "Retours terrain": they leave together, in this order, or none is stored). */
  async addAll(items: Sending[]): Promise<void> {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction(STORE, "readwrite");
      const store = t.objectStore(STORE);
      const held = store.getAll() as IDBRequest<Item[]>;
      held.onsuccess = () => {
        let n = Math.max(0, ...held.result.map((i) => i.n ?? 0));
        for (const { uuid, body, place, about } of items)
          store.put({
            uuid,
            body,
            tries: 0,
            n: ++n,
            ...(place ? { place } : {}),
            ...(about ? { about } : {}),
            ...this.mark(),
          } satisfies Item);
      };
      t.oncomplete = () => {
        db.close();
        resolve();
      };
      t.onerror = () => reject(t.error);
    });
    await this.refresh();
    void this.flush("new");
  }

  private mark(): { owner?: string } {
    return this.owner ? { owner: this.owner } : {};
  }

  async refresh(): Promise<void> {
    try {
      const all = await tx("readonly", (s) => s.getAll() as IDBRequest<Item[]>);
      const owner = this.owner;
      // The store gives them by uuid, at random.
      this.items = all
        .filter((i) => !i.owner || !owner || i.owner === owner)
        .sort((a, b) => (a.n ?? 0) - (b.n ?? 0));
    } catch (e) {
      debugEvent(`queue unreadable (${e instanceof Error ? e.name : "?"})`);
      this.items = [];
    }
    // Signed out, nothing is on its way: a visitor's sends wait for whoever signs in, an account's
    // (its session ended as they left) for its login, as after the API's 401.
    if (this.nobody && this.items.length) this.needsLogin = true;
    this.onChange(this);
    for (const w of this.watchers) w();
  }

  /** Take a contribution out unsent (withdrawn by its author), with, for an add, the
   * answers on the camera it creates, and for a piece of a « Modifier » send, the send's
   * other pieces (some may have left already: Participation.withdraw asks the server).
   * The items taken out, `uuid`'s first; none: it had already left (ask the server). */
  async remove(uuid: string): Promise<Item[]> {
    this.withheld.add(uuid);
    try {
      await this.flushing; // never while it is being sent
      const items = await tx("readonly", (s) => s.getAll() as IDBRequest<Item[]>);
      const item = items.find((i) => i.uuid === uuid);
      if (!item) return [];
      const camera = item.body.kind === "add" ? addedId(uuid) : null;
      const batch = item.body.batch;
      const gone = [item];
      for (const i of items) {
        if (i.uuid === uuid) continue;
        if ((camera && i.body.camera === camera) || (batch && i.body.batch === batch)) gone.push(i);
      }
      for (const i of gone) await tx("readwrite", (s) => s.delete(i.uuid));
      debugEvent(`queue withdrew ${item.body.kind}`);
      await this.refresh();
      return gone;
    } finally {
      this.withheld.delete(uuid);
    }
  }

  /** Take every queued piece of a « Modifier » send out (refused, or withdrawn on the
   * server); never waits for a flush (the flush itself calls it). Their uuids. */
  async removeBatch(batch: string): Promise<string[]> {
    const items = await tx("readonly", (s) => s.getAll() as IDBRequest<Item[]>);
    const gone = items.filter((i) => i.body.batch === batch);
    for (const i of gone) await tx("readwrite", (s) => s.delete(i.uuid));
    if (gone.length) debugEvent(`queue removed ${gone.length} piece(s) of a send`);
    await this.refresh();
    return gone.map((i) => i.uuid);
  }

  /** A piece of this send left the phone since the page loaded (the server holds part
   * of it). Not known across a reload. */
  left(batch: string): boolean {
    return this.leftBatches.has(batch);
  }

  /** Whether the API said this contribution will be published on OSM in its author's name
   * once accepted (POST /api/contributions `osm: "will_publish"`). Not known across a
   * reload. */
  publishes(uuid: string): boolean {
    return this.willPublish.has(uuid);
  }

  /** Why the API said this contribution stays on Surveillance World although its author
   * publishes on OSM (POST /api/contributions `osm: "kept"`, `osm_reason`); undefined
   * otherwise. Not known across a reload. */
  keptReason(uuid: string): string | undefined {
    return this.keptReasons.get(uuid);
  }

  /** `watch` told of each contribution the API says stays on Surveillance World, and why;
   * the returned function stops it. */
  onKept(watch: (uuid: string, reason: string) => void): () => void {
    this.keptWatchers.add(watch);
    return () => this.keptWatchers.delete(watch);
  }

  /** `watch` told of each contribution the API took, with its answer (the camera's sheet reads
   * its `game`: the points of the after-send, go/fiche/aftersend.ts); the returned function
   * stops it. */
  onSent(watch: (uuid: string, body: Contribution, answer: unknown) => void): () => void {
    this.sentWatchers.add(watch);
    return () => this.sentWatchers.delete(watch);
  }

  /** `watch` told of each contribution the API says will be published on OSM from now on;
   * the returned function stops it. */
  onPublishes(watch: (uuid: string) => void): () => void {
    this.publishWatchers.add(watch);
    return () => this.publishWatchers.delete(watch);
  }

  /** A send refused by the server: the pieces that had already arrived are withdrawn, or
   * undone when they were published on receipt, so that none of it lands (best effort:
   * offline, they stay, and its author can still take them back), then its author is told. */
  private async refuse(batch: string, items: Item[], code: string): Promise<void> {
    // Kept before the server is asked: a page loaded again meanwhile lost it.
    const camera = items[0]?.body.camera;
    if (camera) this.refusals.set(camera, { code, items });
    try {
      await takeBack(batch);
    } catch (e) {
      // 404: nothing of it had arrived.
      if (!(e instanceof ApiError && e.status === 404))
        debugEvent(`queue refused send kept (${e})`);
    }
    this.sayRefused(items, code);
  }

  private held(item: Item): boolean {
    if (this.withheld.has(item.uuid)) return true;
    for (const u of this.withheld) {
      if (item.body.camera === addedId(u)) return true;
      const batch = this.items.find((i) => i.uuid === u)?.body.batch;
      if (batch && item.body.batch === batch) return true;
    }
    return false;
  }

  /** Send what waits, one at a time; concurrent calls share the same run, which goes once
   * more when one came meanwhile (an "online" event while a send is still failing: else
   * lost, the next try waited for the timer). Never again after a 401: a login resumes. */
  flush(why: string): Promise<void> {
    if (this.flushing) {
      this.again ??= why;
      return this.flushing;
    }
    this.flushing = (async () => {
      for (let reason: string | null = why; reason !== null; ) {
        this.again = null;
        await this.run(reason);
        reason = this.needsLogin ? null : this.again;
      }
    })().finally(() => {
      this.sending = false;
      this.flushing = null;
      this.again = null;
    });
    return this.flushing;
  }

  private async run(why: string): Promise<void> {
    await this.refresh();
    if (!this.items.length) return;
    // Nobody to send for: the API would answer 401. Not known yet: who it is comes first.
    if (!this.owner) {
      if (!this.nobody && !noNet()) this.askWho();
      this.later();
      return;
    }
    debugEvent(`queue flush (${why}): ${this.items.length} waiting`);
    const adds = this.items.filter((i) => i.body.kind === "add");
    const closed = new Set<string>(); // sends and pieces dropped during this run
    // Each send whole, the pieces that will have left when a later one is refused included.
    this.sendOf.clear();
    this.sending = true;
    for (const i of this.items) {
      const b = i.body.batch;
      if (b) this.sendOf.set(b, [...(this.sendOf.get(b) ?? []), i]);
    }
    for (const item of [...adds, ...this.items.filter((i) => i.body.kind !== "add")]) {
      const batch = item.body.batch;
      if (this.held(item) || closed.has(batch ?? item.uuid)) continue;
      // An account's send leaves under that account's session only (who is signed in may
      // not be known yet at startup: it waits for onSession, which sends it then).
      // A visitor's leaves under whoever has signed in, but one left aside.
      if (item.owner ? item.owner !== this.owner : item.aside) continue;
      try {
        const answer = await call<{ osm?: string; osm_reason?: string } | null>(
          "POST",
          "/api/contributions",
          {
            ...item.body,
            uuid: item.uuid,
          },
          // Given up on a mute network, else every other send would wait behind it for minutes; sent
          // again under the same uuid, it counts once whatever became of the first.
          AbortSignal.timeout?.(SEND_MS),
        );
        this.limitDay = null;
        const camera = cameraOf(item);
        if (camera) this.took.set(camera, new Map(this.taken(camera)).set(item.uuid, item.body));
        this.answers.set(item.uuid, answer);
        for (const w of this.sentWatchers) w(item.uuid, item.body, answer);
        if (answer?.osm === "will_publish") {
          this.willPublish.add(item.uuid);
          for (const w of this.publishWatchers) w(item.uuid);
        } else if (answer?.osm === "kept") {
          const reason = answer.osm_reason ?? "other";
          this.keptReasons.set(item.uuid, reason);
          for (const w of this.keptWatchers) w(item.uuid, reason);
        }
        if (batch) this.leftBatches.add(batch);
        await tx("readwrite", (s) => s.delete(item.uuid));
      } catch (e) {
        // Our own origin refused (a deploy's mistake, not the contribution's): kept, as when
        // the server is busy, never dropped.
        if (e instanceof ApiError && e.status === 403 && e.code === "origin") {
          await retried(item);
          debugEvent(`queue keeps ${this.items.length} (403 origin)`);
          break;
        }
        if (e instanceof ApiError && e.status === 401) {
          // No session: nothing is dropped, nothing more is sent until a login.
          this.needsLogin = true;
          debugEvent(`queue keeps ${this.items.length} until a login (401 ${e.code})`);
          break;
        }
        // Too many deletions asked for today: refused and said, never sent again by itself the day
        // after, nor holding back what waits behind it.
        if (e instanceof ApiError && (!e.transient || e.code === "removals")) {
          debugEvent(`queue drop ${e.status} ${e.code}`);
          if (batch) {
            // A piece of a « Modifier » send: the whole send goes, never part of it.
            closed.add(batch);
            const pieces = this.sendOf.get(batch) ?? [];
            this.dropped += (await this.removeBatch(batch)).length;
            // Withdrawn meanwhile (batch_closed): its author's own doing, nothing to say.
            if (e.code !== "batch_closed") await this.refuse(batch, pieces, e.code);
            continue;
          }
          // An add goes with the answers about the camera it was to create.
          const camera = item.body.kind === "add" ? addedId(item.uuid) : null;
          const gone = [item, ...this.items.filter((i) => camera && i.body.camera === camera)];
          this.dropped += gone.length;
          for (const i of gone) {
            closed.add(i.uuid);
            await tx("readwrite", (s) => s.delete(i.uuid));
          }
          if (["add", "verify", "remove", "agree", "disagree"].includes(item.body.kind))
            this.sayRefused(gone, e.code);
          continue;
        }
        await retried(item);
        if (e instanceof ApiError && (e.code === "brake" || e.code === "daily_limit"))
          this.limitDay = today();
        debugEvent(`queue keeps ${this.items.length} (${isNetworkError(e) ? "offline" : e})`);
        break; // offline or server busy: the next ones would fail the same way
      }
    }
    this.sending = false;
    await this.refresh();
    this.later();
  }

  /** Tried again in a moment, while something waits that may leave. */
  private later(): void {
    clearTimeout(this.timer);
    if (!this.needsLogin && this.items.some((i) => !this.unclaimed(i)))
      this.timer = window.setTimeout(
        () => void this.flush("timer"),
        this.limited ? LIMITED_MS : RETRY_MS,
      );
  }
}

/** Today in the phone's time zone, as YYYY-MM-DD: the only date stored, never the time. */
export function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The id of the camera an add creates: `c` + the first 12 hex digits of its uuid
 * (participation.added_id). */
export function addedId(uuid: string): string {
  return `c${uuid.replaceAll("-", "").slice(0, 12)}`;
}

/** The camera a contribution is about: an add's own. */
export const cameraOf = (i: Item | undefined): string | undefined =>
  i?.body.kind === "add" ? addedId(i.uuid) : i?.body.camera;

/** An added camera's id (no OSM element): never n, w or r. */
export const isAdded = (id: string) => /^c[0-9a-f]{12}$/.test(id);
