// What a draft is worth before it leaves, as the API will pay it (game/points.ts sendPoints):
// each piece at the rarity the ones sent before it leave the camera with, the lines already paid
// to its sender at nothing. The add's foot and lines read it, and « Modifier »'s: what they
// announce is what the after-send, the account and the database say. Where the camera's commune
// or the build's tables are not known, there is no figure to give, and the screen says that the
// send works it out. Pure (tests/go-worth.test.ts).
import type { Contribution } from "../../participate/queue.ts";
import type { CameraAnswer } from "../fiche/model.ts";
import {
  type Known,
  type SendCamera,
  type SendPiece,
  type SendWorth,
  sendPoints,
} from "../game/points.ts";
import type { Tables } from "../game/rarity.ts";
import { type Info, RULES, type Step } from "../game/rules.ts";
import type { Draft } from "./draft.ts";

type T = Pick<Tables, "kinds" | "pairs" | "communes">;
/** `lines`: what the send pays for a line it informs, or would for one it does not yet; `step`:
 * the rarity it leaves the camera with (null: not known). */
export type Worth = { total: number; lines: Record<Info, number>; step: Step | null };

/** The order a send's pieces leave in (draft.ts items). */
const ORDER: readonly Info[] = ["position", "shape", "owner", "direction", "height", "tilt"];
const NOTHING: readonly unknown[] = [undefined, "unknown", "not_visible", "unsure"];

/** The contributions that say something, as the points read them (`kinds`: a shape answer's
 * camera kind, the build's). */
export function piecesOf(
  bodies: readonly Contribution[],
  kinds: Record<string, string>,
): SendPiece[] {
  return bodies.flatMap((b): SendPiece[] => {
    if (b.kind === "add" || b.kind === "move") return [{ line: "position" }];
    if (b.kind === "direction") return b.direction === undefined ? [] : [{ line: "direction" }];
    if (NOTHING.includes(b.answer)) return [];
    const answer = String(b.answer);
    if (b.kind === "shape") return [{ line: "shape", kind: kinds[answer] ?? "unknown" }];
    if (b.kind === "operator")
      return [{ line: "owner", owner: RULES.rarity.owner_answers[answer] ?? "unknown" }];
    return b.kind === "height" || b.kind === "tilt" ? [{ line: b.kind }] : [];
  });
}

/** The camera as the API's answer has it for its reader. */
export function cameraOf(a: CameraAnswer): SendCamera {
  const known: Partial<Known> = {};
  for (const info of RULES.infos) {
    const l = a.lines[info];
    known[info] = (l.under ?? l.status) === "surveyed";
  }
  const owner = a.lines.owner.value;
  return {
    kind: a.kind,
    owner: typeof owner === "string" ? owner : "unknown",
    known,
    commune: a.commune?.code ?? null,
    counted: !a.added,
    paid: a.paid ?? [],
  };
}

/** The draft's worth on `camera`, after what was sent before it and has not been counted yet
 * (`sent`). */
export function worthOf(
  d: Draft,
  camera: SendCamera,
  tables: T | null,
  sent: readonly Contribution[] = [],
): Worth {
  const kinds = d.q.shape_kinds as Record<string, string>;
  const before = piecesOf(sent, kinds);
  const mine = piecesOf(d.contributions({ build_id: "", day: "", on_site: null }), kinds);
  const pay = (pieces: SendPiece[]) => sendPoints(camera, [...before, ...pieces], tables);
  const had = pay([]);
  const now = pay(mine);
  const gives = new Set(d.pending());
  const with_ = (line: Info): SendWorth => {
    const at = mine.findIndex((p) => ORDER.indexOf(p.line) > ORDER.indexOf(line));
    const pieces = [...mine];
    pieces.splice(at < 0 ? mine.length : at, 0, { line });
    return pay(pieces);
  };
  const lines = {} as Record<Info, number>;
  for (const info of RULES.infos)
    lines[info] = (gives.has(info) ? now : with_(info)).lines[info] - had.lines[info];
  return { total: now.total - had.total, lines, step: now.step };
}

/** « Modifier »'s: on the API's own amounts (`points`) when the build's tables do not say what it
 * says of the camera's rarity (not read, or another build's). */
export function changesWorth(
  d: Draft,
  answer: CameraAnswer,
  tables: T | null,
  sent: readonly Contribution[] = [],
): Worth {
  const camera = cameraOf(answer);
  const step = answer.rarity?.step ?? null;
  if (sendPoints(camera, [], tables).step === step) return worthOf(d, camera, tables, sent);
  const lines = { ...answer.points } as Record<Info, number>;
  const empty = (i: Info) => ["empty", "assumed"].includes(answer.lines[i].status);
  const after = new Set(RULES.offered[d.kindNow()] ?? []);
  let total = 0;
  for (const info of d.pending())
    if (!after.has(info) || (empty(info) && d.offered().includes(info))) total += lines[info] ?? 0;
  return { total, lines, step };
}
