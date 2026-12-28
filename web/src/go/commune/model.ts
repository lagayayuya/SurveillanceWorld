// The commune's and the département's panels (G-Commune, C-Histo, G-Departement): what they
// read of the data, pure (tests/go-commune.test.ts). The figures come from three places:
// - the build's area tiles (admin.pmtiles: the share of streets filmed, `lo` the standard
//   hypothesis with a surveyed direction, `hi` the cautious one with every camera and the map's
//   colour; the owner classes' counts; the five main operators), folded over the arrondissements
//   for Paris, Lyon and Marseille;
// - the game's places file (/data/jeu/places/<dép>.json: population, per 1,000, the rank in the
//   intercommunality or among the départements);
// - the API (/api/area/cameras, /api/area/history): the cameras as they are today, the gauge's
//   six parts with them.

import { parentCommune, shortPlace } from "../../arrondissements.ts";
import { per1000 } from "../../placedata.ts";
import { ICONS, type IconPart, INFOS } from "../fiche/model.ts";
import { personOperator } from "../game/names.ts";
import type { Info } from "../game/rules.ts";
import { int } from "../numbers.ts";

/** The catalogue (i18n.ts t), given by the caller: this module reads no file (node's tests). */
export type T = (key: string, params?: Record<string, string | number>) => string;

/** The coat of arms' frame (the action's colour) and its shield, viewBox 0 0 24 30: the
 * frame is the outer path less the shield (evenodd); an absent coat of arms shows the shield
 * filled with a ground colour. */
export const BLASON_OUTER =
  "M24 0L24 21L23 21L23 23L22 23L22 24L21 24L21 25L20 25L20 26L19 26L19 27L17 27L17 28L16 28L16 29L14 29L14 30L10 30L10 29L8 29L8 28L6 28L6 27L5 27L5 26L4 26L4 25L3 25L3 24L2 24L2 23L1 23L1 20L0 20L0 0Z";
export const BLASON_SHIELD =
  "M23 1L23 20L22 20L22 22L21 22L21 23L20 23L20 24L19 24L19 25L18 25L18 26L16 26L16 27L15 27L15 28L13 28L13 29L11 29L11 28L9 28L9 27L7 27L7 26L6 26L6 25L5 25L5 24L4 24L4 23L3 23L3 22L2 22L2 19L1 19L1 1Z";

/** The six informations' shares of a place's cameras (a line surveyed or offered, as in a
 * sheet's « n / 6 »), in the gauge's order, and the share of them all, their sum: from what the
 * API counts (GET /api/area/cameras `surveyed`). `waiting`: its answer is on its way; `unknown`:
 * lost, or an API that counts no line by line; `none`: no camera there. */
export type AreaGauge = {
  state: "counted" | "waiting" | "unknown" | "none";
  parts: number[];
  share: number | null;
};
export function areaGauge(
  cams:
    | { total: number; surveyed?: { n: number; of: number; lines?: Record<string, number> } }
    | null
    | undefined,
): AreaGauge {
  const empty = (state: AreaGauge["state"]): AreaGauge => ({
    state,
    parts: INFOS.map(() => 0),
    share: null,
  });
  if (cams === undefined) return empty("waiting");
  if (cams && cams.total === 0) return empty("none");
  const lines = cams?.surveyed?.lines;
  if (!cams || !lines) return empty("unknown");
  const parts = INFOS.map((i) => (lines[i] ?? 0) / cams.total);
  const sum = INFOS.reduce((a, i) => a + (lines[i] ?? 0), 0);
  return { state: "counted", parts, share: sum / (INFOS.length * cams.total) };
}

/** A share in whole percents: what is there is seen (1 % at least), and only all of it is
 * 100 %. */
export const shownShare = (share: number): number =>
  share <= 0 ? 0 : share >= 1 ? 100 : Math.min(99, Math.max(1, Math.round(share * 100)));

/** The six icons of the area's gauge: the sheet's lines' (fiche/model.ts), without what says
 * « not read » (the « ? »); the direction's is the board's, a bearing drawn. */
export function areaIcons(): { line: Info; parts: IconPart[] }[] {
  return INFOS.map((line) => ({
    line,
    parts: [
      ...ICONS[line].filter((p) => p.text === undefined),
      ...(line === "direction" ? [{ path: "M20 20L31 23L23 31z", cls: "fl" }] : []),
    ],
  }));
}

const decFmt = new Intl.NumberFormat("fr-FR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export { int };
/** « 4,3 ». */
export const dec1 = (x: number): string => decFmt.format(x);

/** The day as the boards write it: « 14 nov. » (this year), « 14 nov. 2025 » otherwise. */
export function shortDay(iso: string, today: Date = new Date()): string {
  const [y, m, d] = iso.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", timeZone: "UTC" };
  if (y !== today.getUTCFullYear()) opts.year = "numeric";
  return new Intl.DateTimeFormat("fr-FR", opts).format(day);
}
/** A month: « oct. 2026 ». */
export function shortMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("fr-FR", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 15)));
}

// --- the area tiles ------------------------------------------------------------------------

/** An area's tile properties (pipeline: tiles.py _area_features). */
export type AreaTile = Record<string, string | number | null | undefined>;

const num = (p: AreaTile, k: string): number => {
  const v = Number(p[k] ?? 0);
  return Number.isFinite(v) ? v : 0;
};

const SUMMED = ["n", "n_pub", "n_pro", "n_pri", "n_unk", "road_km"];
const SHARES = ["lo", "hi", "lo_pub", "hi_pub"];

/** One area from its pieces (a city's arrondissements; one tile cut in several features):
 * counts summed, each piece once (by its code), shares weighted by the pieces' road length,
 * the operators' counts summed and the five largest kept. */
export function foldTiles(pieces: AreaTile[], code: string, name: string): AreaTile | null {
  const byCode = new Map<string, AreaTile>();
  for (const p of pieces) byCode.set(String(p.c), p);
  const parts = [...byCode.values()];
  if (!parts.length) return null;
  if (parts.length === 1 && String(parts[0].c) === code) return parts[0];
  const out: AreaTile = { c: code, nm: name, d: parts[0].d, dn: parts[0].dn };
  for (const k of SUMMED) out[k] = parts.reduce((s, p) => s + num(p, k), 0);
  const road = num(out, "road_km");
  for (const k of SHARES)
    out[k] = road > 0 ? parts.reduce((s, p) => s + num(p, k) * num(p, "road_km"), 0) / road : 0;
  const ops = new Map<string, number>();
  for (const p of parts) for (const [n, c] of readOps(p)) ops.set(n, (ops.get(n) ?? 0) + c);
  const top = [...ops].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
  out.ops = top.length ? JSON.stringify(top) : undefined;
  return out;
}

/** The tile's main operators, [name, count] largest first, without a private person's name. */
export function readOps(p: AreaTile): [string, number][] {
  if (!p.ops) return [];
  try {
    const v = JSON.parse(String(p.ops));
    return Array.isArray(v)
      ? v.filter((x) => Array.isArray(x) && x.length === 2 && !personOperator(String(x[0])))
      : [];
  } catch {
    return [];
  }
}

/** The share of streets filmed (%), rounded down: Y, `hi`, the streets within reach of at least
 * one camera, every camera, direction ignored (the map's colour), whatever the estimate chosen:
 * `lo` counts only the cameras with a surveyed direction, the X that DECISIONS 2026-10-06 keeps
 * off the area sheets. Null without a tile. */
export function streetShare(p: AreaTile | null): number | null {
  if (!p) return null;
  return Math.max(0, Math.floor(num(p, "hi") + 1e-9));
}

/** What an area is coloured by: every camera, or the public ones alone (« publiques » and no other
 * filter). The map's colours (layers.ts) and their words (areaClass) both read it here. */
export const areaFields = (publicOnly: boolean) =>
  publicOnly ? { count: "n_pub", share: "hi_pub" } : { count: "n", share: "hi" };

/** The map's class of an area (its colour, the share against the fixed breaks): 1 to 5, 0 for an
 * area without a camera (hatched). */
export function areaClass(p: AreaTile, breaks: readonly number[], publicOnly = false): number {
  const { count, share } = areaFields(publicOnly);
  if (num(p, count) <= 0) return 0;
  const y = num(p, share);
  return Math.min(breaks.length + 1, 1 + breaks.filter((b) => y >= b).length);
}

/** What the build's figures (the share of streets, its class, the rank) still say of an area
 * counted now: `built`, they hold; `none`, the area has no camera left or never had one; `new`,
 * its only cameras came since the build, which could count nothing of them. `now`: the live
 * count, null unknown (the build's figures stand alone); `then`: the build's. */
export type Standing = "built" | "none" | "new";
export function standing(
  now: number | null | undefined,
  then: number | null | undefined,
): Standing {
  if (now === null || now === undefined) return then === 0 ? "none" : "built";
  if (now === 0) return "none";
  return then === 0 ? "new" : "built";
}

/** The legend's classes: « < 5 % », « 5–15 », …, « 50 %+ », then « 0 », as the map draws it: hatched,
 * or from afar (`far`) the country's plain ground, where the hatching's lines would close up. */
export function classLabels(
  breaks: readonly number[],
  t: T,
  far = false,
): { cls: string; label: string }[] {
  const out = [{ cls: "sw q1", label: t("go.commune.legend.q_first", { v: breaks[0] }) }];
  for (let i = 1; i < breaks.length; i++)
    out.push({
      cls: `sw q${i + 1}`,
      label: t("go.commune.legend.q_mid", { lo: breaks[i - 1], hi: breaks[i] }),
    });
  out.push({
    cls: `sw q${breaks.length + 1}`,
    label: t("go.commune.legend.q_last", { v: breaks[breaks.length - 1] }),
  });
  out.push({ cls: far ? "sw q0 far" : "sw q0", label: t("go.commune.legend.q_zero") });
  return out;
}

// --- « qui filme ? » -----------------------------------------------------------------------

export type OwnerPart = { cls: string; key: string; n: number };
/** How many cameras of each owner class the API counts now (GET /api/area/cameras). */
export type OwnerCounts = Record<
  "public" | "private_outdoor" | "private_indoor" | "unknown",
  number
>;
/** The four owner classes in the boards' order and colours: as counted now, else (an API
 * without it, none reached) the tile's. */
export function owners(p: AreaTile | null, now?: OwnerCounts | null): OwnerPart[] {
  if (now)
    return [
      { cls: "c-p", key: "public", n: now.public },
      { cls: "c-e", key: "outdoor", n: now.private_outdoor },
      { cls: "c-i", key: "indoor", n: now.private_indoor },
      { cls: "c-u", key: "unknown", n: now.unknown },
    ];
  return [
    { cls: "c-p", key: "public", n: p ? num(p, "n_pub") : 0 },
    { cls: "c-e", key: "outdoor", n: p ? num(p, "n_pro") : 0 },
    { cls: "c-i", key: "indoor", n: p ? num(p, "n_pri") : 0 },
    { cls: "c-u", key: "unknown", n: p ? num(p, "n_unk") : 0 },
  ];
}

// --- the cameras' shapes -------------------------------------------------------------------

/** The kinds as the boards order their tiles; the doorbell, which no board draws, only when the
 * area has one. */
export const KIND_ORDER = [
  "fixed",
  "dome",
  "ptz",
  "multidome",
  "panorama",
  "alpr",
  "unknown",
] as const;

export type KindTile = { kind: string | null; n: number; on: boolean };
export function kindTiles(
  counts: Record<string, number>,
  total: number,
  chosen: string | null,
): KindTile[] {
  const kinds: string[] = [...KIND_ORDER];
  if ((counts.doorbell ?? 0) > 0) kinds.splice(kinds.length - 1, 0, "doorbell");
  return [
    { kind: null, n: total, on: chosen === null },
    ...kinds.map((k) => ({ kind: k, n: counts[k] ?? 0, on: chosen === k })),
  ];
}

/** The rarity steps, commonest first: a row's lit diamonds. */
export const STEPS = ["common", "uncommon", "rare", "very_rare", "unique"] as const;
export const lit = (step: string | null | undefined): number =>
  step ? STEPS.indexOf(step as (typeof STEPS)[number]) + 1 : 0;

// --- the history ---------------------------------------------------------------------------

export type CamRef = { camera: string; name?: string | null; position?: [number, number] | null };
export type HistoryEntry = {
  day?: string;
  month?: string;
  what: string;
  /** « osm »: the month is a later edit's, not the addition's. */
  edited?: boolean;
  by?: string | null;
  camera?: CamRef | null;
  cameras?: CamRef[];
  count?: number;
  prior?: unknown;
  value?: unknown;
  /** Undone, put back or kept by the team, not by its author. */
  by_team?: boolean;
  /** A written name undone (or what a later one replaced): without its text. */
  withdrawn?: boolean;
  prior_withdrawn?: boolean;
  on_site?: boolean;
  /** The signer's profile is public (nothing said of a private one). */
  profile?: boolean;
};

/** A piece of a history line: words, a pseudonym, « anonyme », a camera's name (a link), a label
 * in capitals, a struck-out former value. */
export type Bit =
  | { k: "text"; text: string }
  | {
      k: "who";
      text: string;
      /** The public profile it leads to; null: none, or nothing is said of it. */
      pseudo: string | null;
      signed: boolean;
    }
  | { k: "cam"; text: string; camera: string }
  | { k: "label"; text: string }
  | { k: "prior"; text: string };

const LINE_WORDS = new Set(["shape", "direction", "operator", "height", "tilt", "named"]);

/** A name before which « de » elides: a vowel, or the mute h of the one creature that has it
 * (rules/names.yaml); a hand-written name in « h » keeps « de ». */
const ELIDED = /^(?:[aàâæeéèêëiîïoôœuùûü]|hydre\b)/i;
/** Where a sentence takes its camera: split there, the name stays a link. */
const SLOT = "\u0001";

/** A line's value as words: a shape, an owner class, metres, degrees; null unread. */
export function valueWords(what: string, v: unknown, t: T): string {
  if (v === null || v === undefined || v === "") return t("go.commune.no_data");
  if (what === "shape") return t(`go.commune.kind.${String(v)}`);
  if (what === "operator") return t(`go.commune.owner_value.${String(v)}`);
  if (what === "height") return t("go.commune.history.metres", { n: String(v) });
  if (what === "tilt") return t("go.commune.history.degrees", { n: String(v) });
  if (what === "direction")
    return Array.isArray(v)
      ? v.map((d) => t("go.commune.history.degrees", { n: String(d) })).join(", ")
      : t("go.commune.history.degrees", { n: String(v) });
  return String(v);
}

/** One history entry as the board writes it (« pixel · a ajouté Nom », « anonyme · QUI FILME
 * inconnu → publique », « OpenStreetMap · 12 caméras ajoutées »). */
export function historyBits(e: HistoryEntry, t: T): Bit[] {
  const cam = (c: CamRef | null | undefined): Bit =>
    c?.name
      ? { k: "cam", text: c.name, camera: c.camera }
      : { k: "text", text: t("go.commune.history.a_camera") };
  if (e.what === "osm")
    return [
      { k: "who", text: t("go.commune.history.osm"), pseudo: null, signed: false },
      {
        k: "text",
        // The number as it is: the sentence chooses its singular from it.
        text: ` · ${t(`go.commune.history.osm_${e.edited ? "edited" : "added"}`, { n: e.count ?? 0 })}`,
      },
    ];
  const nobody = e.by_team ? "go.fiche.history.team" : "go.commune.history.anonymous";
  const who: Bit = e.by
    ? { k: "who", text: e.by, pseudo: e.profile ? e.by : null, signed: true }
    : { k: "who", text: t(nobody), pseudo: null, signed: false };
  const dot: Bit = { k: "text", text: " · " };
  const many = (e.count ?? 1) > 1;
  // « a annulé un changement de … »: a whole sentence per case, the name's link in its place —
  // « d’ » before a vowel sound (« d’Hydre … »), « d’une » without a name, a count for several.
  const onChange = (what: "undone" | "restored"): Bit[] => {
    const say = (key: string, params?: Record<string, string | number>) =>
      t(`go.commune.history.${what}${key}`, params);
    if (many) return [who, dot, { k: "text", text: say("_n", { n: int(e.count ?? 0) }) }];
    const name = e.camera?.name;
    if (!name) return [who, dot, { k: "text", text: say("_unnamed") }];
    const [before, after] = say(ELIDED.test(name) ? "_elided" : "", { camera: SLOT }).split(SLOT);
    return [
      who,
      dot,
      { k: "text", text: before },
      cam(e.camera),
      ...(after ? [{ k: "text", text: after } as Bit] : []),
    ];
  };
  switch (e.what) {
    case "added":
      return many
        ? [who, dot, { k: "text", text: t("go.commune.history.added_n", { n: int(e.count ?? 0) }) }]
        : [who, dot, { k: "text", text: t("go.commune.history.added") }, cam(e.camera)];
    case "moved":
      return many
        ? [who, dot, { k: "text", text: t("go.commune.history.moved_n", { n: int(e.count ?? 0) }) }]
        : [who, dot, { k: "text", text: t("go.commune.history.moved") }, cam(e.camera)];
    case "seen":
      return many
        ? [who, dot, { k: "text", text: t("go.commune.history.seen_n", { n: int(e.count ?? 0) }) }]
        : [
            who,
            dot,
            { k: "text", text: t("go.commune.history.seen") },
            cam(e.camera),
            ...(e.on_site ? [{ k: "text", text: t("go.commune.history.on_site") } as Bit] : []),
          ];
    case "removed":
      return many
        ? [
            who,
            dot,
            { k: "text", text: t("go.commune.history.removed_n", { n: int(e.count ?? 0) }) },
          ]
        : [who, dot, { k: "text", text: t("go.commune.history.removed") }, cam(e.camera)];
    case "undone":
    case "restored":
      return onChange(e.what);
    case "kept":
      return [who, dot, { k: "text", text: t("go.commune.history.kept") }, cam(e.camera)];
  }
  if (LINE_WORDS.has(e.what)) {
    if (many)
      return [
        who,
        dot,
        { k: "label", text: t(`go.commune.history.line.${e.what}`) },
        { k: "text", text: t("go.commune.history.cameras_n", { n: int(e.count ?? 0) }) },
      ];
    const gone = t("go.fiche.history.withdrawn");
    if (e.withdrawn) return [who, dot, { k: "text", text: gone }];
    const prior = e.prior_withdrawn
      ? gone
      : e.prior === null || e.prior === undefined
        ? null
        : valueWords(e.what, e.prior, t);
    return [
      who,
      dot,
      { k: "label", text: t(`go.commune.history.line.${e.what}`) },
      ...(prior ? [{ k: "prior", text: prior } as Bit, { k: "text", text: " → " } as Bit] : []),
      { k: "text", text: valueWords(e.what, e.value, t) },
    ];
  }
  return [who, dot, cam(e.camera)];
}

/** The cameras the entries mark on the map: added (a filled dot) or changed (a ring). One that was
 * added is, whatever was said of it since: its shape answered in the same send comes first in the
 * list, and every add was drawn as a change. */
export function marks(
  entries: HistoryEntry[],
): { camera: string; at: [number, number]; added: boolean }[] {
  const out = new Map<string, { camera: string; at: [number, number]; added: boolean }>();
  for (const e of entries) {
    const added = e.what === "added";
    for (const r of e.cameras ?? (e.camera ? [e.camera] : [])) {
      if (!r.position) continue;
      const had = out.get(r.camera);
      if (had) had.added ||= added;
      else out.set(r.camera, { camera: r.camera, at: r.position, added });
    }
  }
  return [...out.values()];
}

/** A département panel's rows, from its places file: its communes, the arrondissements left out
 * (their city stands for them) — unless the département is one city (Paris): then its
 * arrondissements, the city's own row saying nothing. */
export function areaRows<C extends { parent?: string | null }>(file: {
  communes: Record<string, C>;
}): { list: [string, C][]; arrondissements: boolean } {
  const all = Object.entries(file.communes);
  const towns = all.filter(([, c]) => !c.parent);
  const parts = all.filter(([, c]) => c.parent);
  return towns.length === 1 && parts.length > 1
    ? { list: parts, arrondissements: true }
    : { list: towns, arrondissements: false };
}

/** A département's tile, not a commune's. */
export const isDep = (p: AreaTile | null): boolean => !!p && String(p.c).length <= 3;

/** What the legend says of an area, as the map draws it: the share its colour stands for; its cameras
 * where the streets have taken over from the colours; both of a département. */
export type Said = "share" | "cameras" | "both";

/** « Bron · 20 % », « Bron · 314 caméras », « Rhône · 5 069 caméras · 8 % des rues »: the legend's line
 * (the boards'); null without an area. `publicOnly`: the colours are the public cameras' alone.
 * `now`: the count, of those cameras, read since (null: unknown): it wins over the build's. */
export function areaNote(
  tile: AreaTile | null,
  t: T,
  say: Said,
  publicOnly = false,
  now: number | null = null,
): { name: string; range: string } | null {
  if (!tile) return null;
  const { count, share } = areaFields(publicOnly);
  const is = standing(now, num(tile, count));
  const n = now ?? num(tile, count);
  const v = shareText(num(tile, share));
  const range =
    is === "none"
      ? t(publicOnly ? "go.commune.legend.none_public" : "go.commune.legend.none")
      : say === "cameras"
        ? t("go.commune.legend.cameras", { n })
        : is === "new"
          ? t("go.commune.legend.later")
          : say === "both"
            ? `${t("go.commune.legend.cameras", { n })} · ${t("go.commune.legend.of_streets", { v })}`
            : t("go.commune.legend.share", { v });
  return { name: shortPlace(String(tile.nm ?? "")), range };
}

/** An area's name and its cameras' number, as the build has them (the phone's bar, ground.ts). */
export const areaCount = (tile: AreaTile): { name: string; count: number } => ({
  name: shortPlace(String(tile.nm ?? "")),
  count: num(tile, areaFields(false).count),
});

/** A share in %, rounded down as the panel's (streetShare); under 1 %, a tenth: « 0,8 ». */
function shareText(v: number): string {
  if (v >= 1 || v <= 0) return String(Math.max(0, Math.floor(v + 1e-9)));
  return Math.max(0.1, Math.floor(v * 10 + 1e-9) / 10).toLocaleString("fr-FR");
}

/** The rows with the counts the API reads now (`units`, its answer's), a city's its arrondissements'
 * together, and the figure per inhabitant that follows; the places file's when it has none: one
 * territory, one number wherever it is read. */
export function liveRows<
  C extends { cameras: number | null; population: number | null; per_1000: number | null },
>(list: [string, C][], units: Record<string, number> | undefined): [string, C][] {
  if (!units) return list;
  const sums: Record<string, number> = {};
  for (const [u, n] of Object.entries(units))
    for (const code of new Set([u, parentCommune(u)])) sums[code] = (sums[code] ?? 0) + n;
  return list.map(([code, c]) => [
    code,
    code in sums ? { ...c, cameras: sums[code], per_1000: ratio(sums[code], c) } : c,
  ]);
}

/** Cameras per 1,000 inhabitants as counted now; the file's figure without a population. */
export const ratio = (
  n: number | null,
  c: { population: number | null; per_1000: number | null } | null | undefined,
): number | null =>
  (n === null ? null : per1000(n, c?.population ?? undefined)) ?? c?.per_1000 ?? null;

/** A département's code from a commune's (2A, 2B, 971…). */
export const depOf = (insee: string): string =>
  insee.startsWith("97") ? insee.slice(0, 3) : insee.slice(0, 2);

/** tiles/areas.json: code -> [name, département, [west, south, east, north]]. */
export type AreaIndex = Record<string, [string, string, [number, number, number, number]]>;

/** The codes a place's tiles are cut in: its own, or its arrondissements' (Paris, Lyon,
 * Marseille, which the tiles split). */
export function unitsOf(idx: AreaIndex, code: string): string[] {
  if (idx[code]) return [code];
  return Object.keys(idx).filter((k) => k !== code && parentCommune(k) === code);
}

/** Its bounds: its own, or its arrondissements' together; null when the index has neither. */
export function boundsOf(idx: AreaIndex, code: string): [number, number, number, number] | null {
  const units = unitsOf(idx, code);
  if (!units.length) return null;
  const b = units.map((k) => idx[k][2]);
  return [
    Math.min(...b.map((x) => x[0])),
    Math.min(...b.map((x) => x[1])),
    Math.max(...b.map((x) => x[2])),
    Math.max(...b.map((x) => x[3])),
  ];
}
