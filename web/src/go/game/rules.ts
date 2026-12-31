// Surveillance Go's values in the browser: rules/game.yaml and rules/names.yaml as
// rules.json (written by `lacarte-jeu rules-json`; tests/test_game_rules.py keeps it equal
// to the YAML). Pure: no DOM. The same functions as pipeline/lacarte_jeu, proven equal on
// tests/fixtures/game-cases.json (tests/game.test.ts).
import data from "./rules.json" with { type: "json" };

export type Info = "position" | "shape" | "owner" | "height" | "direction" | "tilt";
export type LineState = "empty" | "surveyed" | "offered";
export type Step = "common" | "uncommon" | "rare" | "very_rare" | "unique";
export type OwnerClass = "public" | "private_outdoor" | "private_indoor" | "unknown";
export type Reason = "link" | "number" | "characters" | "too_short" | "too_long" | "word";
export type Range = [number, number];

export type GameRules = {
  infos: Info[];
  offered: Record<string, Info[]>;
  points: { empty: number; surveyed: number; offered: number; still_there: number };
  /** « Toujours là ? » is not put so many days after a camera was changed or seen. */
  asked_again: { days: number };
  tiers: { tier: string; points: number }[];
  rarity: {
    kinds: string[];
    owner_classes: OwnerClass[];
    tile_codes: Record<OwnerClass, string>;
    /** « Qui filme ? »'s answers and the owner class each gives (rules/questions.yaml). */
    owner_answers: Record<string, OwnerClass>;
    steps: { step: Step; multiplier_pct: number }[];
    one_in: number[];
    little_surveyed: { below: [number, number]; bump: number; cap: Step };
    unique_excluded_kinds: string[];
  };
  badges: { family: string; counter: string; thresholds: number[] }[];
  cameraphile_shapes: string[];
  names: {
    /** Three by kind. */
    creatures: Record<string, { word: string; gender: "m" | "f" }[]>;
    adjectives: [string, string][];
    min_signs: number;
    max_signs: number;
    letters: Range[];
    others: string[];
    whitespace: Range[];
    /** Insults, folded when compared; those a hyphen may tie to another word. */
    refused_words: string[];
    refused_alone: string[];
    first_names: string[];
    civilities: string[];
    particles: string[];
    particles_not_after: string[];
  };
};

// JSON arrays type as arrays, not tuples: the shape is the Python side's (rules.py
// check_game, check_names), tested against this file.
/** `pending` is no rule any more (2026-12-31): the camera's sheet alone still reads it. */
export const RULES = { ...data, pending: { days: 7 } } as unknown as GameRules & {
  pending: { days: number };
};
