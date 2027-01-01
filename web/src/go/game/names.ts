// A camera's drawn name and the check of a hand-written one (rules/names.yaml, board
// « Noms »): pipeline/lacarte_jeu/names.py, to the character. The draw is names.yaml `draw`.
import { type GameRules, type Range, type Reason, RULES } from "./rules.ts";

const LINK = /:\/\/|www\.|@|[a-z0-9]\.[a-z]{2}/;
const DIGIT = /[0-9]/;
const encoder = new TextEncoder();

/** FNV-1a on 32 bits of `bytes`, unsigned. */
export function fnv1a32(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h >>> 0;
}

/** MurmurHash3's finaliser: spreads FNV's weak low bits before a modulo. */
export function fmix32(x: number): number {
  let h = x >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export const mix = (text: string): number => fmix32(fnv1a32(encoder.encode(text)));

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** The adjective of draw `n` (0: the default name) among `count`:
 * `count` consecutive draws never repeat one. */
export function adjectiveIndex(
  cameraId: string,
  n = 0,
  count = RULES.names.adjectives.length,
): number {
  if (!Number.isInteger(n) || n < 0) throw new RangeError("n >= 0");
  const start = mix(`adjective:${cameraId}`) % count;
  if (count === 1) return 0;
  let step = 1 + (mix(`step:${cameraId}`) % (count - 1));
  while (gcd(step, count) !== 1) step = (step % (count - 1)) + 1;
  return (start + (n % count) * step) % count;
}

/** Each part of each word, after a space or a hyphen, with a capital first letter. */
export function capitalised(text: string): string {
  const chars = [...text];
  return chars
    .map((ch, i) =>
      i === 0 || chars[i - 1] === " " || chars[i - 1] === "-" ? ch.toUpperCase() : ch,
    )
    .join("");
}

export type CameraName = { creature: string; adjective: string; text: string };

/** The name drawn for a camera (`n` > 0: another adjective, the same creature). An unknown kind
 * takes the unknown shape's creatures. */
export function cameraName(
  cameraId: string,
  kind: string,
  n = 0,
  rules: GameRules = RULES,
): CameraName {
  const r = rules.names;
  const three = r.creatures[kind] ?? r.creatures.unknown;
  const creature = three[mix(`creature:${cameraId}`) % three.length];
  const forms = r.adjectives[adjectiveIndex(cameraId, n, r.adjectives.length)];
  const adjective = forms[creature.gender === "m" ? 0 : 1];
  return { creature: creature.word, adjective, text: capitalised(`${creature.word} ${adjective}`) };
}

const inRanges = (cp: number, ranges: Range[]) => ranges.some(([lo, hi]) => lo <= cp && cp <= hi);

/** NFC, every run of white space (rules/names.yaml `whitespace`) one space, trimmed. */
export function normalised(text: string, rules: GameRules = RULES): string {
  const out: string[] = [];
  for (const ch of text.normalize("NFC")) {
    if (inRanges(ch.codePointAt(0) ?? 0, rules.names.whitespace)) {
      if (out.length && out[out.length - 1] !== " ") out.push(" ");
    } else out.push(ch);
  }
  let s = out.join("");
  while (s.startsWith(" ")) s = s.slice(1);
  while (s.endsWith(" ")) s = s.slice(0, -1);
  return s;
}

/** Lower case without accents (NFD, combining marks U+0300–U+036F removed), ’ as ', œ and æ
 * as two letters. */
export const fold = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replaceAll("’", "'")
    .replaceAll("œ", "oe")
    .replaceAll("æ", "ae");

export type NameCheck = {
  ok: boolean;
  /** One of the closed reasons when not ok. */
  reason: Reason | null;
  /** The normalised text: what is stored when ok. */
  name: string;
  /** An alert for the team page, never a refusal. */
  maybePerson: boolean;
};

let firstNames: { of: GameRules; set: Set<string> } | null = null;
/** The first names, folded, once: the filters ask for every operator of the build. */
function firstOf(rules: GameRules): Set<string> {
  if (firstNames?.of !== rules)
    firstNames = { of: rules, set: new Set(rules.names.first_names.map(fold)) };
  return firstNames.set;
}

/** A word of the name, whole and folded (« Jean-Michel » is one word), among the first names
 * (rules/names.yaml): perhaps a person's. */
export function maybePerson(text: string, rules: GameRules = RULES): boolean {
  const first = firstOf(rules);
  return fold(normalised(text, rules))
    .split(" ")
    .some((w) => w !== "" && first.has(w));
}

let refusedWords: { of: GameRules; anywhere: Set<string>; alone: Set<string> } | null = null;

/** A whole word of the name, folded, among the insults (rules/names.yaml `refused_words`):
 * between spaces, hyphens and apostrophes; one of `alone` only when no hyphen ties it to another. */
export function saysARefusedWord(text: string, rules: GameRules = RULES): boolean {
  if (refusedWords?.of !== rules) {
    const { refused_words, refused_alone } = rules.names;
    refusedWords = {
      of: rules,
      anywhere: new Set(refused_words.map(fold)),
      alone: new Set(refused_alone.map(fold)),
    };
  }
  const { anywhere, alone } = refusedWords;
  return fold(normalised(text, rules))
    .split(/[ ']/)
    .some((w) => alone.has(w) || w.split("-").some((part) => anywhere.has(part)));
}

/** An operator that reads as a private person (rules/names.yaml operator_persons): a civility
 * first, two words or more, all first names, a first name then a particle (« X de Family »), or
 * two people of one family (« X et first name Family »). The site never shows it. */
export function personOperator(name: string, rules: GameRules = RULES): boolean {
  const words = fold(normalised(name, rules))
    .split(" ")
    .filter((w) => w !== "");
  const first = firstOf(rules);
  const { civilities, particles, particles_not_after } = rules.names;
  return (
    words.length > 1 &&
    (civilities.includes(words[0]) ||
      words.every((w) => first.has(w)) ||
      (words.length > 2 &&
        first.has(words[0]) &&
        !particles_not_after.includes(words[0]) &&
        particles.includes(words[1])) ||
      (words.length > 3 && words[1] === "et" && first.has(words[2])))
  );
}

/** A hand-written name (« 3 à 24 signes : ni lien, ni numéro, ni nom de personne »): the
 * first failing check of link, number, characters (a sign outside the letters and the
 * others), too_short, too_long, characters (no letter at all), word (an insult). */
export function checkName(text: string, rules: GameRules = RULES): NameCheck {
  const v = rules.names;
  const name = normalised(text, rules);
  const chars = [...name];
  const letters = chars.map((ch) => inRanges(ch.codePointAt(0) ?? 0, v.letters));
  let reason: Reason | null = null;
  if (LINK.test(name.toLowerCase())) reason = "link";
  else if (DIGIT.test(name)) reason = "number";
  else if (chars.some((ch, i) => !letters[i] && !v.others.includes(ch))) reason = "characters";
  else if (chars.length < v.min_signs) reason = "too_short";
  else if (chars.length > v.max_signs) reason = "too_long";
  else if (!letters.some((l) => l)) reason = "characters";
  else if (saysARefusedWord(name, rules)) reason = "word";
  return { ok: reason === null, reason, name, maybePerson: maybePerson(name, rules) };
}
