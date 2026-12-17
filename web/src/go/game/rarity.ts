// A camera's rarity step (rules/game.yaml `rarity`): pipeline/lacarte_jeu/rarity.py. The
// pair table and the communes' counts come from the build's jeu/tables.json.
import { type GameRules, type OwnerClass, RULES, type Step } from "./rules.ts";

export type Pairs = Record<string, Record<string, Step>>;
/** <build>/jeu/tables.json (lacarte_jeu.tables), the parts the rarity reads. */
export type Tables = {
  build_id: string;
  kinds: string[];
  pairs: Pairs;
  /** code -> [surveyed lines, lines (6 × cameras), little surveyed 0/1, cameras by kind]. */
  communes: Record<string, [number, number, number, number[]]>;
  /** A municipal arrondissement's commune (Paris, Lyon, Marseille). */
  parents: Record<string, string>;
};

export const steps = (rules: GameRules = RULES): Step[] => rules.rarity.steps.map((s) => s.step);

/** The step's multiplier in hundredths (100 to 200). */
export function multiplierPct(step: Step, rules: GameRules = RULES): number {
  const s = rules.rarity.steps.find((x) => x.step === step);
  if (!s) throw new RangeError(`unknown rarity step ${step}`);
  return s.multiplier_pct;
}

/** The owner class of a tile's `o` code (pub, pro, pri, unk); unknown when absent. */
export function ownerClassOfTile(
  code: string | null | undefined,
  rules: GameRules = RULES,
): OwnerClass {
  const codes = rules.rarity.tile_codes;
  return (Object.keys(codes) as OwnerClass[]).find((c) => codes[c] === code) ?? "unknown";
}

/** The step of a pair with `count` cameras among `total` (count × one_in >= total). */
export function frequencyStep(count: number, total: number, rules: GameRules = RULES): Step {
  const names = steps(rules);
  const oneIn = rules.rarity.one_in;
  for (let i = 0; i < oneIn.length; i++)
    if (total > 0 && count * oneIn[i] >= total) return names[i];
  return "very_rare";
}

/** A commune's gauge below the rule's fraction; a commune without a camera is little surveyed. */
export function isLittleSurveyed(
  surveyed: number,
  lines: number,
  rules: GameRules = RULES,
): boolean {
  const [num, den] = rules.rarity.little_surveyed.below;
  return lines === 0 || surveyed * den < lines * num;
}

/** The camera's step. `shapeCount`: the cameras of its kind in its commune, itself included
 * (0 or 1: it is the only one); `littleSurveyed`: its commune's flag; `pairs`: the national
 * table (a pair absent from it is très rare). */
export function rarity(
  kind: string,
  ownerClass: string,
  o: { shapeCount: number; littleSurveyed: boolean; pairs: Pairs },
  rules: GameRules = RULES,
): Step {
  const r = rules.rarity;
  if (o.shapeCount <= 1 && !r.unique_excluded_kinds.includes(kind)) return "unique";
  const names = steps(rules);
  const base = o.pairs[kind]?.[ownerClass] ?? "very_rare";
  let i = names.indexOf(base);
  if (o.littleSurveyed)
    i = Math.max(i, Math.min(i + r.little_surveyed.bump, names.indexOf(r.little_surveyed.cap)));
  return names[i];
}

/** rarity() with the commune's figures from tables.json: `commune` its code (null or absent:
 * no camera in the build, little surveyed); `counted` false for a camera the build does not
 * hold yet (an add: one more of its kind). */
export function communeRarity(
  kind: string,
  ownerClass: string,
  commune: string | null | undefined,
  tables: Pick<Tables, "kinds" | "pairs" | "communes">,
  counted = true,
  rules: GameRules = RULES,
): Step {
  const row = commune ? tables.communes[commune] : undefined;
  const k = tables.kinds.indexOf(kind);
  const count = row && k >= 0 ? row[3][k] : 0;
  return rarity(
    kind,
    ownerClass,
    {
      shapeCount: count + (counted ? 0 : 1),
      littleSurveyed: row ? Boolean(row[2]) : true,
      pairs: tables.pairs,
    },
    rules,
  );
}
