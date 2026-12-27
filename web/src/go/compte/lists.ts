// The account page's lists, without DOM (tests/go-compte.test.ts): the inventory's rarity
// bars, « à faire tout près » chosen among the cameras of the map's loaded tiles around the
// device's position (which never leaves the device: nothing here is sent anywhere), and the
// words that say a distance.
import { metresBetween } from "../../tracker.ts";
import { knownFromTile, lineStates, surveyedCount } from "../game/points.ts";
import { RULES } from "../game/rules.ts";
import { dec } from "../numbers.ts";

/** The rarity steps, lowest first (rules/game.yaml `rarity.steps`): an inventory's row
 * lights one bar per step reached (common one, unique five). */
export const STEPS: string[] = RULES.rarity.steps.map((s) => s.step);

/** The bars of a rarity step: `on` for each step reached, five in all; none lit when the
 * step is unknown (no game tables on the server). */
export function rarityBars(step: string | null): ("on" | "")[] {
  const lit = step === null ? 0 : STEPS.indexOf(step) + 1;
  return STEPS.map((_, i) => (i < lit ? "on" : ""));
}

/** How far « tout près » reaches, in metres: a few minutes on foot. Not drawn on the boards
 * (their example rows are 120 and 260 m): the page's own choice, said in docs/interface. */
export const NEAR_M = 500;
/** The rows « à faire tout près » shows at most (letters A, B… on the boards). */
export const NEAR_MAX = 5;
/** « Une caméra presque vide »: at most this many of its six lines surveyed (the position
 * always is). The boards' example is 1 / 6. */
export const ALMOST_EMPTY = 2;

/** A camera of the loaded tiles, as the map gives it (querySourceFeatures). */
export type TileCamera = { lngLat: [number, number]; props: Record<string, unknown> };

export type Todo = {
  id: string;
  kind: string;
  lngLat: [number, number];
  metres: number;
  /** « à compléter » (a camera almost empty) or « toujours là ? » (a public camera nobody
   * has seen on site since it was mapped). */
  what: "complete" | "verify";
  /** Its lines surveyed, of six. */
  n: number;
  letter: string;
};

/** What there is to do around `at`: within NEAR_M, nearest first, NEAR_MAX at most. A
 * camera almost empty is to complete; else a public camera with no sighting on site (no
 * `vm` month, no on-site bit `os`) is to verify; a camera verified gone (`gm`) or hidden
 * (`skip`, the living layer's removals) is left out, and one whose « toujours là ? » is not put
 * (`answered`: changed or seen not long ago) is not to verify. The tiles repeat a camera across tile
 * edges: each counts once. */
export function todoNear(
  at: [number, number],
  cameras: Iterable<TileCamera>,
  skip: (id: string) => boolean = () => false,
  answered: (c: TileCamera) => boolean = () => false,
): Todo[] {
  const seen = new Set<string>();
  const out: Omit<Todo, "letter">[] = [];
  for (const c of cameras) {
    const id = String(c.props.id ?? "");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const p = c.props;
    if (p.gm || skip(id)) continue;
    const metres = metresBetween(at, c.lngLat);
    if (metres > NEAR_M) continue;
    const kind = String(p.k ?? "unknown");
    const n = surveyedCount(lineStates(kind, knownFromTile(p)));
    const unseen = p.o === "pub" && !p.vm && !p.os;
    const what = n <= ALMOST_EMPTY ? "complete" : unseen && !answered(c) ? "verify" : null;
    if (what) out.push({ id, kind, lngLat: c.lngLat, metres, what, n });
  }
  out.sort((a, b) => a.metres - b.metres || a.id.localeCompare(b.id));
  return out.slice(0, NEAR_MAX).map((x, i) => ({ ...x, letter: String.fromCharCode(65 + i) }));
}

/** Where the map opens for « autour de moi »: near `at`, never on it (1/200 of a degree, up to
 * some 300 m away), since its requests carry the middle of its view; near enough for the
 * narrowest phone to have `at` in sight at the zoom that draws the cameras. */
export const nearby = ([lon, lat]: [number, number]): [number, number] => [
  Math.round(lon * 200) / 200,
  Math.round(lat * 200) / 200,
];

/** A distance as the boards write it: « 120 m » (to 10 m), « 1,2 km » from a kilometre. */
export function distance(m: number): string {
  if (m >= 1000) return `${dec(m / 1000)} km`;
  return `${Math.max(10, Math.round(m / 10) * 10)} m`;
}

/** A word with its first letter in capitals (« demi-boule » → « Demi-boule »). */
export const capital = (s: string): string =>
  s ? s.charAt(0).toLocaleUpperCase("fr-FR") + s.slice(1) : s;
