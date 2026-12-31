// « Modifier » inside the camera's sheet (G-Modifier, G-Modif-proprio, G-Modif-inclinaison,
// G-Modif-multi): the draft of one camera's changes, pure (tests/go-modifier.test.ts). The same
// answers make the same contributions as the old editor's send (since removed; frozen in
// tests/go-modifier.test.ts): one piece per changed line, sharing a « Modifier » send's batch. The lines
// each field answers, its choices (the rules' values, « je ne sais pas » first), the count (what
// it is worth: worth.ts). The caller gives the day, on_site, the build and the uuids: no DOM, no clock here.

import type { OperatorClass } from "../../participate/camera.ts";
import {
  editorParts,
  type Listed,
  proposedProblem,
  type Questions,
} from "../../participate/questions.ts";
import type { Contribution } from "../../participate/queue.ts";
import type { Height, Shape, Tilt } from "../../participate/shapes.ts";
import type { Info } from "../game/rules.ts";
import { RULES } from "../game/rules.ts";

export type Unknown = "unknown";
/** The editor's lines; "mount" is the height's, "count" « Multi-boules »' number of domes. */
export type Field = "shape" | "count" | "direction" | "mount" | "tilt" | "operator";
/** What a choice answers. */
export type Part = "shape" | "count" | "direction" | "height" | "tilt" | "operator";
export type Moved = {
  /** The requested point (the server places it again on receipt). */
  lon: number;
  lat: number;
  /** Where the camera goes: the server's position at rest, else the phone's. */
  at: [number, number];
  m: number;
};
export type Changes = {
  move?: Moved;
  shape?: Shape | Unknown;
  domes?: number | Unknown;
  direction?: number | "not_visible";
  height?: Height | Unknown;
  tilt?: Tilt | Unknown;
  /** `name`: a listed name (its class the answer); `proposed`: a name not listed. */
  operator?: { answer: OperatorClass | Unknown; name?: string; proposed?: string };
};
/** The camera as the draft reads it: its id, where it is, its tiles' properties (`k`, `kc`,
 * `d`, `dc`, `o`, `ok`, `hc`, `hk`, `t`, `dn`), the OSM operator's name. */
export type DraftCamera = {
  id: string;
  lngLat: [number, number];
  props: Record<string, unknown>;
  opName?: string;
};
/** A draft put away: its answers, and the lines « je ne sais pas » was said of. */
export type Kept = { changes: Changes; dunno: Part[] };
/** What every piece of one send shares (the old editor's `base`, the camera's id aside). */
export type Base = { build_id: string; day: string; on_site: boolean | null };

/** The lines of the sheet and the fields each one opens, in this order. */
export const LINE_FIELDS: Record<Info, Field[]> = {
  position: [],
  shape: ["shape", "count"],
  owner: ["operator"],
  height: ["mount"],
  direction: ["direction"],
  tilt: ["tilt"],
};
/** The lines answered inside the sheet; the position and the direction are drawn on the map. */
export const IN_SHEET: readonly Info[] = ["shape", "owner", "height", "tilt"];
/** The field a part answers. */
export const fieldOf = (part: Part): Field => (part === "height" ? "mount" : part);
const PART_OF: Record<Field, Part> = {
  shape: "shape",
  count: "count",
  direction: "direction",
  mount: "height",
  tilt: "tilt",
  operator: "operator",
};
export const partOf = (f: Field): Part => PART_OF[f];

/** The field is asked for a camera of this kind. */
export function opensFor(q: Questions, kind: string, f: Field): boolean {
  if (f === "direction") return q.direction_kinds.includes(kind);
  if (f === "mount") return editorParts(q, kind).height;
  if (f === "tilt") return editorParts(q, kind).tilt;
  if (f === "count") return kind === "multidome";
  return true;
}
/** The sheet's line can be answered for a camera of this kind (its pencil). */
export const asks = (q: Questions, kind: string, info: Info): boolean =>
  info === "position" || LINE_FIELDS[info].some((f) => opensFor(q, kind, f));

/** The shape answers offered, in the boards' order, those the build names (rules/questions.yaml
 * shape.kinds, in meta.json: tiles made before questions@7 name no `lapi`). */
const SHAPES: Shape[] = ["bullet", "dome", "ptz", "multidome", "multi", "lapi"];
const OPERATORS: (OperatorClass | Unknown)[] = ["unknown", "public", "business", "household"];
/** The numbers of domes offered when the build gives none (rules/questions.yaml dome_count). */
const DOMES = { min: 2, max: 6 };
/** A shape answer's camera kind -> the shape it is drawn as. */
const SHAPE_OF_KIND: Record<string, Shape> = {
  dome: "dome",
  fixed: "bullet",
  ptz: "ptz",
  multidome: "multidome",
  panorama: "multi",
  alpr: "lapi",
};
/** The camera's operator in the tiles (`o`, then `ok` for a private one) -> its choice. */
const OPERATOR_OF: Record<string, OperatorClass> = { pub: "public", h: "household", b: "business" };
/** A tile built before migration 017 may still say `pole`, now `first`. */
const heightClass = (hk: string) => (hk === "pole" ? "first" : hk);
const known = <T>(v: T | Unknown | undefined): T | undefined => (v === "unknown" ? undefined : v);
/** What a shape may not ask, and the field that asks it. */
const ASIDE = [
  ["direction", "direction"],
  ["height", "mount"],
  ["tilt", "tilt"],
  ["domes", "count"],
] as const;
const CHANGED: Record<Field, (keyof Changes)[]> = {
  shape: ["shape"],
  count: ["domes"],
  direction: ["direction"],
  mount: ["height"],
  tilt: ["tilt"],
  operator: ["operator"],
};

/** A refused send's answers as a draft holds them (« reprendre »); `m`: how far its move takes
 * the camera. */
export function changesOf(bodies: Contribution[], m: (at: [number, number]) => number): Changes {
  const c: Changes = {};
  for (const b of bodies) {
    if (b.kind === "move" && b.lon !== undefined && b.lat !== undefined) {
      const at: [number, number] = [b.lon, b.lat];
      c.move = { lon: b.lon, lat: b.lat, at, m: m(at) };
    } else if (b.kind === "shape") {
      c.shape = b.answer as Shape | Unknown;
      if (b.dome_count !== undefined) c.domes = b.dome_count;
    } else if (b.kind === "direction") c.direction = b.direction ?? "not_visible";
    else if (b.kind === "height") c.height = b.answer as Height | Unknown;
    else if (b.kind === "tilt") c.tilt = b.answer as Tilt | Unknown;
    else if (b.kind === "operator")
      c.operator = {
        answer: b.answer as OperatorClass | Unknown,
        ...(b.operator_name ? { name: b.operator_name } : {}),
        ...(b.operator_proposed ? { proposed: b.operator_proposed } : {}),
      };
  }
  return c;
}

export class Draft {
  changes: Changes = {};
  /** « Je ne sais pas » said on a line (shown pressed, sent nothing in « Modifier »). */
  private dunno = new Set<Part>();
  /** Answers the shape in hand does not ask (setShape). */
  private aside: Changes = {};

  /** `adding`: an add's uuid (its answers are kept, « je ne sais pas » included), or null
   * for « Modifier » on a mapped camera. */
  cam: DraftCamera;
  /** What was sent before and the map does not show yet (it waits on the device, or is on its
   * way): the camera is drawn with it, the draft's own answers over it; never sent again. */
  waits: Changes = {};
  readonly q: Questions;
  readonly adding: string | null;
  constructor(cam: DraftCamera, q: Questions, adding: string | null = null) {
    this.cam = cam;
    this.q = q;
    this.adding = adding;
  }

  /** The same draft, apart: what one adds to it is not kept. */
  copy(): Draft {
    const d = new Draft({ ...this.cam }, this.q, this.adding);
    d.take(this.kept());
    d.waits = this.waits;
    return d;
  }

  // --- what the camera is, and what the send makes it -----------------------------------

  kindNow(): string {
    const shape = known(this.changes.shape);
    return shape ? this.q.shape_kinds[shape] : this.kindBefore();
  }

  /** What the camera is without the draft (what waits included). */
  private kindBefore(): string {
    const shape = known(this.waits.shape);
    return shape ? this.q.shape_kinds[shape] : String(this.cam.props.k ?? "unknown");
  }

  /** What the map draws the camera with. */
  drawn(): Changes {
    return { ...this.waits, ...this.changes };
  }

  /** The field can be answered for the kind the send makes. */
  opens(f: Field): boolean {
    return opensFor(this.q, this.kindNow(), f);
  }

  /** A line's fields offered now (none: the kind does not ask it). */
  fields(info: Info): Field[] {
    return LINE_FIELDS[info].filter((f) => this.opens(f));
  }

  /** Where the camera is for the send (on_site): where a move takes it, else where it is. */
  origin(): [number, number] {
    return this.drawn().move?.at ?? this.cam.lngLat;
  }

  // --- the choices -----------------------------------------------------------------------

  /** A field's answers, « je ne sais pas » (`unknown`) first. The direction's other answer
   * is aimed on the map (setDirection). */
  choices(f: Field): string[] {
    switch (f) {
      case "shape":
        return ["unknown", ...SHAPES.filter((s) => this.q.shape_kinds[s])];
      case "count": {
        const { min, max } = this.q.dome_count ?? DOMES;
        return ["unknown", ...Array.from({ length: max - min + 1 }, (_, i) => String(min + i))];
      }
      case "direction":
        return ["unknown"];
      case "mount":
        return ["unknown", ...Object.keys(this.q.height_m).filter((h) => h !== "pole")];
      case "tilt":
        return ["unknown", ...this.q.tilt_classes];
      default:
        return OPERATORS;
    }
  }

  /** A choice shows pressed: the answer the send holds; else « je ne sais pas » said; else,
   * in « Modifier », the camera's own value when a choice says it. Nothing said: none. */
  pressed(part: Part, a: string): boolean {
    const c = this.changes;
    const held =
      part === "direction"
        ? c.direction === undefined
          ? undefined
          : c.direction === "not_visible"
            ? "unknown"
            : null
        : part === "operator"
          ? c.operator?.answer
          : part === "count"
            ? c.domes === undefined
              ? undefined
              : String(c.domes)
            : c[part];
    if (held !== undefined) return held === a;
    if (this.dunno.has(part)) return a === "unknown";
    const own = this.adding ? undefined : this.ownChoice(part);
    return own === a;
  }

  /** « Modifier »: the camera's value as the choice that says it; null: a value no choice
   * says; undefined: none (unknown, or only assumed). */
  ownChoice(part: Part): string | null | undefined {
    const p = this.cam.props;
    switch (part) {
      case "shape": {
        const k = String(p.k ?? "unknown");
        if (k === "unknown" || Number(p.kc ?? 0) === 0) return undefined;
        return SHAPE_OF_KIND[k] ?? null;
      }
      case "count":
        return String(p.k) === "multidome" && p.dn !== undefined ? String(p.dn) : undefined;
      case "direction":
        return Number(p.d ?? -1) >= 0 ? null : undefined;
      case "height": {
        if (Number(p.hc ?? 0) === 0 && !p.hm) return undefined;
        const hk = heightClass(String(p.hk ?? ""));
        return this.choices("mount").includes(hk) && hk !== "unknown" ? hk : null;
      }
      case "tilt": {
        const tilt = String(p.t ?? "");
        if (!tilt) return undefined;
        return this.q.tilt_classes.includes(tilt) ? tilt : null;
      }
      default: {
        const o = String(p.o ?? "unk");
        if (o === "unk") return undefined;
        return OPERATOR_OF[String(p.ok ?? "")] ?? OPERATOR_OF[o] ?? null;
      }
    }
  }

  // --- answering -------------------------------------------------------------------------

  /** A choice: the answer kept (an add keeps « je ne sais pas » too; « Modifier » sends
   * nothing for it). The direction's « je ne sais pas » only (its bearing: setDirection). */
  set(part: Part, a: string): void {
    const dunno = a === "unknown";
    if (dunno && !this.adding) this.dunno.add(part);
    else this.dunno.delete(part);
    const c = this.changes;
    if (part === "shape") {
      this.setShape(dunno && !this.adding ? undefined : (a as Shape | Unknown));
    } else if (part === "count") {
      if (dunno && !this.adding) delete c.domes;
      else c.domes = dunno ? "unknown" : Number(a);
    } else if (part === "direction") {
      if (this.adding) c.direction = "not_visible";
      else delete c.direction;
    } else if (part === "operator") {
      // A listed name stays with its own class, a proposed one with Public or Commerce.
      const was = c.operator;
      const cls = a as OperatorClass | Unknown;
      if (dunno && !this.adding) delete c.operator;
      else
        c.operator = {
          answer: cls,
          ...(was?.name && was.answer === cls ? { name: was.name } : {}),
          ...(was?.proposed && (cls === "public" || cls === "business")
            ? { proposed: was.proposed }
            : {}),
        };
    } else if (dunno && !this.adding) {
      delete c[part];
    } else if (part === "height") {
      c.height = a as Height | Unknown;
    } else {
      c.tilt = a as Tilt | Unknown;
    }
  }

  /** Take back what a line's field holds (nothing changed, nothing said). */
  clear(part: Part): void {
    this.dunno.delete(part);
    const c = this.changes;
    if (part === "shape") this.setShape(undefined);
    else if (part === "count") delete c.domes;
    else delete c[part];
  }

  /** A listed name: its class with it (a second pick leaves the class only; the first press on a
   * name her typing has lit is no second pick). */
  pickName(n: Listed): void {
    const again = this.changes.operator?.name === n.name && this.typed?.name !== n.name;
    this.typed = null;
    this.dunno.delete("operator");
    this.changes.operator = again ? { answer: n.class } : { answer: n.class, name: n.name };
  }

  /** The listed name her typing picked, and what the line held before it. */
  private typed: { name: string; was: Changes["operator"]; dunno: boolean } | null = null;

  /** Its line opened again: the name her typing picked is hers, as one pressed. */
  keepTyped(): void {
    this.typed = null;
  }

  /** What is typed is a listed name whole (`n`) or none (null): picked as by a press, until the
   * typing leaves it; not over another class she has said. False: nothing changed. */
  typeName(n: Listed | null): boolean {
    const { typed } = this;
    let changed = false;
    if (typed && typed.name !== n?.name) {
      this.typed = null;
      if (this.changes.operator?.name === typed.name) {
        if (typed.was) this.changes.operator = typed.was;
        else delete this.changes.operator;
        if (typed.dunno) this.dunno.add("operator");
        changed = true;
      }
    }
    const was = this.changes.operator;
    const other = was && was.answer !== "unknown" && was.answer !== n?.class;
    if (!n || other || this.typed) return changed;
    // Hers already, typed again: nothing changes, but its next press is a first one.
    this.typed = { name: n.name, was, dunno: this.dunno.delete("operator") };
    if (was?.name === n.name) return changed;
    this.changes.operator = { answer: n.class, name: n.name };
    return true;
  }

  /** A name not listed, after « Public » or « Commerce ou entreprise » only, and only one the
   * API would take (a second pick takes it back). False: refused. */
  propose(name: string): boolean {
    const op = this.changes.operator;
    if (!op || (op.answer !== "public" && op.answer !== "business") || proposedProblem(name))
      return false;
    this.changes.operator =
      op.proposed === name ? { answer: op.answer } : { answer: op.answer, proposed: name };
    return true;
  }

  /** The direction aimed on the map (whole degrees), or « je ne la vois pas ». */
  setDirection(d: number | "not_visible" | undefined): void {
    this.dunno.delete("direction");
    if (d === undefined) delete this.changes.direction;
    else this.changes.direction = d;
  }

  /** The position moved on the map (undefined: back where it was). */
  setMove(m: Moved | undefined): void {
    if (m === undefined) delete this.changes.move;
    else this.changes.move = m;
  }

  /** A shape whose kind takes no direction, no height or no tilt sends none (they would be
   * conflicts in the build), nor a number of domes but for « Multi-boules »: put aside, they
   * come back with a shape that asks them — trying a shape takes no answer back. */
  private setShape(shape: Shape | Unknown | undefined): void {
    if (shape === undefined) delete this.changes.shape;
    else this.changes.shape = shape;
    const c = this.changes;
    for (const [key, field] of ASIDE) {
      if (!this.opens(field)) {
        if (c[key] !== undefined) Object.assign(this.aside, { [key]: c[key] });
        delete c[key];
      } else if (this.aside[key] !== undefined) {
        if (c[key] === undefined) Object.assign(c, { [key]: this.aside[key] });
        delete this.aside[key];
      }
    }
  }

  // --- kept, taken up again ------------------------------------------------------------------

  /** The draft as the device keeps it when its sheet goes (kept.ts). */
  kept(): Kept {
    return { changes: this.changes, dunno: [...this.dunno] };
  }

  /** Take up a kept draft, or a refused send's answers (changesOf). */
  take(k: Kept): void {
    this.changes = { ...k.changes };
    this.dunno = new Set(k.dunno);
  }

  /** The shape's piece: its answer, and a multi-dome's number of domes when one is given (a
   * number alone on a multi-dome is a « Multi-boules » answer). */
  shapePiece(): { answer: Shape | Unknown; dome_count?: number } | undefined {
    const c = this.changes;
    const n = typeof c.domes === "number" ? c.domes : undefined;
    const answer = c.shape ?? (n !== undefined ? "multidome" : undefined);
    if (answer === undefined) return undefined;
    return answer === "multidome" && n !== undefined ? { answer, dome_count: n } : { answer };
  }

  // --- what the send holds -----------------------------------------------------------------

  /** The pieces the send holds: one per changed kind (the shape's with its domes). */
  count(): number {
    const c = this.changes;
    return (
      (["move", "direction", "height", "tilt", "operator"] as const).filter(
        (k) => c[k] !== undefined,
      ).length + (this.shapePiece() ? 1 : 0)
    );
  }

  /** The field holds an answer. */
  changed(f: Field): boolean {
    return CHANGED[f].some((k) => this.changes[k] !== undefined);
  }

  /** The sheet's lines the send answers, in the sheet's order. */
  answered(): Info[] {
    const c = this.changes;
    const on: Record<Info, boolean> = {
      position: c.move !== undefined,
      shape: this.shapePiece() !== undefined,
      owner: c.operator !== undefined,
      height: c.height !== undefined,
      direction: c.direction !== undefined,
      tilt: c.tilt !== undefined,
    };
    return RULES.infos.filter((i) => on[i]);
  }

  /** The lines the new shape offers that the camera's did not (a multi-dome's direction and
   * tilt): the send fills them too. */
  offered(): Info[] {
    const before = new Set(RULES.offered[this.kindBefore()] ?? []);
    const after = RULES.offered[this.kindNow()] ?? [];
    return RULES.infos.filter((i) => after.includes(i) && !before.has(i));
  }

  /** The lines the send gives a value to: « je ne sais pas » answers a line and tells nothing
   * of it (no point, no segment of the gauge). */
  informed(): Info[] {
    const c = this.changes;
    const dunno: Partial<Record<Info, boolean>> = {
      shape: this.shapePiece()?.answer === "unknown",
      owner: c.operator?.answer === "unknown",
      height: c.height === "unknown",
      direction: c.direction === "not_visible",
      tilt: c.tilt === "unknown",
    };
    return this.answered().filter((i) => !dunno[i]);
  }

  /** The lines the sheet's gauge draws dashed: informed or newly offered. */
  pending(): Info[] {
    const set = new Set([...this.informed(), ...this.offered()]);
    return RULES.infos.filter((i) => set.has(i));
  }

  /** The send, as the old editor made it: a « Modifier »: every changed piece, the
   * contribution of its kind, sharing `batch`; an add: the add (its uuid the draft's), then its
   * answers on the camera it creates. In the order they leave (queue.ts keeps it): the shape and
   * the owner first, the camera's rarity follows them and the others' points with it. */
  items(
    base: Base,
    uuid: () => string = () => crypto.randomUUID(),
    batch: string = uuid(),
  ): { uuid: string; body: Contribution }[] {
    const c = this.changes;
    const shared = {
      camera: this.cam.id,
      ...base,
      ...(this.adding ? {} : { batch }),
    };
    const shape = known(c.shape);
    const aimKind = shape ? { aim_kind: this.q.shape_kinds[shape] } : {};
    const deg = typeof c.direction === "number" ? c.direction : undefined;
    const aimDirection = deg !== undefined ? { aim_direction: deg } : {};
    const height = known(c.height);
    const pieces: Partial<Contribution>[] = [];
    if (c.move && !this.adding)
      pieces.push({ kind: "move", lon: c.move.lon, lat: c.move.lat, placement: "free" });
    const shapeOf = this.shapePiece();
    if (shapeOf) pieces.push({ kind: "shape", ...(shapeOf as Partial<Contribution>) });
    if (c.operator)
      pieces.push({
        kind: "operator",
        answer: c.operator.answer,
        ...(c.operator.name
          ? { operator_name: c.operator.name }
          : c.operator.proposed
            ? { operator_proposed: c.operator.proposed }
            : {}),
      });
    if (c.direction === "not_visible") pieces.push({ kind: "direction", answer: "not_visible" });
    else if (deg !== undefined)
      pieces.push({
        kind: "direction",
        direction: deg,
        ...aimKind,
        ...(c.move && !this.adding ? { from_lon: c.move.at[0], from_lat: c.move.at[1] } : {}),
      });
    if (c.height) pieces.push({ kind: "height", answer: c.height, ...aimKind, ...aimDirection });
    if (c.tilt)
      pieces.push({
        kind: "tilt",
        answer: c.tilt,
        ...aimKind,
        ...aimDirection,
        ...(height ? { aim_height: height } : {}),
      });
    const items = pieces.map((body) => ({
      uuid: uuid(),
      body: { ...shared, ...body } as Contribution,
    }));
    if (this.adding && c.move) {
      const { camera: _, ...rest } = shared;
      items.unshift({
        uuid: this.adding,
        body: {
          ...rest,
          kind: "add",
          lon: c.move.lon,
          lat: c.move.lat,
          placement: "free",
        } as Contribution,
      });
    }
    return items;
  }

  /** The bodies alone (items). */
  contributions(base: Base, batch = "batch"): Contribution[] {
    let n = 0;
    return this.items(base, () => `piece-${++n}`, batch).map((i) => i.body);
  }
}
