// Tiers (rules/game.yaml `tiers`), titles that open nothing: pipeline/lacarte_jeu/tiers.py.
import { type GameRules, RULES } from "./rules.ts";

export type Tier = {
  tier: string;
  points: number;
  next: { tier: string; points: number; missing: number } | null;
};

/** The tier reached with `points`, and the next. */
export function tierOf(points: number, rules: GameRules = RULES): Tier {
  const tiers = rules.tiers;
  let i = 0;
  tiers.forEach((t, j) => {
    if (j === 0 || points >= t.points) i = j;
  });
  const nxt = tiers[i + 1];
  return {
    tier: tiers[i].tier,
    points: tiers[i].points,
    next: nxt
      ? { tier: nxt.tier, points: nxt.points, missing: nxt.points - Math.max(points, 0) }
      : null,
  };
}
