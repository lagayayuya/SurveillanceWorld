// What the team page's API answers (docs/interface/participation.md « Suivi »): the shapes its
// screens read, and nothing else. Every name, owner and pseudonym in them is a stranger's text.
import type { At, Bands } from "./carte.ts";

export type Role = "reviewer" | "admin";
export type Line = "position" | "shape" | "owner" | "height" | "direction" | "tilt";
export type Person = {
  id: string;
  pseudonym: string;
  public?: boolean;
  created_on?: string | null;
  since?: string | null;
} | null;
export type Said = { account: Person; on_site: boolean; day: string };
export type Label = {
  street: string | null;
  commune: string | null;
  kind?: string | null;
  added?: boolean;
} | null;

export type LineValue = {
  value: unknown;
  status: "surveyed" | "assumed" | "empty" | "offered";
  under?: string;
  name?: string | null;
  said?: Said | null;
};
export type CameraView = {
  camera: string;
  name: string | null;
  kind: string;
  at: At;
  lines: Record<Line, LineValue>;
  surveyed: { n: number; of: number };
  osm: boolean;
  osm_month: string | null;
  added: boolean;
  removed: boolean;
  /** Deleted by the team (« supprimer la caméra »). */
  hidden: boolean;
  bands?: Bands;
  no_field?: "indoor" | "removed" | null;
};

export type Dismiss = { alert: string; subject: string; day: string } | null;
export type Item = {
  type: "burst" | "removal" | "disagreement" | "duplicate" | "name";
  key: string;
  day: string;
  camera: string | null;
  label: Label;
  account: Person;
  uuid?: string;
  facts: Record<string, unknown>;
  detail: Record<string, unknown> | null;
  dismiss: Dismiss;
  seen?: string;
  /** Of a burst: an account no longer new, whose deletion requests alone are told and swept. */
  only?: "removal" | null;
};
export type Point = {
  camera: string;
  at: At;
  undone: boolean;
  confirmed?: boolean;
  on_site?: boolean;
};

export type Keep = {
  keep: string;
  drop: string;
  allowed: boolean;
  why_not: string | null;
  take: Line[];
  /** The drawn name it takes with the other's shape. */
  renamed: string | null;
  seen: string;
};
export type DuplicateSheet = {
  sides: (CameraView & { side: "a" | "b"; arrived: Said | null })[];
  differ: Line[];
  alike: Line[];
  keep: Keep[];
};
export type RemovalSheet = {
  view: CameraView | null;
  gone: (Said & { explicit: boolean })[];
  saw: (Said & { what: "seen" | "added" | "change" })[];
  osm: { month: string | null; edited: boolean } | null;
  named_by: { account: Person; day: string } | null;
};
export type Opinion = {
  keep: string;
  value: unknown;
  source: "osm" | "add" | "people" | string;
  month: string | null;
  said: Said[];
  current: boolean;
  view: CameraView | null;
};
export type DisagreementSheet = { line: Line | "name"; opinions: Opinion[] };
export type BurstSheet = {
  points: Point[];
  left: number;
  cameras: number;
  undone: number;
  confirmed: number;
  streets: { first: { street: string; n: number }[]; others: number; none: number };
  communes: { commune: string | null; n: number }[];
  daily_limit: number | null;
};
export type NameSheet = {
  view: CameraView | null;
  today: { name: string | null; drawn: boolean; said: Said | null };
  proposed: { name: string; said: Said | null };
  why: ("person" | "refused" | "again" | "in_force")[];
};
export type OpenItem = Item & {
  sheet: DuplicateSheet | RemovalSheet | DisagreementSheet | BurstSheet | NameSheet;
};

/** What a gesture would do now, counted by the API as the gesture will (moves.py effect): what
 * leaves the map (`off`), is published again (`on`), waits for the team (`wait`) or no longer
 * does (`drop`), the names that do not come back (`lost`); `n` contributions touched. */
export type Effect = {
  off: Record<string, number>;
  on: Record<string, number>;
  wait: Record<string, number>;
  lost: Record<string, number>;
  drop?: Record<string, number>;
  times?: number;
  same?: Record<string, number>;
  kept?: { cameras: number; requests: number };
  own?: number;
  n: number;
};

export type Info = {
  uuid: string;
  what: "add" | "change" | "confirm" | "added" | "seen" | "removed" | null;
  line: Line | "name" | null;
  value: unknown;
  before: unknown;
  before_status: string | null;
  status: "published" | "undone" | "waiting" | "accepted";
  undone_by?: string | null;
  on_site: boolean;
  /** Of what is `removed`: « fausse ou en double », asked; else the camera is said gone. */
  request?: boolean;
  m?: number;
  name?: string;
  /** An add's written name that may still be refused, the camera staying. */
  erasable?: boolean;
  from?: string;
  to?: string;
};
export type Change = {
  type: "change";
  key: string;
  day: string;
  camera: string;
  what: "add" | "edit" | "seen" | "removal";
  new: boolean;
  number: number;
  name: string | null;
  kind: string | null;
  label: Label;
  account: Person;
  on_site: boolean;
  standing: number;
  infos: Info[];
};
export type Why = "wrong" | "asked";
export type Gesture = {
  type: "team";
  key: string;
  day: string;
  new: boolean;
  camera: string | null;
  cameras: number;
  label: Label;
  actor: string | null;
  you: boolean;
  action: string;
  n: number;
  account: string | null;
  to: unknown;
  name?: string | null;
  /** Of a deletion whose camera a build left out since: what its line kept of it, and whether it
   * would come back with the next data (not an add undone). */
  bore?: { name: string | null; kind: string; owner: string | null };
  next_data?: boolean;
  /** Of a deletion: `wrong` (or a duplicate), or `asked` by someone; none for a camera said
   * gone. The team's own: no other page is ever told. */
  why?: Why | null;
  /** Of a deletion: whether its reason may be said, or changed, now. */
  may_say?: boolean;
  /** Of a deletion: an administrator's to undo, the password for it. */
  admin?: boolean;
  detail: Record<string, unknown>;
  seqs: number[];
  undoable: boolean;
  reversed: boolean;
  effect: Effect;
};
export type Entry = Change | Gesture;
export type ChangeSheet = Change & {
  before: CameraView | null;
  after: CameraView | null;
  /** As it is today, when that is not as `after`. */
  now: CameraView | null;
  /** Someone changed it since: undoing this line is no such change. */
  since: boolean;
  gone: boolean;
  /** Off the map by « supprimer la caméra »: the gesture that « remettre » reverses. */
  deleted: { gesture: string; seq: number; why?: Why; admin?: boolean } | null;
  unchanged: Line[];
  nearest?: (CameraView & { m: number }) | null;
  said_distinct?: string[];
  undo: { uuids: string[]; effect: Effect };
  restore: { uuids: string[]; effect: Effect; own: number; locked: boolean; merged: number };
};
export type GestureSheet = Gesture & {
  view: CameraView | null;
  /** Of a deletion: how its camera came on the map, and who named it. */
  arrived?: { osm: boolean; by: Said | null } | null;
  named_by?: Said | null;
  dropped?: CameraView | null;
  /** A merge undone: what the camera kept gives back, and the name it bears again. */
  leaves?: { lines: Line[]; renamed: string | null };
  points: Point[];
  left: number;
};
export type ChangesPage = {
  entries: Entry[];
  total: number;
  gestures: number;
  next: string | null;
  mark: string;
};
export type Areas = {
  departements: { code: string; n: number }[];
  communes: { code: string; name: string; n: number }[];
  people: { id: string; pseudonym: string; n: number }[];
};

export type Account = {
  id: string;
  pseudonym: string;
  role: string;
  since: string | null;
  created_on?: string | null;
  last_day?: string | null;
  active?: boolean;
  test?: boolean;
  disabled: boolean;
  public: boolean;
  daily_limit: number | null;
  changes: number;
  published: number;
  /** Its deletion requests that wait for the team: swept with its changes. */
  asked?: number;
  undone: number;
  on_site_pct: number;
  adds: number;
  modifications: number;
  verifications: number;
  removals: number;
  /** On its sheet alone. */
  points?: number | null;
  watched: boolean;
  arrived_today: boolean;
  seen?: string;
  self?: boolean;
  protected?: boolean;
};
export type AccountsPart = { accounts: Account[]; total: number; left: number };
/** Every account: active this month, then the others. */
export type Accounts = { total: number; active: AccountsPart; others: AccountsPart };
export type Settings = {
  switches: Record<string, boolean>;
  thresholds: Record<string, number>;
  bounds: Record<string, [number, number]>;
  /** The lines of the files to take away. */
  exports: { cameras: number; contributions: number };
};
/** One's own access keys and last entries: days, never an hour nor an address. */
export type Key = { id: string; name: string; added: string; used: string | null };
export type TeamEntry = {
  day: string;
  /** `no_key`: the right password, and no key after it. */
  how: "password" | "key" | "no_key";
  ok: boolean;
  key: string | null;
  n: number;
};
export type Keys = { available: boolean; max: number; keys: Key[]; entries: TeamEntry[] };
export type Summary = {
  day: string;
  role: Role;
  watch: { n: number };
  new: { changes: number; gestures: number };
  changes: { n: number; undone: number; undone_pct: number };
  on_site: { n: number; pct: number };
  accounts: { total: number; active: number };
};
