// The search's pure part (tests/go-recherche.test.ts).

/** The API's match, [start, end) in the name; null or absent: none. */
export type Match = [number, number] | null;

/** The name cut around its match, so that the match is drawn apart (the board's <u>). */
export function cut(name: string, m: Match | undefined): [string, string, string] {
  if (!m || m[0] < 0 || m[1] > name.length || m[0] >= m[1]) return [name, "", ""];
  return [name.slice(0, m[0]), name.slice(m[0], m[1]), name.slice(m[1])];
}

/** The row chosen after ↑ (-1) or ↓ (+1) among n, round the ends. */
export const step = (active: number, by: number, n: number): number =>
  n ? (active + by + n) % n : 0;
