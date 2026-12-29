// What the cameras film of the ways the map does not measure: a car park's aisles, a bus station's
// lanes, a private road (user decision, 2026-12-29). The tiles have none of them: left white in a
// field, they read as not filmed. Drawn as every filmed street, under the build's own, from the
// streets' first zoom on, from one small file per département and estimate
// (/data/jeu/places/<dép>-lanes.json, lacarte_jeu.lanes), asked for once it comes into view; streetless.json says where each lies. They
// count in no share nor figure. One that does not come draws nothing and says nothing: it is asked
// again as the map moves.
import { idsOf } from "../cameratable.ts";

/** places/<dép>-lanes.json, <dép>-lanes-prudent.json. */
export type LanesFile = {
  build_id: string;
  scale: number;
  n: number[];
  id: (number | string)[];
  areas: string[];
  a: number[];
  /** Class, cameras (4 × its rank + its level there), then the points, each from the one before,
   * the first from the last of the piece before, in 1/scale of a degree. */
  l: [number, number[], ...number[]][];
};
/** Where a file's ways lie: west, south, east, north. */
export type Around = [number, number, number, number];
export type LaneCamera = { id: string; n: number; area: string | null };
export type Lane = {
  /** The width class (streetwidth.ts), none for the narrowest. */
  c?: string;
  /** Those that film all of it, each at its level (1 to 3). */
  cameras: { of: LaneCamera; lv: number }[];
  line: [number, number][];
};
/** lacarte_jeu.lanes CLASSES. */
const CLASSES = ["other", "minor", "minor_service", "major", "link", "highway"];

export function lanesOf(f: LanesFile): Lane[] {
  let n = 0;
  const cameras = idsOf(f.id).map((id, i) => {
    n += f.n[i];
    return { id, n, area: f.areas[f.a[i]] ?? null };
  });
  let [x, y] = [0, 0];
  return f.l.map(([c, who, ...moves]) => {
    const line: [number, number][] = [];
    for (let k = 0; k + 1 < moves.length; k += 2) {
      x += moves[k];
      y += moves[k + 1];
      line.push([x / f.scale, y / f.scale]);
    }
    const films = who.map((w) => ({ of: cameras[Math.floor(w / 4)], lv: w % 4 }));
    return { ...(c ? { c: CLASSES[c] } : {}), cameras: films, line };
  });
}

/** The départements whose ways may be in view. */
export const lanesIn = (all: Record<string, Around>, view: Around): string[] =>
  Object.keys(all).filter((dep) => {
    const [w, s, e, n] = all[dep];
    return w <= view[2] && e >= view[0] && s <= view[3] && n >= view[1];
  });
