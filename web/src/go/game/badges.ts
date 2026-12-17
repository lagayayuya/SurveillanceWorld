// Badges: seven families, three levels (rules/game.yaml `badges`, board « Badges »):
// pipeline/lacarte_jeu/badges.py. The API counts each family's counter per account.
import { type GameRules, RULES } from "./rules.ts";

export type Badge = { level: number; count: number; next: number | null };

/** The counters the API provides, one per family, in the board's order. */
export const counters = (rules: GameRules = RULES): string[] => rules.badges.map((b) => b.counter);

/** Per family, in the board's order: its level (0 to 3), its count (a missing counter is 0)
 * and the next threshold (null at level 3) — « 41 / 100 ». */
export function badges(
  counts: Record<string, number | undefined>,
  rules: GameRules = RULES,
): Record<string, Badge> {
  const out: Record<string, Badge> = {};
  for (const b of rules.badges) {
    const n = Math.max(Math.trunc(Number(counts[b.counter] ?? 0)) || 0, 0);
    const level = b.thresholds.filter((t) => n >= t).length;
    out[b.family] = {
      level,
      count: n,
      next: level < b.thresholds.length ? b.thresholds[level] : null,
    };
  }
  return out;
}

/** How many families have at least level 1 (« badges · 6 sur 7 »). */
export const earned = (
  counts: Record<string, number | undefined>,
  rules: GameRules = RULES,
): number => Object.values(badges(counts, rules)).filter((b) => b.level > 0).length;
