// The account page's pure parts (tests/go-compte.test.ts): what GET /api/me/dashboard answers,
// the figures' and months' words, the tier's bar, the pseudonym's big title. No DOM, no
// request, no catalogue of words: compte.ts draws them.

// --- the API's answer (pipeline/lacarte/api/game.py, GET /api/me/dashboard) ---------------

export type Tier = {
  tier: string;
  points: number;
  rights: string[];
  next: { tier: string; points: number; rights: string[]; missing: number } | null;
};
export type Family = { level: number; count: number; next: number | null };
export type Pending = {
  uuid: string;
  camera: string;
  name: string | null;
  /** The change's kind (an add, a shape…), the camera's line it changed, its points by line. */
  kind?: string;
  line?: string | null;
  lines?: Record<string, number>;
  points: number;
  published_on: string | null;
  counts_on: string | null;
  waits: string | null;
};
/** A camera of the inventory (game.py inventory): never an address. */
export type InvCamera = {
  camera: string;
  name: string | null;
  kind: string;
  rarity: string | null;
  commune: { code: string; name: string; town: string; town_name: string } | null;
  surveyed: { n: number; of: number };
  created: boolean;
  /** The camera's point [lon, lat] (the commune's plan): on the account's own page, and on a
   * public profile whose account chose so having been told. */
  at?: [number, number];
  /** The day she added it, or first changed it (YYYY-MM-DD): on the account's own page alone. */
  added?: string;
};
export type Which = "all" | "created" | "modified";
export type Inventory = {
  counts: Record<Which, number>;
  which: Which;
  offset: number;
  limit: number;
  cameras: InvCamera[];
};
export type Dashboard = {
  pseudonym: string;
  since: string | null;
  points: { total: number; month: number; legacy: number; pending: number };
  /** The changes of the old queue the team has yet to read. */
  reviewing?: number;
  rank: { month: number | null; all: number | null; period: string; listed: boolean };
  tier: Tier;
  cameras: number;
  communes: { code: string; name: string; cameras: number }[];
  /** Paris, Lyon and Marseille whole, not by arrondissement. */
  towns: { code: string; name: string; cameras: number }[];
  pending: Pending[];
  badges: { earned: number; of: number; families: Record<string, Family>; shapes: string[] };
  inventory?: Inventory;
};

/** The inventory's page: the API's largest (game.py PAGE_MAX), the last added first. */
export const INV_LIMIT = 100;
export const WHICH: Which[] = ["all", "created", "modified"];

export const month = (ym: string | null, style: "long" | "short"): string => {
  const m = /^(\d{4})-(\d{2})/.exec(ym ?? "");
  if (!m) return "";
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 15));
  return new Intl.DateTimeFormat("fr-FR", {
    month: style,
    ...(style === "long" ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(d);
};
export const day = (iso: string | null): string => {
  if (!iso) return "";
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(d);
};
/** The same, with its year once the day and the month alone could be this year's too. */
export function dayAdded(iso: string, now: Date = new Date()): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  const old = now.getTime() - d.getTime() > 330 * 86_400_000;
  return old ? `${day(iso)} ${d.getUTCFullYear()}` : day(iso);
}
export { int as n } from "../numbers.ts";

/** What the next tier opens, in words (a key of fr.json): its first right, or its own name when it
 * has none of its own (the last one). */
export const nextKey = (next: { tier: string; rights: string[] }): string =>
  next.rights.length ? `go.rights.${next.rights[0]}` : `go.tiers.${next.tier}`;

/** The tier's bar: the share of the way from this tier to the next one done, and the
 * pending points' share after it (hatched), both in % of the way; at the top tier, of them all. */
export function tierBar(
  total: number,
  pending: number,
  tier: Tier,
): { done: number; wait: number } {
  if (!tier.next) {
    const counted = pending > 0 ? Math.round((100 * total) / (total + pending)) : 100;
    return { done: counted, wait: 100 - counted };
  }
  const span = Math.max(1, tier.next.points - tier.points);
  const done = Math.min(100, Math.max(0, ((total - tier.points) / span) * 100));
  const wait = Math.min(100 - done, Math.max(0, (pending / span) * 100));
  return { done: Math.round(done), wait: Math.round(wait) };
}

/** The pseudonym drawn big (the boards' pixel title with its hatched shadow): its box. */
let titles = 0;
export function bigName(pseudonym: string, scale = 1) {
  titles += 1;
  const text = pseudonym.toUpperCase();
  const w = Math.round((text.length * 49.65 + 9.4) * 10) / 10;
  const pid = `go-pt${titles}`;
  const px = (v: number) => Math.round(v * scale * 10) / 10;
  return { text, w: px(w), h: px(122.2), box: `0 0 ${w} 122.2`, pid, fill: `url(#${pid})` };
}
