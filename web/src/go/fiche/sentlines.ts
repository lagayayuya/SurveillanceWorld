// The lines of a send in the after-send box (aftersend.ts), from the API's answers.
import { RULES } from "../game/rules.ts";

/** `offered`: a line the shape sent answers by itself (paid with it, no answer of hers). */
export type SentLine = { info: string; value: string; points: number; offered?: boolean };
/** POST /api/contributions `game` (pipeline/lacarte/api/game.py sent_answer). */
export type Game = {
  points: number;
  lines: Record<string, number>;
  pending: boolean;
  camera?: { name: string | null };
  account?: { points: number; pending: number };
};

const ORDER: readonly string[] = RULES.infos;

/** The line a piece answers; null for « je ne sais pas », which says nothing. */
const LINE_OF: Record<string, string> = {
  add: "position",
  move: "position",
  shape: "shape",
  operator: "owner",
  height: "height",
  direction: "direction",
  tilt: "tilt",
};
/** What a contribution says of itself. */
export type Piece = { kind?: string; answer?: string } | null | undefined;
const lineOf = (body: Piece): string | null =>
  body?.answer === "unknown" || body?.answer === "not_visible"
    ? null
    : (LINE_OF[body?.kind ?? ""] ?? null);

/** The lines of a send from its answers: each piece's points by line, summed, in the order of the
 * sheet (« toujours là ? », no line of it, last); a line sent that earns nothing (one's own answer
 * corrected) is there too, without a figure. */
export function linesOf(
  games: Game[],
  values: Record<string, string>,
  bodies: Piece[] = [],
): SentLine[] {
  const sum = new Map<string, number>();
  for (const body of bodies) {
    const line = lineOf(body);
    if (line) sum.set(line, 0);
  }
  for (const g of games)
    for (const [line, p] of Object.entries(g.lines ?? {})) sum.set(line, (sum.get(line) ?? 0) + p);
  const rank = (i: string) => (ORDER.includes(i) ? ORDER.indexOf(i) : ORDER.length);
  return [...sum]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([info, points]) => ({ info, value: values[info] ?? "", points }));
}
