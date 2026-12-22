// The communes' outlines (jeu/places/<dép>-outlines.json, lacarte_jeu.outlines) read for the
// plan: a commune's rings rebuilt from the arcs it shares with its neighbours, projected in the
// plan's square, and the communes around it with their names. Pure (tests/go-plan.test.ts).
import { isArrondissement, shortPlace } from "../../arrondissements.ts";
import { type Bounds, projector, SIZE } from "./plan.ts";

/** A commune in the file: its name, its label's point, its rings (arc numbers, `~i` the arc i
 * from its end). */
type Entry = [name: string, x: number, y: number, rings: number[][]];
export type Outlines = { scale: number; arcs: number[][]; communes: Record<string, Entry> };

export type Label = { text: string; x: number; y: number; size: number };
export type Drawn = {
  bounds: Bounds;
  outline: string;
  label: Label | null;
  around: { d: string; label: Label | null }[];
};

/** The boards' sizes, in the plan's units (G-Compte: 20 and 15 in a square of 330). */
const NAME = 6.06;
const NAME_MIN = 3.4;
const NEXT = 4.55;
/** The display font's advance, its letter-spacing with it, in em. */
const ADVANCE = 0.46;
/** The communes drawn around: those that reach this square, wider than the plan's own (the
 * tilted ground runs to the column's edges). */
const NEAR: [number, number] = [-60, SIZE + 60];

/** A ring's points, lon and lat, the closing one with them. */
function ringPoints(file: Outlines, ring: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (const i of ring) {
    const steps = file.arcs[i < 0 ? ~i : i] ?? [];
    const arc: [number, number][] = [];
    let x = 0;
    let y = 0;
    for (let k = 0; k + 1 < steps.length; k += 2) {
      x += steps[k];
      y += steps[k + 1];
      arc.push([x / file.scale, y / file.scale]);
    }
    if (i < 0) arc.reverse();
    // Its first point is the last one's end.
    for (let k = out.length ? 1 : 0; k < arc.length; k++) out.push(arc[k]);
  }
  return out;
}

const boundsOf = (rings: [number, number][][]): Bounds => {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of rings)
    for (const [x, y] of r) {
      w = Math.min(w, x);
      e = Math.max(e, x);
      s = Math.min(s, y);
      n = Math.max(n, y);
    }
  return [w, s, e, n];
};

/** The name on the ground: an arrondissement by its number (« 2e »), as on the board. */
export const groundName = (code: string, name: string): string =>
  isArrondissement(code) ? shortPlace(name).replace(/^.*\s/, "") : name;

/** The commune `code` in the plan's square with what stands around it; null when the file does
 * not hold it. */
export function drawn(file: Outlines, code: string): Drawn | null {
  const own = file.communes[code];
  if (!own) return null;
  const rings = own[3].map((r) => ringPoints(file, r));
  const bounds = boundsOf(rings);
  const proj = projector(bounds);
  const path = (rs: [number, number][][]) =>
    rs
      .map((r) => {
        const pts = r.slice(0, -1).map(([x, y]) => proj(x, y));
        return pts.length < 3 ? "" : `M${pts.map((p) => p.join(",")).join("L")}Z`;
      })
      .join("");
  /** A name as large as its commune lets it, none when it would not hold. */
  const label = (c: string, e: Entry, wide: number, size: number, min: number): Label | null => {
    const text = groundName(c, e[0]);
    const fits = Math.min(size, wide / (text.length * ADVANCE));
    if (fits < min) return null;
    const [x, y] = proj(e[1] / file.scale, e[2] / file.scale);
    return { text, x, y, size: Math.round(fits * 100) / 100 };
  };
  const width = (b: Bounds) => proj(b[2], b[1])[0] - proj(b[0], b[1])[0];
  const around: Drawn["around"] = [];
  for (const [c, e] of Object.entries(file.communes)) {
    if (c === code) continue;
    const rs = e[3].map((r) => ringPoints(file, r));
    const b = boundsOf(rs);
    const [x0, y1] = proj(b[0], b[1]);
    const [x1, y0] = proj(b[2], b[3]);
    if (x1 < NEAR[0] || x0 > NEAR[1] || y1 < NEAR[0] || y0 > NEAR[1]) continue;
    around.push({ d: path(rs), label: label(c, e, width(b), NEXT, NEXT) });
  }
  return {
    bounds,
    outline: path(rings),
    label: label(code, own, width(bounds) * 0.9, NAME, NAME_MIN),
    around,
  };
}
