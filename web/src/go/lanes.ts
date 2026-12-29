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
  /** Level, class, cameras, then the points: from the piece's before, then each from the
   * one before, in 1/scale of a degree. */
  l: [number, number, number[], ...number[]][];
};
/** Where a file's ways lie: west, south, east, north. */
export type Around = [number, number, number, number];
export type LaneCamera = { id: string; n: number; area: string | null };
export type Lane = {
  lv: number;
  /** The width class (streetwidth.ts), none for the narrowest. */
  c?: string;
  cameras: LaneCamera[];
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
  return f.l.map(([lv, c, who, ...moves]) => {
    x += moves[0];
    y += moves[1];
    let [px, py] = [x, y];
    const line: [number, number][] = [[px / f.scale, py / f.scale]];
    for (let k = 2; k + 1 < moves.length; k += 2) {
      px += moves[k];
      py += moves[k + 1];
      line.push([px / f.scale, py / f.scale]);
    }
    return { lv, ...(c ? { c: CLASSES[c] } : {}), cameras: who.map((i) => cameras[i]), line };
  });
}

/** The départements whose ways may be in view. */
export const lanesIn = (all: Record<string, Around>, view: Around): string[] =>
  Object.keys(all).filter((dep) => {
    const [w, s, e, n] = all[dep];
    return w <= view[2] && e >= view[0] && s <= view[3] && n >= view[1];
  });
