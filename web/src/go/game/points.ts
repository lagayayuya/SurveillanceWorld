// A camera's six lines and what each is worth (rules/game.yaml `infos`, `offered`,
// `points`): pipeline/lacarte_jeu/points.py.
import { communeRarity, multiplierPct, type Tables } from "./rarity.ts";
import { type GameRules, type Info, type LineState, RULES, type Step } from "./rules.ts";

export type Known = Record<Info, boolean>;
export type Lines = Record<Info, LineState>;

/** Which informations a camera feature's properties hold as surveyed: kind certainty `kc` >
 * 0, owner `o` not unk, height certainty `hc` > 0, direction certainty `dc` > 0, a tilt class
 * `t`. The position always. */
export function knownFromTile(p: Record<string, unknown>): Known {
  return {
    position: true,
    shape: Number(p.kc ?? 0) > 0,
    owner: String(p.o ?? "unk") !== "unk",
    height: Number(p.hc ?? 0) > 0,
    direction: Number(p.dc ?? 0) > 0,
    tilt: p.t !== undefined && p.t !== null && p.t !== "",
  };
}

/** Each information's line, in the rules' order: offered for the kind's offered
 * informations (a multi-dome's direction and tilt), surveyed when `known` says so, else
 * empty. The position is surveyed on a mapped camera; on a camera being added (`isNew`) every
 * line but the offered ones is empty. */
export function lineStates(
  kind: string,
  known: Partial<Known>,
  isNew = false,
  rules: GameRules = RULES,
): Lines {
  const offered = new Set(rules.offered[kind] ?? []);
  const out = {} as Lines;
  for (const info of rules.infos)
    out[info] = offered.has(info)
      ? "offered"
      : !isNew && (info === "position" || known[info])
        ? "surveyed"
        : "empty";
  return out;
}

/** The « n » of « n / 6 relevés »: surveyed and offered lines. */
export const surveyedCount = (states: Partial<Lines>): number =>
  Object.values(states).filter((s) => s !== "empty").length;

/** `base` times the step's multiplier, rounded half up, on whole numbers. */
export const multiply = (base: number, step: Step, rules: GameRules = RULES): number =>
  Math.floor((base * multiplierPct(step, rules) + 50) / 100);

/** What surveying a line is worth: 20 on an empty line, 5 on a surveyed one, 0 on an
 * offered one, times the rarity. */
export function linePoints(state: LineState, step: Step, rules: GameRules = RULES): number {
  if (!(state in rules.points)) throw new RangeError(`unknown line state ${state}`);
  return multiply(rules.points[state], step, rules);
}

/** What « toujours là ? » answered is worth on a camera of this rarity. */
export const stillTherePoints = (step: Step, rules: GameRules = RULES): number =>
  multiply(rules.points.still_there, step, rules);

/** What one contribution earns, line by line (every line, 0 included): pipeline/lacarte_jeu/
 * points.py contribution_points. `oldKind` the camera's kind, `known` its surveyed lines
 * (`isNew`: a camera being added), `answered` the lines its sender answers, `newKind` the
 * shape it ends with. A line the new shape offers that the old did not: the empty points if
 * it was empty, else 0; an answered line: its points as the new shape asks it; else 0. */
export function contributionPoints(
  oldKind: string,
  newKind: string,
  known: Partial<Known>,
  answered: readonly Info[],
  step: Step,
  isNew = false,
  rules: GameRules = RULES,
): Record<Info, number> {
  const before = lineStates(oldKind, known, isNew, rules);
  const after = lineStates(newKind, known, isNew, rules);
  const out = {} as Record<Info, number>;
  for (const info of rules.infos) {
    const state = after[info];
    if (state === "offered" && before[info] !== "offered")
      out[info] = before[info] === "empty" ? linePoints("empty", step, rules) : 0;
    else out[info] = answered.includes(info) ? linePoints(state, step, rules) : 0;
  }
  return out;
}

/** A camera as a send finds it: its lines surveyed (those its kind offers now but another would
 * ask included), its commune, `counted` (the build holds it), the lines its sender was already
 * paid for, `isNew` (the send creates it: its first piece is its position). */
export type SendCamera = {
  kind: string;
  owner: string;
  known: Partial<Known>;
  commune: string | null;
  counted: boolean;
  paid?: readonly Info[];
  isNew?: boolean;
};
/** A contribution that says something: the line it answers, the kind or the owner it gives. */
export type SendPiece = { line: Info; kind?: string; owner?: string };
export type SendWorth = { lines: Record<Info, number>; total: number; step: Step | null };

/** What a send earns, one piece after the other as the API takes them: each at the rarity the
 * camera has just before it (pipeline/lacarte_jeu/points.py send_points, and through it the
 * API's own award). `tables` null: no rarity, every line at ×1. */
export function sendPoints(
  camera: SendCamera,
  pieces: readonly SendPiece[],
  tables: Pick<Tables, "kinds" | "pairs" | "communes"> | null,
  rules: GameRules = RULES,
): SendWorth {
  let { kind, owner, isNew = false } = camera;
  const known: Partial<Known> = { ...camera.known };
  const paid = new Set(camera.paid);
  const lines = Object.fromEntries(rules.infos.map((i) => [i, 0])) as Record<Info, number>;
  const step = (): Step | null =>
    tables && communeRarity(kind, owner, camera.commune, tables, camera.counted, rules);
  for (const piece of pieces) {
    const after = piece.kind ?? kind;
    const now = step() ?? "common";
    const split = contributionPoints(kind, after, known, [piece.line], now, isNew, rules);
    for (const info of rules.infos)
      if (split[info] && !paid.has(info)) {
        lines[info] += split[info];
        paid.add(info);
      }
    known[piece.line] = true;
    kind = after;
    owner = piece.owner ?? owner;
    isNew = false;
  }
  return { lines, total: rules.infos.reduce((sum, i) => sum + lines[i], 0), step: step() };
}

/** Every line's points as the sheet prints them, and `still_there`. */
export function sheetPoints(
  states: Lines,
  step: Step,
  rules: GameRules = RULES,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [info, state] of Object.entries(states)) out[info] = linePoints(state, step, rules);
  out.still_there = stillTherePoints(step, rules);
  return out;
}
