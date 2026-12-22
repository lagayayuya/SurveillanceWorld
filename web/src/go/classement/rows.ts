// The leaderboard's rows without DOM (tests/go-classement.test.ts): GET /api/classement's
// answer (pipeline/lacarte/api/game.py classement) as the table shows it.

export type Place = { code: string; name: string; town: string; town_name: string };
export type Row = {
  rank: number;
  pseudonym: string;
  town: Place | null;
  cameras: number;
  towns: number;
  points: number;
  me: boolean;
};
export type Board = {
  period: "month" | "all";
  month: string;
  area: string | null;
  total: number;
  offset: number;
  limit: number;
  rows: Row[];
  me: (Row & { listed: boolean }) | null;
};

/** The leaderboard's page (game.py TOP). */
export const PAGE = 10;

/** A commune's département: its code's first two signs, three overseas (97x). */
export const depOf = (insee: string): string =>
  insee.startsWith("97") ? insee.slice(0, 3) : insee.slice(0, 2);

/** The rows shown: the pages asked so far, then the person's own row when it is not among
 * them (the API gives it apart, to her only, even when she is not listed). */
export function shown(pages: Row[], me: Board["me"]): Row[] {
  if (!me || pages.some((r) => r.me)) return pages;
  return [...pages, { ...me, me: true }];
}

/** How many listed accounts come after the rows asked so far. */
export const remaining = (total: number, asked: number): number => Math.max(0, total - asked);

/** The area selector's choices: everywhere, then the person's main town's département and
 * the town itself (the API's `me.town`), each once (Paris is both). */
export function areaChoices(
  me: Board["me"],
  depName: (code: string) => string | null,
): { code: string; name: string | null }[] {
  const out: { code: string; name: string | null }[] = [{ code: "", name: null }];
  const town = me?.town;
  if (town) {
    const dep = depOf(town.town);
    const name = depName(dep);
    if (name !== town.town_name) out.push({ code: dep, name });
    out.push({ code: town.town, name: town.town_name });
  }
  return out;
}
