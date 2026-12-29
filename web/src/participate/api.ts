// Participation API client. Same origin: the browser sends the session cookie itself (the
// account, migration 014; the preview's basic auth is only its gate). ?debug=1 logs each call (method,
// path without its query, status, duration), never its body.
import { debugEvent } from "../debug.ts";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** 403 reauth: the one gesture the password is asked for (`for`), if only one. */
  readonly gesture: string | null;
  constructor(status: number, code: string, gesture: string | null = null) {
    super(`${status} ${code}`);
    this.status = status;
    this.code = code;
    this.gesture = gesture;
  }
  /** Retrying later can succeed (server busy or down, rate limit). */
  get transient(): boolean {
    return this.status === 429 || this.status >= 500;
  }
}

/** Told when an API call succeeds: the network is back (the send queue listens). */
const reachable: (() => void)[] = [];
export const onReachable = (listener: () => void) => reachable.push(listener);

/** The site without network (offline/, the map's page only): what the device keeps answers a reading,
 * nothing is asked of a network known to be gone, and a request that failed says it may be. */
type Without = {
  offline(): boolean;
  kept(path: string): Promise<unknown>;
  probe(): Promise<void>;
  suspect(): void;
};
let without: Without | null = null;
export function callsWithout(w: Without): void {
  without = w;
}
async function gone(method: string, path: string): Promise<{ kept: unknown } | null> {
  if (!without?.offline()) return null;
  if (method === "GET") {
    const kept = await without.kept(path);
    if (kept !== undefined) return { kept };
  } else await without.probe(); // A person's gesture, or what waits to leave: the network may be back.
  if (without.offline()) throw new TypeError("offline");
  return null;
}

/** Offline, DNS failure, connection reset: fetch throws a TypeError. */
export const isNetworkError = (e: unknown): boolean => e instanceof TypeError;
/** A network that says nothing, given up on (the send queue's patience). */
const timedOut = (e: unknown): boolean => e instanceof DOMException && e.name === "TimeoutError";

export async function call<T>(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  headers: Record<string, string> = {},
): Promise<T> {
  const t0 = performance.now();
  const label = `${method} ${path.split("?")[0]}`;
  try {
    const here = await gone(method, path);
    if (here) return here.kept as T;
    const r = await fetch(path, {
      method,
      signal,
      headers: body === undefined ? headers : { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    debugEvent(`api ${label} ${r.status} ${Math.round(performance.now() - t0)} ms`);
    const data = r.headers.get("content-type")?.includes("json") ? await r.json() : null;
    if (!r.ok) throw new ApiError(r.status, String(data?.error ?? r.statusText), data?.for);
    for (const listener of reachable) listener();
    return data as T;
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") {
      debugEvent(`api ${label} aborted`);
    } else if (!(e instanceof ApiError)) {
      debugEvent(`api ${label} failed (${e instanceof Error ? e.name : "?"})`);
      if (isNetworkError(e) || timedOut(e)) without?.suspect();
    }
    throw e;
  }
}

export type Feature = GeoJSON.Feature<GeoJSON.Geometry, Record<string, number | string>>;
export type Preview = {
  position: [number, number];
  pulled: boolean;
  facade: [number, number][] | null;
  facade_m: number | null;
  move_m: number;
  inside_footprint: boolean;
  origin: [number, number] | null;
  bands: GeoJSON.FeatureCollection;
  build_id: string;
  /** An add's (POST /api/modify/preview): what its points and its rarity are read from; null: no
   * rarity on this server. */
  game?: {
    kind: string;
    commune: { code: string; name: string | null; town: string; town_name: string | null } | null;
  } | null;
};

/** A camera moved to (lon, lat), or with `add` and no camera, a new one placed there. */
export type PreviewBody = {
  camera?: string;
  add?: boolean;
  lon: number;
  lat: number;
  placement: "facade" | "free";
};

export const preview = (body: PreviewBody, signal: AbortSignal) =>
  call<Preview>("POST", "/api/preview", body, signal);

/** The buildings around a camera (or a point, for an add), in metres relative to it
 * (magnet.ts), and the frame. */
export type Facades = {
  frame: import("./magnet").Frame;
  capture_m: number;
  offset_m: number;
  polygons: import("./magnet").Poly[];
};
export const facades = (at: { camera: string } | { lon: number; lat: number }) =>
  call<Facades>("POST", "/api/facades", at);

/** Contribution statuses; applied, superseded and conflict are written by the deploy,
 * withdrawn by the author (migration 008). */
export type Status =
  | "pending"
  | "validated"
  | "rejected"
  | "applied"
  | "superseded"
  | "conflict"
  | "withdrawn";
export const STATUSES: Status[] = [
  "pending",
  "validated",
  "applied",
  "superseded",
  "conflict",
  "rejected",
  "withdrawn",
];

export type Mine = {
  author: string;
  contributions: {
    uuid: string;
    kind: string;
    camera: string;
    day: string;
    status: Status;
    /** The team has to decide on it though its status is `undone`: a name held, a request put
     * back (absent from an older API). */
    waits?: boolean;
    answer: string | null;
    move_m: number | null;
    /** The build that applied it, superseded it or found it in conflict. */
    apply_build: string | null;
    direction: number | null;
    operator_name: string | null;
    /** A name proposed, still under review: the API sends `true` and no name. */
    operator_proposed?: boolean | null;
    /** « Multi-boules »' number of domes (null: none given, or another answer). */
    dome_count?: number | null;
    /** A piece of a « Modifier » send: the send's uuid. */
    batch?: string | null;
    /** The camera's commune (none for an add not yet in the build), where it stands, and
     * the others' agreement as /revue counts it (null: nothing to agree with). */
    commune?: string | null;
    lng?: number | null;
    lat?: number | null;
    agree?: number | null;
    disagree?: number | null;
    /** « Mes caméras » (lot U): made on site, its publication on OpenStreetMap (the live
     * server or the offered one), where it stands; absent from an older API. */
    on_site?: boolean;
    osm?: { server: string; state: string; month: string; changeset: number | null } | null;
    state?: CollectionState | null;
  }[];
  /** Each camera's label, as « Compte » names it (an add's kind from its shape answer). */
  cameras?: Record<string, CameraLabel>;
};
/** Where a contribution stands in « Mes caméras »: en attente, validée, sur la carte, publiée
 * sur OSM, refusée (pipeline/lacarte/api/app.py collection_state). */
export type CollectionState = "pending" | "validated" | "map" | "osm" | "refused";
/** How the API names a camera (/revue's labels, GET /api/osm/sync's). */
export type CameraLabel = {
  add: boolean;
  built: boolean;
  kind: string | null;
  operator: string | null;
  operator_class: string | null;
  street: string | null;
  commune: string | null;
};
export const mine = () => call<Mine>("GET", "/api/me/contributions");
/** The author takes back a pending contribution of theirs (uuid in the body, never in the
 * URL); an add takes their pending answers on it. */
export const withdrawSent = (uuid: string) =>
  call<{ uuid: string; status: Status; withdrawn: string[] }>(
    "POST",
    "/api/contributions/withdraw",
    { uuid },
  );

/** The author's own published send undone (« Annuler » after a send): a contribution, or a
 * « Modifier » send by its id. */
export const undoSent = (uuid: string) =>
  call<{ uuid: string; status: Status; undone: string[] }>("POST", "/api/contributions/undo", {
    uuid,
  });

const takenBack = new Set<(uuids: string[]) => void>();
/** `watch` told of the sends the server has taken back, whoever asked (the camera's sheet, « Vos
 * contributions », the queue): what still thanks for them stops. The returned function ends it. */
export function onTakenBack(watch: (uuids: string[]) => void): () => void {
  takenBack.add(watch);
  return () => takenBack.delete(watch);
}

/** One's own send taken back: withdrawn while it pends, undone when it was published on
 * receipt (no review before; the withdrawal then answers 409). */
export async function takeBack(uuid: string): Promise<void> {
  let gone: string[] | undefined;
  try {
    gone = (await withdrawSent(uuid))?.withdrawn;
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 409)) throw e;
    gone = (await undoSent(uuid))?.undone;
  }
  for (const w of takenBack) w([uuid, ...(gone ?? [])]);
}

/** What she asked of the team and that it has not decided yet (a deletion, a name held) taken
 * back; never what it has decided meanwhile (409 not_pending: thrown, the camera read again says
 * what stands). */
export async function takeBackAsked(uuid: string): Promise<void> {
  await withdrawSent(uuid);
  for (const w of takenBack) w([uuid]);
}

export const inView = (bbox: [number, number, number, number]) =>
  call<GeoJSON.FeatureCollection>("GET", `/api/contributions?bbox=${bbox.join(",")}`);
