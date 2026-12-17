// Tiers and their rights (rules/game.yaml `tiers`): pipeline/lacarte_jeu/tiers.py.
import { type GameRules, RULES } from "./rules.ts";

export type Tier = {
  tier: string;
  points: number;
  rights: string[];
  /** Its rights and those of the tiers below. */
  allRights: string[];
  next: { tier: string; points: number; rights: string[]; missing: number } | null;
};

/** The tier reached with `points` counted points (pending ones excluded), and the next. */
export function tierOf(points: number, rules: GameRules = RULES): Tier {
  const tiers = rules.tiers;
  let i = 0;
  tiers.forEach((t, j) => {
    if (j === 0 || points >= t.points) i = j;
  });
  const t = tiers[i];
  const nxt = tiers[i + 1];
  return {
    tier: t.tier,
    points: t.points,
    rights: [...t.rights],
    allRights: tiers.slice(0, i + 1).flatMap((u) => u.rights),
    next: nxt
      ? {
          tier: nxt.tier,
          points: nxt.points,
          rights: [...nxt.rights],
          missing: nxt.points - Math.max(points, 0),
        }
      : null,
  };
}

export const hasRight = (points: number, right: string, rules: GameRules = RULES): boolean =>
  tierOf(points, rules).allRights.includes(right);
