// Surveillance layers, one hue. Reading levels with 0.5-zoom cross-fades:
//   country  z<8       France alone, from a file of its own (go/france.ts): the communes'
//                      colours, the départements' outlines, its towns, on the page's ground
//   city     z8–12.5   communes or municipal arrondissements
//   streets  z12+      what is filmed, in the colour of the level reached (merged at
//                      z12-14, portions from z15); segments grey from z14; sidewalks,
//                      crossings and paths beside a road from z16
//   street   z15+      observation levels (DORI) for the chosen reach estimate, pictos
//   focus    a clicked camera: everything else at DIM opacity; its chosen estimate as
//            outlines with their reach written on them, and the street it films
// Everything that depends on the reach estimate is suffixed with its index in the tiles
// (0 certain, 1 probable, 2 cautious).

import { layers as flavourLayers, namedFlavor } from "@protomaps/basemaps";
import type {
  ExpressionSpecification,
  FillLayerSpecification,
  FilterSpecification,
  LayerSpecification,
  SourceSpecification,
} from "maplibre-gl";
import { areaFields } from "./go/commune/model.ts";
import { locale, t } from "./i18n";
import { GO_TAG_PREFIX, MARKS, pictoImage, TAG_PREFIX } from "./icons";
import { lite } from "./lite";
import { SEA_FADE } from "./mapedge";
import { asWideAs, PUNK_PORTION_WIDTH, streetWidth } from "./streetwidth";
import { palette, themeAreaOpacity, ui, waterOverFields } from "./theme";
import { TUNNEL } from "./tunnels";

/** Surveillance Go's map (theme/go/map.css, go/stickers.ts): the layers read the theme in
 * force when they are built (theme.ts ui()) and draw the boards' map where it differs from
 * punk's; punk's is unchanged. */
const go = () => ui() === "go";

// Streets one zoom earlier from a commune's view (user decision 2026-10-23; streets.pmtiles
// from z11, pipeline tiles.LOW_ZOOMS): over the first half zoom their tiles come, unseen; the
// second is where the communes' colours give way to them, once they are there (handover.ts).
export const CITY_FADE: [number, number] = [11, 11.5];
/** The communes' layers stop here, well past CITY_FADE, and past the street level up to which an open
 * territory keeps them (handover.ts): a flight goes on while their colours leave, and a layer's own
 * limit cuts them from one frame to the next. Their tiles are kept as far anyway (COUNT_MAX). */
export const HELD_MAX = 15.5;
/** How long each of the two steps from the colours to the streets takes (handover.ts), in ms: a
 * dense city's class is the darkest in light, the brightest in dark, over the whole screen; at 200 it
 * was a flash, at 350 still one on a phone in dark. */
export const HANDOVER_MS = 700;
/** The country seen from afar (go/france.ts) gives way to the communes' tiles over this range. */
export const AREA_FADE: [number, number] = [8, 8.5];
/** Communes from here (tiles.DEPS_MAX + 1); the legend and counts switch here. */
export const COMMUNES_MIN = AREA_FADE[0];
/** The communes' outlines from a département's view, before their colours (user decision
 * 2026-10-23): admin7.pmtiles' z7 outlines fade in over this range and hand over to the
 * communes' own borders over AREA_FADE. Never at z7 itself: MapLibre loads a source only
 * when one of its layers is in range, so the France z7 view loads none of them. */
export const OUTLINES_FADE: [number, number] = [7.5, 7.75];
export const DETAIL_FADE: [number, number] = [15, 15.5];
export const DETAIL_MIN = DETAIL_FADE[0];
/** A camera's tap target around its pictogram, in CSS px (`camera-hit`); main.ts keeps a
 * tapped camera's whole target in the part of the map the panels leave free. */
export const CAMERA_HIT_RADIUS = 20;
/** Invisible: the commune under a camera (main.ts cameraGap, the camera sheet's « Combien en
 * manque-t-il ? », board 12), added only while it is read, then removed: drawn at the street
 * level the admin source would bring its IGN attribution there (the admin tiles stop at z11,
 * one tile then covers a whole town). */
export const COMMUNES_PROBE: LayerSpecification = {
  id: "communes-probe",
  type: "fill",
  source: "admin",
  "source-layer": "communes",
  paint: { "fill-opacity": 0 },
};
export const COUNT_MAX = 15; // communes stay loaded (invisible) up to here to count cameras

// Colours come from the theme's tokens (theme.ts palette(), --map-* in theme/*.css), read
// each time a layer or a paint value is built. The other cameras' pictograms stay visible
// and tappable in focus mode (palette().otherPicto): only their fields and streets are
// dimmed to DIM.
// Communes and départements: light enough for the basemap under them to stay readable
// (labels are drawn above every surface) [TO ADJUST]; a theme may set its own
// (--map-area-opacity: punk draws them opaque, so that the legend's colours are the map's).
const AREA_OPACITY = 0.5;
const areaAlpha = () => themeAreaOpacity() ?? AREA_OPACITY;

export type Mode = { publicOnly: boolean; est: number };
/** Communes and départements are coloured by the high end of their "between X % and Y %"
 * (`hi`), whatever the estimate chosen (tiles._area_features). */
export const areaKey = (m: Mode) => areaFields(m.publicOnly).share;
export const areaCountKey = (m: Mode) => areaFields(m.publicOnly).count;

/** The basemap's names inside the open commune; its neighbours'; a city's outer edge. */
export const NAMES_INSIDE = "names-inside";
export const NAMES_BESIDE = "names-beside";
export const CITY_EDGE = "city-edge";
/** Its arrondissements, in thin lines. */
export const CITY_UNITS = "communes-units";
/** The country from afar: its départements, and the communes' classes (go/france.ts fills them). */
export const FRANCE = "france";
export const FRANCE_CLASSES = "france-classes";
/** What is not France, veiled from the communes' zoom (go/france.ts fills it near a border). */
export const ABROAD = "abroad";
const NOTHING: SourceSpecification = {
  type: "geojson",
  data: { type: "FeatureCollection", features: [] },
};
export function sources(base: string): Record<string, SourceSpecification> {
  const src = (file: string): SourceSpecification => ({
    type: "vector",
    url: `pmtiles://${base}/tiles/${file}.pmtiles`,
  });
  return {
    // Its areas known by their code: the one under the mouse is a state (AREA_OVER).
    admin: {
      ...src("admin"),
      promoteId: "c",
      attribution: t("attribution.ign"),
    } as SourceSpecification,
    // The same archive, read no further than its départements go (tiles.DEPS_MAX + 1): MapLibre
    // then draws the z8 tiles larger beyond, so an open département keeps its outline over
    // its communes, and its figures are read, at any zoom. Its layers are hidden but while one
    // is open.
    "admin-deps": {
      ...src("admin"),
      promoteId: "c",
      maxzoom: DEPS_TILES_MAX,
      attribution: t("attribution.ign"),
    } as SourceSpecification,
    // Its z8 tiles again, drawn from z6: the communes of an open département seen whole on a phone
    // (go/commune/mapside.ts sets their size, MapLibre taking no other than 512 px here).
    "admin-near": {
      ...src("admin"),
      promoteId: "c",
      minzoom: DEPS_TILES_MAX,
      maxzoom: DEPS_TILES_MAX,
      attribution: t("attribution.ign"),
    } as SourceSpecification,
    // Its z8 tiles once more, a region each: the communes around the view for a zoom out (fararound.ts).
    "admin-far": {
      ...src("admin"),
      minzoom: DEPS_TILES_MAX,
      maxzoom: DEPS_TILES_MAX,
      attribution: t("attribution.ign"),
    } as SourceSpecification,
    admin7: src("admin7"),
    // Its shapes are drawn to a pixel of zoom 8 already: little left to simplify on the way.
    [FRANCE]: {
      ...NOTHING,
      promoteId: "c",
      tolerance: 0.2,
      attribution: t("attribution.ign"),
    } as SourceSpecification,
    [FRANCE_CLASSES]: { ...NOTHING, tolerance: 0.2 } as SourceSpecification,
    [ABROAD]: NOTHING,
    streets: src("streets"),
    detail: src("detail"),
    "focus-points": NOTHING,
    // The names while a commune is open, and a city's outer edge (go/commune/names.ts).
    [NAMES_INSIDE]: NOTHING,
    [NAMES_BESIDE]: NOTHING,
    [CITY_EDGE]: NOTHING,
  };
}

/** `step` stops must strictly increase. */
const increasing = (breaks: number[]) => breaks.filter((b, i) => i === 0 || b > breaks[i - 1]);

/** Commune or département colour: quantile classes (breaks in % from meta.json). */
export function areaColour(key: string, breaks: number[]): ExpressionSpecification {
  const { area } = palette();
  const steps: (number | string)[] = [];
  increasing(breaks).forEach((b, i) => {
    steps.push(b, area[i + 1]);
  });
  return ["step", ["get", key], area[0], ...steps] as unknown as ExpressionSpecification;
}

/** Filmed portion colour, at every zoom: highest level reached (1 detection,
 * 2 recognition, 3 identification). z12-14: the filmed intervals of the axes, merged;
 * from z15: the portions with their cameras (pipeline: tiles.merged_portions,
 * exposure.street_portions). Nothing else is coloured: a segment is never coloured
 * beyond what is filmed on it. */
export function levelColour(): ExpressionSpecification {
  const { level } = palette();
  return ["match", ["get", "lv"], 3, level[2], 2, level[1], level[0]];
}
export const portionFilter = (est: number): FilterSpecification => ["==", ["get", "b"], est];

/** A portion kept by the active filters (streetfilter.ts marks it). */
const KEPT: ExpressionSpecification = ["boolean", ["feature-state", "sel"], false];
// What the filters exclude is hidden, not faded: a faded street read as filmed (author's
// decision, phase "tronçons"; was 0.15).
const FILTERED_OUT = 0;
const FILTERED_FROM = 15; // portions carry their cameras from this zoom (tiles.PORTIONS_MIN)

/** A merged portion (z12-14) with at least one bit of `bits` set in `key` (fb):
 * expressions have no bitwise operators, so each bit is floor(v / 2^b) % 2. */
export function anyBit(key: string, bits: number[]): ExpressionSpecification {
  const v: ExpressionSpecification = ["coalesce", ["get", key], 0];
  return [
    "any",
    ...bits.map((b) => ["==", ["%", ["floor", ["/", v, 2 ** b]], 2], 1]),
  ] as ExpressionSpecification;
}

/** A merged portion of the z12-14 tiles (the only ones with filter bits `fb`), still drawn
 * past z15 while the z15 tiles load. It has no id, hence no mark: its bits decide, as below
 * z15. (Not ["==", ["id"], null]: a tile feature without an id has an undefined one.) */
const MERGED: ExpressionSpecification = ["has", "fb"];

/** Portion colour while filters are active: kept portions in one shade, from the filter
 * bits at z12-14 (`lowKept`; null: nothing to test there) and from feature-state marks
 * from z15 (when `marked`; merged portions still drawn there keep their bits). */
export function filteredPortionColour(
  lowKept: ExpressionSpecification | null,
  marked: boolean,
): ExpressionSpecification {
  const { low, high } = portionColours(lowKept, marked);
  return [
    "step",
    ["zoom"],
    low,
    FILTERED_FROM,
    ["case", MERGED, low, high],
  ] as unknown as ExpressionSpecification;
}

function portionColours(lowKept: ExpressionSpecification | null, marked: boolean) {
  const { kept } = palette();
  const level = levelColour();
  const low = lowKept ? ["case", lowKept, kept, level] : level;
  const high = marked ? ["case", KEPT, kept, level] : level;
  return { low, high };
}

/** Punk, a camera in focus: every portion in one opaque dimmed colour where the fields are
 * drawn, as the other fields (fieldPaint; DECISIONS 2026-10-08, « The palette of the second
 * round is validated »: no transparency that adds up), the focused camera's own drawn again
 * above (focus-streets); below, the colours of filteredPortionColour. One zoom curve per
 * expression: a merged portion (z12-14) takes its bits' colour by its `fb`, not by the zoom.
 * Still a curve on the zoom over feature data, as the portions' colour always is (see
 * portionColour). */
export function focusedPortionColour(
  lowKept: ExpressionSpecification | null,
  marked: boolean,
): ExpressionSpecification {
  const { low, high } = portionColours(lowKept, marked);
  const [a, b] = DETAIL_FADE;
  return [
    "interpolate",
    ["linear"],
    ["zoom"],
    a,
    ["case", MERGED, low, high],
    b,
    // Go: the other cameras' streets as the boards draw them (« dans le champ d'une autre »,
    // the ramp's class 3: --map-level-1).
    go() ? palette().level[0] : palette().fieldDimLine,
  ] as unknown as ExpressionSpecification;
}

/** The portions' colour, filters or not, always as a step on the zoom: MapLibre keeps a
 * bucket's paint binder while a paint property changes kind, and a "source" colour set
 * over a composite one (or the reverse) broke feature-state updates ("interpolationFactor
 * is not a function", maplibre-gl CompositeExpressionBinder.setUniform). */
export const portionColour = (): ExpressionSpecification => filteredPortionColour(null, false);

/** Portions are whole wherever they are drawn; while filters are active, those they do not
 * keep are hidden (FILTERED_OUT; bits at z12-14, marks from z15). Past z15 a merged
 * portion keeps its bits: it has no id, hence no mark, and was hidden while the z14 tiles
 * loaded (the streets vanished around z14 on an iPhone while zooming, when z14 had marks).
 * `bare`: the areas have no colour (a filter they do not know), nothing hides the streets below
 * their own zoom: they start there. */
export function portionOpacity(
  lowKept: ExpressionSpecification | null = null,
  marked = false,
  bare = false,
): ExpressionSpecification {
  const low = lowKept ? ["case", lowKept, 1, FILTERED_OUT] : 1;
  const high = ["case", MERGED, low, marked ? ["case", KEPT, 1, FILTERED_OUT] : 1];
  return [
    "interpolate",
    ["linear"],
    ["zoom"],
    ...(bare ? [CITY_FADE[1] - 0.01, 0, CITY_FADE[1], low] : []),
    FILTERED_FROM - 0.01,
    low,
    FILTERED_FROM,
    high,
  ] as unknown as ExpressionSpecification;
}

/** "Maybe gone" (fixme): bit 2 of `fl`. Shown by a badge, not by paleness. */
export const MAYBE_GONE: ExpressionSpecification = [
  "==",
  ["%", ["floor", ["/", ["get", "fl"], 4]], 2],
  1,
];

/** Pictograms are opaque, one colour each (SDF images): a lighter colour, never an
 * opacity, so that overlapping pictograms do not darken. In focus mode the others take
 * the pictogram colour at 0.7 over the halo's (theme.ts otherPicto). The punk stickers
 * carry their own colours: filters.ts asks for this colour at every change of focus, and
 * the camera layer's image follows (stickerImage). */
export function pictoColour(focus: number | null): ExpressionSpecification {
  pictoImage(stickerImage(focus));
  const { picto, otherPicto, gone } = palette();
  const own: ExpressionSpecification | string =
    focus === null ? picto : ["case", ["==", ["id"], focus], picto, otherPicto];
  return ["case", VERIFIED_GONE, gone, own] as ExpressionSpecification;
}

/** Verified gone (a validated "introuvable", tiles `gm`): a grey pictogram, drawn only
 * while the advanced filter "Disparue (vérifiée sur place)" is on. */
export const VERIFIED_GONE: ExpressionSpecification = ["has", "gm"];
const STANDING: FilterSpecification = ["!", ["has", "gm"]];

// --- the stickers (stickers.ts, registered by icons.ts) ----------------------------------
// Plain images in several colours (mockup 16a): icon-color and icon-halo do not apply to
// them, so each state is an image of its own, chosen by icon-image (icons.ts stickerName:
// `sticker-<kind>-<state>`, the selected camera's drawn larger, `-big`).
const sticker = (state: ExpressionSpecification | string): ExpressionSpecification => [
  "concat",
  "sticker-",
  ["get", "k"],
  state,
];

/** The punk camera layer's image for the camera in `focus` (null: none), as pictoColour
 * colours it: verified gone, the camera in focus, the others dimmed (16a's « version
 * atténuée »: an image, not an opacity, so that overlapping ones do not darken). */
export function stickerImage(focus: number | null): ExpressionSpecification {
  const state: ExpressionSpecification | string =
    focus === null ? "-full" : ["case", ["==", ["id"], focus], "-full", "-dim"];
  return sticker(["case", VERIFIED_GONE, "-gone", state] as ExpressionSpecification);
}

// The outline that follows each pictogram's shape (and fills its inner marks).
const pictoHalo = () => ({
  "icon-halo-color": palette().halo,
  "icon-halo-width": 2,
  "icon-halo-blur": 1,
});

export const areasMapped = (key: string): FilterSpecification => [">", ["get", key], 0];
export const areasEmpty = (key: string): FilterSpecification => ["==", ["get", key], 0];

function fadeIn([a, b]: [number, number], max = 1): ExpressionSpecification {
  return ["interpolate", ["linear"], ["zoom"], a, 0, b, max];
}

// --- opacities, and their dimming in focus mode ------------------------------------------
export const DIM = 0.15;
type Value = ExpressionSpecification | number;

/** `expr` times `factor`. ["zoom"] must stay the input of the top-level curve, so the
 * factor goes into each output of an interpolate or step. */
export function scaled(expr: Value, factor: Value): Value {
  if (factor === 1) return expr;
  if (Array.isArray(expr) && (expr[0] === "interpolate" || expr[0] === "step")) {
    const out: unknown[] = [...expr];
    const first = expr[0] === "interpolate" ? 4 : 2;
    for (let i = first; i < out.length; i += 2) out[i] = ["*", out[i], factor];
    return out as ExpressionSpecification;
  }
  return ["*", expr, factor] as ExpressionSpecification;
}

const STREETS_OPACITY = fadeIn([14, 14.5], 0.8);
// Each level opaque (the overlaps of one level draw the same pixels), fading in with
// the street level.
const FIELD_OPACITY = fadeIn(DETAIL_FADE, 1);

/** `expr`, a linear curve on the zoom whose stops all lie below the street level, times
 * `factor` only where the fields are drawn: unchanged up to DETAIL_FADE[0], then dimmed
 * over DETAIL_FADE as the fields fade in. */
export function dimmedWithFields(expr: Value, factor: number): ExpressionSpecification {
  const [a, b] = DETAIL_FADE;
  if (!Array.isArray(expr)) return ["interpolate", ["linear"], ["zoom"], a, expr, b, expr * factor];
  const stops = expr.slice(3);
  if (expr[0] !== "interpolate" || Number(stops[stops.length - 2]) >= a)
    throw new Error("dimmedWithFields: a linear zoom curve below the street level");
  const last = stops[stops.length - 1];
  return [...expr, a, last, b, ["*", last, factor]] as unknown as ExpressionSpecification;
}

/** Opacity of every dimmable layer; `focus` is the focused camera's feature id (null: no
 * focus), `portions` the filmed portions' opacity when filters apply (null: none).
 * The streets are dimmed only where the fields are drawn (from the street level), so that
 * zooming out of a focused camera shows the map as it is. The portions stay opaque in
 * focus, in a dimmed colour (focusedPortionColour); the fields too, the others taking a
 * dimmed colour instead (fieldPaint), the focused camera's own drawn again above them
 * (focus-zone-*). */
type OpacityProp = "line-opacity" | "fill-opacity" | "icon-opacity";
export const FIELD_LEVELS = [1, 2, 3] as const;
export type Level = (typeof FIELD_LEVELS)[number];
export function opacities(
  focus: number | null,
  portions: ExpressionSpecification | null = null,
): [string, OpacityProp, Value][] {
  const dim = (expr: Value): Value =>
    focus !== null ? dimmedWithFields(expr, DIM) : scaled(expr, 1);
  return [
    ["streets", "line-opacity", dim(STREETS_OPACITY)],
    ["portions", "line-opacity", portions ?? portionOpacity()],
  ];
}

/** Punk: the paint of the levels' layers, every camera's field: in focus one opaque dimmed
 * colour for all of them, outline included (DECISIONS 2026-10-08, « The more vivid… »: no
 * transparency that adds up where fields overlap), the focused camera's own drawn again
 * above (focus-zone-*); otherwise each level's pattern and outline. */
export function fieldPaint(
  focus: number | null,
): [string, "fill-pattern" | "line-color", string][] {
  const p = palette();
  return FIELD_LEVELS.flatMap((lv) => [
    [`field-${lv}`, "fill-pattern", focus === null ? MARKS.fields[lv - 1] : MARKS.fieldDim],
    [`field-${lv}-line`, "line-color", focus === null ? p.fieldLine : p.fieldDimLine],
  ]) as [string, "fill-pattern" | "line-color", string][];
}

/** "identification ~6 m" on a band outline: the catalogue template, its {level} and {m}
 * placeholders replaced by feature properties (lv, r): « identification 6 m », the reach
 * rounded up to the metre as the sheet's tickets (chips.ts upMetre; DECISIONS 2026-10-08,
 * « The punk sheet's « ~ »… »). */
export function reachLabel(): ExpressionSpecification {
  const template = t("focus.punk.label", { level: "{level}", m: "{m}" });
  const level = [
    "match",
    ["get", "lv"],
    1,
    t("focus.level.1"),
    2,
    t("focus.level.2"),
    t("focus.level.3"),
  ];
  const parts = template
    .split(/(\{level\}|\{m\})/)
    .filter(Boolean)
    .map((p) =>
      p === "{level}"
        ? level
        : p === "{m}"
          ? ["number-format", ["ceil", ["-", ["get", "r"], 1e-9]], { locale }]
          : p,
    );
  return ["concat", ...parts] as ExpressionSpecification;
}

/** Go: the boards' reach tag (« IDENTIFIE 6 M »), its image `go-tag:<level>|<metres>`: the
 * level's verb and the reach, rounded as reachLabel rounds it (icons.ts draws the two inks). */
export function goReachLabel(): ExpressionSpecification {
  const level = [
    "match",
    ["get", "lv"],
    1,
    t("go.map.level.1"),
    2,
    t("go.map.level.2"),
    t("go.map.level.3"),
  ];
  const metres = t("go.map.reach", { m: "{m}" })
    .split(/(\{m\})/)
    .filter(Boolean)
    .map((p) =>
      p === "{m}" ? ["number-format", ["ceil", ["-", ["get", "r"], 1e-9]], { locale }] : p,
    );
  return ["concat", level, "|", ...metres] as unknown as ExpressionSpecification;
}

/** The communes' opacity: they come over AREA_FADE. */
const areaOpacity = (max: number): ExpressionSpecification => fadeIn(AREA_FADE, max);

/** Under the communes, whole colours only (two tints would add up): what a zoom out uncovers. */
export const FAR_LAYER = "communes-far";
/** Drawn below this zoom; at z13, where the map first opens, its tile is not asked for. */
export const FAR_MAX = 13;
function farLayer(breaks: number[], mode: Mode): LayerSpecification {
  return {
    id: FAR_LAYER,
    type: "fill",
    source: "admin-far",
    "source-layer": "communes",
    minzoom: DEPS_TILES_MAX,
    maxzoom: FAR_MAX,
    filter: areasMapped(areaCountKey(mode)),
    paint: { "fill-color": areaColour(areaKey(mode), breaks), "fill-opacity": 0 },
  } as LayerSpecification;
}

/** Whole; a tint under the streets that come; gone (handover.ts). */
export type Stage = "whole" | "tint" | "gone";

/** How much of the communes' colours each stage keeps. */
export const STAGE_PART: Record<Stage, number> = { whole: 1, tint: 0.18, gone: 0 };

/** What the communes' layers show at each stage: the fills fade, their borders stay until the
 * streets are there. `part`: a step on the way (handover.ts, reduced motion). */
export function communesOpacity(
  stage: Stage,
  part = STAGE_PART[stage],
): [string, "fill-opacity" | "line-opacity", ExpressionSpecification | number][] {
  return [
    ["communes-none", "fill-opacity", areaOpacity(part * (go() ? 1 : 0.6))],
    ["communes", "fill-opacity", areaOpacity(part * areaAlpha())],
    [FAR_LAYER, "fill-opacity", stage === "whole" ? areaOpacity(part * areaAlpha()) : 0],
    ["communes-line", "line-opacity", areaOpacity(stage === "gone" ? 0 : 1)],
    ["around-line", "line-opacity", stage === "gone" ? 0 : 1],
  ];
}
/** The communes' fill opacity for the theme in force, by layer id: a change of mode may change it
 * (main.ts restyle, which otherwise swaps colours only). */
export function areaFillOpacities(): Record<string, ExpressionSpecification> {
  return { communes: areaOpacity(areaAlpha()) };
}

const communesBase = () => ({
  source: "admin",
  "source-layer": "communes",
  minzoom: AREA_FADE[0],
  maxzoom: HELD_MAX,
});

/** The communes' fill, « no camera » hatching and border. */
function communesLayers(breaks: number[], mode: Mode): LayerSpecification[] {
  const base = communesBase();
  return [
    {
      ...base,
      id: "communes-none",
      type: "fill",
      filter: areasEmpty(areaCountKey(mode)),
      paint: { "fill-pattern": "hatch-none", "fill-opacity": areaOpacity(go() ? 1 : 0.6) },
    },
    {
      ...base,
      id: "communes",
      type: "fill",
      filter: areasMapped(areaCountKey(mode)),
      paint: {
        "fill-color": areaColour(areaKey(mode), breaks),
        "fill-opacity": areaOpacity(areaAlpha()),
      },
    },
    {
      ...base,
      id: "communes-line",
      type: "line",
      // A thin light-blue border, opaque, so that two neighbours of one class read apart
      // (DECISIONS 2026-10-08, « The more vivid… »), about 0.75 px at every zoom
      // (DECISIONS 2026-10-09, « Punk map after the iPhone test »: 1.5 px read heavy).
      paint: {
        "line-color": palette().areaBorder,
        "line-opacity": areaOpacity(1),
        "line-width": AREA_BORDER,
      },
    },
  ] as LayerSpecification[];
}

// --- the country from afar (go/france.ts) ------------------------------------------------------
/** The basemap is drawn, and asked for, from here: below it the country alone is (2026-12-27). */
export const BASEMAP_MIN = AREA_FADE[0];
/** Without the country's own drawing (its file has not come) the basemap serves below that zoom too,
 * as it is made, with the départements' outlines (LOST_LAYERS): the zoom each layer comes from. */
const basemapFrom = new Map<string, number>();
let lostFrance = false;
/** What the basemap's layers are drawn from, the country lost or not. */
export function basemapFor(lost: boolean): [id: string, from: number][] {
  lostFrance = lost;
  return [...basemapFrom].flatMap(([id, from]) => {
    const at = lost ? from : Math.max(from, BASEMAP_MIN);
    return [[id, at], [id + BEYOND, at], ...(id === GREAT_TOWNS ? [[id + GREAT, at]] : [])] as [
      string,
      number,
    ][];
  });
}
/** The départements where the country's file has not come, from their tiles: their borders, and what
 * answers there (hover.ts). Hidden otherwise, their tiles not asked for. */
export const LOST_GROUND = "departements-ground";
export const LOST_LAYERS = [LOST_GROUND, "departements-line", "departements-hover"];
const lostBase = () => ({
  source: "admin-deps",
  "source-layer": "departements",
  maxzoom: AREA_FADE[1],
  layout: { visibility: "none" },
});
const lostLayers = (): LayerSpecification[] =>
  [
    { ...lostBase(), id: LOST_GROUND, type: "fill", paint: { "fill-opacity": 0 } },
    {
      ...lostBase(),
      id: "departements-line",
      type: "line",
      paint: { "line-color": palette().areaBorder, "line-width": AREA_BORDER },
    },
  ] as LayerSpecification[];
/** Its towns' names, in the boards' size, stay until the basemap's own are in. */
const TOWN_SIZE = 12;
/** How many of them at zooms 4, 5 and 6 (as many as there is room for); all from 7. */
const TOWNS = [24, 36, 110];
/** What is not France, past BASEMAP_MIN: seen through the page's ground. */
const VEIL = 0.75;
const FRANCE_MAX = CITY_FADE[0];
/** Its part of the way to the communes' tiles: it leaves as they come; `held`, they are not all in
 * and it stays whole under them. */
export const franceOpacity = (held: boolean): ExpressionSpecification | number =>
  held ? 1 : ["interpolate", ["linear"], ["zoom"], AREA_FADE[0], 1, AREA_FADE[1], 0];
/** The layers it holds so (go/france.ts). */
export const FRANCE_GROUND = ["france-land", FRANCE];
const of = (k: string): FilterSpecification => ["==", ["get", "k"], k];
function franceLayers(breaks: number[], mode: Mode): LayerSpecification[] {
  const p = palette();
  const [gone, ground] = [franceOpacity(false), palette().areaSelectedEdge];
  const base = { source: FRANCE, maxzoom: AREA_FADE[1] };
  const line = (id: string, k: string, colour: string, width: number) => ({
    ...base,
    id,
    type: "line",
    filter: of(k),
    layout: { "line-join": "round" },
    paint: { "line-color": colour, "line-width": width, "line-opacity": gone },
  });
  return [
    {
      ...base,
      id: "france-out",
      type: "fill",
      filter: of("out"),
      paint: { "fill-color": ground, "fill-opacity": gone, "fill-antialias": false },
    },
    {
      // A commune without a camera: the hatching's ground, plain (its lines would close up here).
      // Its départements answer the mouse (hover.ts).
      ...base,
      id: "france-land",
      type: "fill",
      maxzoom: FRANCE_MAX,
      filter: of("dep"),
      paint: {
        "fill-color": p.franceLand,
        "fill-opacity": gone,
        "fill-opacity-transition": AT_ONCE,
        "fill-antialias": false,
      },
    },
    {
      id: FRANCE,
      type: "fill",
      source: FRANCE_CLASSES,
      maxzoom: FRANCE_MAX,
      filter: areasMapped(areaCountKey(mode)),
      paint: {
        "fill-color": areaColour(areaKey(mode), breaks),
        "fill-opacity": gone,
        "fill-opacity-transition": AT_ONCE,
        "fill-antialias": false,
      },
    },
    line("france-line", "dep", p.areaPlain, 1),
    line("france-edge", "land", p.franceEdge, 1.2),
  ] as LayerSpecification[];
}
const franceTowns = (): LayerSpecification =>
  ({
    id: "france-towns",
    type: "symbol",
    source: FRANCE,
    maxzoom: AREA_FADE[1],
    // The most populous of the whole country first: a small town alone in its corner said nothing.
    filter: [
      "all",
      of("town"),
      ["<", ["get", "i"], ["step", ["zoom"], TOWNS[0], 5, TOWNS[1], 6, TOWNS[2], 7, 1000]],
    ],
    layout: {
      "text-field": ["get", "nm"],
      "text-font": ["Noto Sans Medium"],
      "text-size": TOWN_SIZE,
      // Over its town, whose colour stays seen; about twenty on the whole country, more as it nears.
      "text-offset": [0, -0.75],
      "text-padding": ["interpolate", ["linear"], ["zoom"], 5, 18, 8, 10],
      "text-max-width": 100,
      "symbol-sort-key": ["get", "i"],
    },
    paint: { ...onColours(), "text-halo-width": 1.5 },
  }) as LayerSpecification;
/** Under the names, which a line across them would cut in two (« Monaco », « Puigcerdà »): each is
 * whole, clear when it stands in the country, else as pale as the veil would leave it (atBorder). */
const abroadVeil = (): LayerSpecification =>
  ({
    id: ABROAD,
    type: "fill",
    source: ABROAD,
    minzoom: BASEMAP_MIN,
    paint: {
      "fill-color": palette().areaSelectedEdge,
      "fill-opacity": VEIL,
      "fill-antialias": false,
    },
  }) as LayerSpecification;

/** The last zoom of admin.pmtiles holding the départements (tiles.DEPS_MAX + 1). */
export const DEPS_TILES_MAX = 8;
/** Punk: the areas' border and the open area's outline, in CSS px. */
const AREA_BORDER = 0.75;
const AREA_SELECTED = 3;
/** Go: the reach tag's shift to the right, in CSS px (go/stickers.ts MAP_FRAME / 2). */
const GO_TAG_OFFSET = 31;
/** Go: the open area's outline (the boards' 3.5 px), on twice its width of ground. */
const GO_SELECTED = 3.5;
/** The layers outlining the open area, its ground first (go/commune/mapside.ts outline: their
 * filter and visibility). */
export const AREA_SELECTED_LAYERS = [
  "communes-selected-edge",
  "communes-selected",
  "deps-selected-edge",
  "deps-selected",
];

// --- an open département (go/commune/mapside.ts) -----------------------------------------------
/** How many times smaller « admin-near »'s tiles are said to be: MapLibre draws their hatching as
 * many times too large (« hatch-near »; lines too, their soft edge with them: the borders are
 * admin7's). */
export const NEAR_SCALE = 4;
/** The communes below their zoom, over the country's own drawing, on « admin-near »; and
 * past it under the communes' own, until those have come. */
export const NEAR_LAYERS = ["near-none", "near", "near-line", "near-hover"];
/** The areas' borders (filters.ts apply: another line under a filter). */
export const AREA_BORDERS = ["communes-line", "near-line", "communes-early"];
/** The départements around it, whole: their borders, and what a hover and a click aim at there
 * (hover.ts areaAt), unseen. From « admin-deps »: MapLibre reads no tile of the communes again. */
export const AROUND_LAYER = "around";
export const AROUND_LAYERS = [AROUND_LAYER, "around-line", "around-hover"];

const AT_ONCE = { duration: 0, delay: 0 };
const nearBase = () => ({
  source: "admin-near",
  "source-layer": "communes",
  minzoom: 6,
  maxzoom: CITY_FADE[1],
  layout: { visibility: "none" },
});
const aroundBase = () => ({
  source: "admin-deps",
  "source-layer": "departements",
  maxzoom: HELD_MAX,
  layout: { visibility: "none" },
});
function nearLayers(breaks: number[], mode: Mode): LayerSpecification[] {
  const near = nearBase();
  return [
    {
      ...near,
      id: "near-none",
      type: "fill",
      filter: areasEmpty(areaCountKey(mode)),
      paint: { "fill-pattern": "hatch-near", "fill-opacity-transition": AT_ONCE },
    },
    {
      ...near,
      id: "near",
      type: "fill",
      filter: areasMapped(areaCountKey(mode)),
      paint: {
        "fill-color": areaColour(areaKey(mode), breaks),
        "fill-opacity-transition": AT_ONCE,
      },
    },
    {
      id: "near-line",
      type: "line",
      source: "admin7",
      "source-layer": "communes",
      minzoom: 7,
      // As long as its z8 tiles serve, held like the colours: they stopped at z8.5, and an area
      // framed just past it lost its communes' borders for a second.
      maxzoom: 9,
      layout: { visibility: "none" },
      paint: {
        "line-color": palette().areaBorder,
        "line-width": AREA_BORDER,
        "line-opacity-transition": AT_ONCE,
      },
    },
  ] as LayerSpecification[];
}

function aroundLayers(): LayerSpecification[] {
  const around = aroundBase();
  return [
    {
      ...around,
      id: AROUND_LAYER,
      type: "fill",
      paint: { "fill-opacity": 0 },
    },
    {
      ...around,
      id: "around-line",
      type: "line",
      paint: { "line-color": palette().areaBorder, "line-width": AREA_BORDER },
    },
  ] as LayerSpecification[];
}

/** The state of the area under the mouse (go/commune/hover.ts): a thin line of the open area's
 * colour. A state and not a filter: a filter's change has MapLibre read every tile of the source
 * again, for each area crossed; a sweep then a click waited 7 to 26 s for its outline (2026-12-22).
 * Every area's line is thus in the tiles, clear: these layers have their borders' own source, zooms
 * and layout (communesLayers), which makes MapLibre build one line for the two. An open département's
 * communes and its neighbours are drawn from sources of their own: a line for each there too
 * (2026-12-26), « near-hover » thinner by what its tiles are said to be smaller. */
export const AREA_OVER = "over";
const HOVER_WIDTH = 2;
function hoverLayers(): LayerSpecification[] {
  const line = (id: string, base: object, width = HOVER_WIDTH) => ({
    ...base,
    id,
    type: "line",
    paint: {
      "line-color": id.endsWith("-edge") ? palette().areaSelectedEdge : palette().areaSelected,
      "line-width": width,
      "line-opacity": ["case", ["boolean", ["feature-state", AREA_OVER], false], 1, 0],
    },
  });
  return [
    // A whole département, as the open one: on twice its width and more of ground.
    line("france-hover-edge", { source: FRANCE, maxzoom: AREA_FADE[1], filter: of("dep") }, 5),
    line("france-hover", { source: FRANCE, maxzoom: AREA_FADE[1], filter: of("dep") }),
    line("communes-hover", communesBase()),
    line("near-hover", nearBase(), HOVER_WIDTH / NEAR_SCALE),
    line("around-hover", aroundBase()),
    line("departements-hover", lostBase()),
  ] as LayerSpecification[];
}

/** The open area's outline, over both levels' colours and the streets, at every zoom: it holds
 * none of the colours' limits, or it leaves with them just where a small area is framed, and lay
 * under the communes' opaque fill for a département (2026-12-22). A commune from its own tiles, a
 * département from its z8 tiles drawn larger (admin-deps). Hidden, their tiles not asked for,
 * while no area is open. */
function selectedLayers(): LayerSpecification[] {
  // Go: fuchsia, 3.5 px with round ends, on the page's ground, 7 px (the boards' .selc on
  // .selb). Punk: 1 px of dark edge each side, so that the light blue stands out on the vivid
  // classes (DECISIONS 2026-10-09).
  const [selected, edge] = go()
    ? [GO_SELECTED, 2 * GO_SELECTED]
    : [AREA_SELECTED, AREA_SELECTED + 2];
  const ends = { "line-join": "round", ...(go() ? { "line-cap": "round" } : {}) };
  const line = (id: string, colour: string, width: number) => ({
    id,
    type: "line",
    // A city drawn by its arrondissements: its outer edge alone, none while none is open.
    ...(id.startsWith("city")
      ? { source: CITY_EDGE, layout: ends }
      : {
          ...(id.startsWith("deps")
            ? { source: "admin-deps", "source-layer": "departements" }
            : { source: "admin", "source-layer": "communes" }),
          filter: ["==", ["get", "c"], ""],
          layout: { visibility: "none", ...ends },
        }),
    paint: { "line-color": colour, "line-width": width },
  });
  const p = palette();
  return [
    line(CITY_UNITS, p.areaSelected, 1),
    ...["communes", "city", "deps"].flatMap((id) => [
      line(`${id}-selected-edge`, p.areaSelectedEdge, edge),
      line(`${id}-selected`, p.areaSelected, selected),
    ]),
  ] as LayerSpecification[];
}

/** The focus: the open camera's reaches written on its outlines. */
function reachTags(): LayerSpecification {
  return {
    // Points set by focus.ts at each band's farthest vertex, where its reach is reached.
    id: "focus-labels",
    type: "symbol",
    source: "focus-points",
    minzoom: DETAIL_MIN,
    // The chosen level's alone, on every screen. Set by FilterPanel.apply.
    filter: ["==", ["get", "lv"], 3],
    layout: {
      // 17a's yellow tag cut as an arrow, its tip on the band's farthest vertex, tilted
      // -4°, its text in the typewriter face: an image per text (icons.ts putTag). Beside
      // the selected camera's sticker (a tag points one way, so it stays put).
      visibility: "none",
      // Go: the boards' tag, square and upright (go/stickers.ts goTag).
      "icon-image": go()
        ? ["concat", GO_TAG_PREFIX, goReachLabel()]
        : ["concat", TAG_PREFIX, reachLabel()],
      "icon-anchor": "left",
      "icon-rotate": go() ? 0 : TAG_ROTATE,
      // Go: clear of the open camera's frame (half of its 62 px) when the level's farthest
      // vertex is near it, as the boards place « IDENTIFIE ».
      ...(go() ? { "icon-offset": [GO_TAG_OFFSET, 0] } : {}),
      "icon-rotation-alignment": "viewport",
      "icon-allow-overlap": true,
    },
    paint: {},
  };
}

/** The lowest layer of the areas' colours. */
const AREAS_FIRST = "france-out";
/** The first name of a place on the map, over the areas' colours: what is drawn over those and under
 * the names goes before it. */
export const firstPlace = (order: { id: string; type?: string }[]): string | undefined =>
  order.slice(order.findIndex((l) => l.id === "communes-line")).find((l) => l.type === "symbol")
    ?.id;

/** Our layers drawn above the basemap's labels: the pictograms, their click target and
 * the reach labels. Every surface and line goes under the labels. */
export const ABOVE_LABELS = new Set([
  "focus-labels",
  "camera-hit",
  "cameras",
  "camera-gone",
  "camera-selected",
  "focus-marker-edge",
  "focus-marker-ring",
  "focus-marker",
]);

// --- the focused camera below the street level (punk interface) -------------------------
// Below DETAIL_MIN the detail tiles, hence the camera and its field, are not drawn: a
// marker stands in its place, its own pictogram on a paper disc ringed with the field's
// outline colour and edged in ink (the ring alone was 2.4:1 on the most filmed communes in
// light), until the selected pictogram (camera-selected) takes over.
export const FOCUS_CAMERA = "focus-camera";
export const FOCUS_MARKER_RING = "focus-marker-ring";
const MARKER_DISC = 19;
const MARKER_RING = 3;
const MARKER_EDGE = 4.5;
/** The marker's outer radius in CSS px, its ink edge included (main.ts keeps it in view). */
export const FOCUS_MARKER_RADIUS = MARKER_DISC + MARKER_EDGE;

export function focusMarkerSource(): Record<string, SourceSpecification> {
  return { [FOCUS_CAMERA]: { type: "geojson", data: { type: "FeatureCollection", features: [] } } };
}

export function focusMarkerLayers(): LayerSpecification[] {
  const p = palette();
  return [
    {
      // The ink edge: 1.5 px outside the ring (MapLibre draws a circle's stroke outside its
      // radius: 19 + 3 for the ring, 19 + 4.5 here), 3:1 on the earth and on every class
      // of communes in both modes (web/tests/theme.test.ts).
      id: "focus-marker-edge",
      type: "circle",
      source: FOCUS_CAMERA,
      maxzoom: DETAIL_MIN,
      paint: {
        "circle-radius": MARKER_DISC,
        "circle-color": p.ink,
        "circle-stroke-width": MARKER_EDGE,
        "circle-stroke-color": p.ink,
      },
    },
    {
      id: FOCUS_MARKER_RING,
      type: "circle",
      source: FOCUS_CAMERA,
      maxzoom: DETAIL_MIN,
      paint: {
        "circle-radius": MARKER_DISC,
        "circle-color": p.halo,
        "circle-stroke-width": MARKER_RING,
        "circle-stroke-color": p.fieldLine,
      },
    },
    {
      id: "focus-marker",
      type: "symbol",
      source: FOCUS_CAMERA,
      maxzoom: DETAIL_MIN,
      layout: {
        "icon-image": sticker("-full"),
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "icon-size": 1,
      },
      paint: { "icon-color": p.picto },
    },
  ] as LayerSpecification[];
}

/** The basemap's buildings, drawn above the punk fields (DECISIONS 2026-10-08, « The more
 * vivid… »: one sees them inside a field), just under the streets, both under the areas' colours. */
export const BUILDINGS = "buildings";
const ABOVE_FIELDS = new Set([BUILDINGS]);

/** A basemap layer as the punk map draws it: the buildings come in with the streets (CITY_FADE), up
 * to the flavour's own opacity. Every other layer as it is. */
function basemapLayer(l: LayerSpecification): LayerSpecification {
  if (!ABOVE_FIELDS.has(l.id) || l.type !== "fill") return l;
  // None in the light map.
  if (lite()) return { ...l, layout: { ...l.layout, visibility: "none" } };
  const opacity = l.paint?.["fill-opacity"] ?? 1;
  const buildings = [
    "interpolate",
    ["linear"],
    ["zoom"],
    CITY_FADE[1],
    0,
    CITY_FADE[1] + 0.5,
    opacity,
  ] as ExpressionSpecification;
  return {
    ...l,
    paint: {
      ...l.paint,
      "fill-opacity": buildings,
    },
  } as LayerSpecification;
}

/** Punk: the basemap's roads, paths, pedestrian ways, piers, ramps and bridges (every line
 * of the flavour's `roads` but the tunnels, under the ground, the railways and the
 * airfields), drawn again above the fields from the street level (product owner,
 * 2026-10-15: footpaths and quays vanished under the halftone, « Prudent » most), in their
 * own style, under our streets and every label. Their copies are named `<id>-lifted`; the
 * flavour's layer stops where its copy starts, so that nothing changes below it. The
 * paths' lines (footways, sidewalks, cycle tracks: the flavour's `other`) are lifted from
 * z16 only, where the portions of the sidewalks, crossings and paths beside a road start
 * (pipeline tiles.NON_AXIS_MIN): lifted at z15 they showed white in a field that colours
 * them only from z16 (2026-10-15, cause (b) of the white ways).
 * A copy is in the tiles of the PARENT_ZOOMS zooms below its own as well, invisible there
 * (opacity 0 up to where it starts): while a zoom's tiles load, MapLibre draws their
 * loaded parent tile, whose buckets hold only the layers of its own zoom range. With the
 * copy starting at z15 and the flavour's layer stopping there, a parent drew neither, and
 * every road vanished for the load's time, on a dark map a black screen with pink lines
 * (lot P, 2026-10-17: 0.6 to 1.5 s at Châtelet on a phone over 4G, z14 to z15). */
export const LIFTED = "-lifted";
const PATHS_MIN = 16;
const PARENT_ZOOMS = 2;
/** `value` from zoom `z`, 0 below; null when `value` is itself a curve on the zoom (it
 * cannot be nested). */
const shownFrom = (value: unknown, z: number): ExpressionSpecification | null =>
  typeof value === "number" ? (["step", ["zoom"], 0, z, value] as ExpressionSpecification) : null;
const liftedFrom = (l: LayerSpecification) =>
  /^roads_(bridges_)?other(_casing)?$/.test(l.id) ? PATHS_MIN : go() ? STREETS_FROM : DETAIL_MIN;
const lifts = (l: LayerSpecification) =>
  l.type === "line" &&
  l["source-layer"] === "roads" &&
  !/^roads_(tunnels_|rail|runway|taxiway)/.test(l.id) &&
  // Drawn past the street level (the flavour's `_casing_early` stop at z12).
  (l.maxzoom ?? Number.POSITIVE_INFINITY) > DETAIL_MIN;

/** Go: our streets, whose tiles do not say which are under the ground or go through a building, are
 * one full line; the basemap says it. From where they are drawn, over each of its tunnels
 * (tunnels.ts: one dashed line), the ground's colour then the dashes, as wide as our
 * line; the open roads, lifted from there too, pass above (`stacked`). */
const STREETS_FROM = 14;
const TUNNEL_GROUND = "-ground";
function tunnelsOver(basemap: LayerSpecification[]): LayerSpecification[] {
  const page = basemap.find((l) => l.type === "background")?.paint as Record<string, unknown>;
  const ground = page?.["background-color"];
  const over = basemap.flatMap((l) => {
    const kind = TUNNEL.exec(l.id)?.[1];
    if (!go() || !kind || l.type !== "line" || typeof ground !== "string") return [];
    const wide = asWideAs(punkStreetWidth(), kind, l.paint?.["line-width"]);
    const paint = {
      "line-width": wide,
      "line-opacity": shownFrom(1, STREETS_FROM) as ExpressionSpecification,
    };
    const line = { ...l, minzoom: Math.max(l.minzoom ?? 0, STREETS_FROM - PARENT_ZOOMS) };
    const { "line-dasharray": dash, "line-color": colour } = l.paint ?? {};
    return [
      { ...line, id: `${l.id}${TUNNEL_GROUND}`, paint: { ...paint, "line-color": ground } },
      {
        ...line,
        id: `${l.id}${LIFTED}`,
        paint: { ...paint, "line-color": colour, ...(dash ? { "line-dasharray": dash } : {}) },
      },
    ] as LayerSpecification[];
  });
  // Every ground first: where two meet, the dashes of neither are cut.
  return [
    ...over.filter((l) => l.id.endsWith(TUNNEL_GROUND)),
    ...over.filter((l) => l.id.endsWith(LIFTED)),
  ];
}

/** Punk: the basemap's water drawn again over the fields from the street level, where the
 * fields are (product owner, 2026-10-15: the halftone hid the Seine and the canals), see
 * through (the theme's --map-water-opacity: the halftone guessable under it), then its
 * shore, 1 px a little darker (--map-water-shore). The fields' outlines go under it with
 * their fills: each camera's outline is hidden inside the field by its level's fill drawn
 * just above it, so nothing can go between them (outlines above the water would need each
 * level's union outline from the pipeline); the focused camera's zone, drawn over the
 * water, keeps its outline clear (stacked). Not cut: the fields keep their extent, only
 * the drawing changes. The flavour's water stays under them at every zoom: the copy over
 * it is the same colour, so that nothing changes where there is no field. The rivers' and
 * streams' centre lines stay under the fields (over the water polygon a see-through line
 * would darken a band of it). */
export const WATER_OVER = "water-over-fields";
export const WATER_SHORE = "water-shore";
function waterOver(basemap: LayerSpecification[]): LayerSpecification[] {
  const water = basemap.find(
    (l): l is FillLayerSpecification => l.id === "water" && l.type === "fill",
  );
  const w = waterOverFields();
  if (!water || !w) return [];
  return [
    // In the parents' tiles too, invisible below the street level (as the lifted roads).
    {
      ...water,
      id: WATER_OVER,
      minzoom: DETAIL_MIN - PARENT_ZOOMS,
      paint: { ...water.paint, "fill-opacity": shownFrom(w.opacity, DETAIL_MIN) },
    } as LayerSpecification,
    {
      id: WATER_SHORE,
      type: "line",
      source: water.source,
      "source-layer": water["source-layer"],
      filter: water.filter,
      // FIELD_OPACITY is 0 below the street level.
      minzoom: DETAIL_MIN - PARENT_ZOOMS,
      paint: { "line-color": w.shore, "line-width": 1, "line-opacity": FIELD_OPACITY },
    } as LayerSpecification,
  ];
}

/** The ground's colour over the sea, less and less (mapedge.ts SEA_FADE), right above the water. */
export const SEA_PALE = "sea-pale";
function paleSea(water: LayerSpecification, basemap: LayerSpecification[]): LayerSpecification[] {
  const ground = basemap.find((l) => l.type === "background")?.paint;
  const colour = (ground as Record<string, unknown> | undefined)?.["background-color"];
  if (!colour) return [water];
  const pale = {
    ...water,
    id: SEA_PALE,
    maxzoom: SEA_FADE[1],
    filter: ["all", ["==", ["geometry-type"], "Polygon"], ["==", ["get", "kind"], "ocean"]],
    paint: {
      "fill-color": colour,
      "fill-opacity": ["interpolate", ["linear"], ["zoom"], SEA_FADE[0], 1, SEA_FADE[1], 0],
    },
  };
  return [water, pale as LayerSpecification];
}

/** The basemap's layers as the theme draws them, by id (main.ts restyle swaps them so on a
 * change of mode): the buildings faded in with the streets (basemapLayer), each road line
 * split at the street level, its copy drawn above the fields after the buildings, in the
 * flavour's order, and the water drawn again over the fields (waterOver). */
export function drawnBasemap(basemap: LayerSpecification[]): LayerSpecification[] {
  const copies = basemap.filter(lifts).map((l) => {
    const from = liftedFrom(l);
    const paint = (l.paint ?? {}) as Record<string, unknown>;
    const opacity = shownFrom(paint["line-opacity"] ?? 1, from);
    return {
      ...l,
      id: `${l.id}${LIFTED}`,
      minzoom: Math.max(l.minzoom ?? 0, opacity ? from - PARENT_ZOOMS : from),
      ...(opacity ? { paint: { ...paint, "line-opacity": opacity } } : {}),
    } as LayerSpecification;
  });
  // Nothing of it below the communes' zoom but its ground (franceLayers).
  const near = (l: LayerSpecification): LayerSpecification => {
    if (l.type === "background") return l;
    basemapFrom.set(l.id, l.minzoom ?? 0);
    return lostFrance ? l : { ...l, minzoom: Math.max(l.minzoom ?? 0, BASEMAP_MIN) };
  };
  return [
    ...basemap
      .filter((l) => (l.maxzoom ?? Number.POSITIVE_INFINITY) > BASEMAP_MIN)
      .flatMap(placeNames)
      .map((l) => (lifts(l) ? { ...l, maxzoom: liftedFrom(l) } : basemapLayer(l)))
      .flatMap((l) => (l.id === "water" ? paleSea(l, basemap) : [l]))
      .map(near)
      .flatMap(atBorder),
    ...basemap.flatMap(placeNames).flatMap(insideNames),
    ...waterOver(basemap),
    ...tunnelsOver(basemap),
    ...copies,
  ];
}

/** The basemap's names drawn over the areas' colours: the towns, the regions, the waters. The others
 * (roads, shops, quarters) belong to the streets: the colours hide them with those. */
const PLACE_LABELS = /^(places_\w+$|earth_|water_label_|inside-)/;

/** The basemap's names of places in two: over the colours, what a click there opens, the towns and
 * villages (« kind_detail »), the arrondissements of Paris, Lyon and Marseille; with the streets, the
 * hamlets, the named corners and the quarters of a commune. */
const KIND: ExpressionSpecification = ["get", "kind"];
const OWN_NAMES: Record<string, [kinds: string[], own: ExpressionSpecification]> = {
  places_locality: [
    ["locality"],
    ["in", ["get", "kind_detail"], ["literal", ["city", "town", "village"]]],
  ],
  places_subplace: [
    ["neighbourhood", "macrohood"],
    ["in", "rrondissement", ["to-string", ["coalesce", ["get", "name"], ""]]],
  ],
};
/** Read over any of the areas' colours, whose darkest and lightest are the names' own grey: the map's
 * ink on a halo of its paper. */
const onColours = () => ({
  "text-color": palette().ink,
  "text-halo-color": palette().halo,
  "text-halo-width": 2,
});
/** The basemap's names of places, the open commune's apart: those the veil's side is asked of. */
const PLACE_NAMES = /^(places_|earth_|water_label_)/;
let country: GeoJSON.MultiPolygon | null = null;
/** The country, once its border is read (go/france.ts); null: not known, every name clear. */
export function knowCountry(land: GeoJSON.Position[][][] | null): void {
  country = land && { type: "MultiPolygon", coordinates: land };
}
/** The half of a layer of names that stands beyond the border: `<id>_beyond`, under the other. */
const BEYOND = "_beyond";
/** Its great towns, over the country's names, which leave them their place: Geneva, Basel, Monaco. */
const GREAT = `${BEYOND}_great`;
const GREAT_TOWNS = "places_locality";
const IS_GREAT: ExpressionSpecification = [
  "any",
  [">=", ["coalesce", ["get", "population_rank"], 0], 11],
  ["==", ["get", "capital"], "yes"],
];
/** The basemap's own filters are of the older kind (["in", "kind", "sea", "bay"]), which no expression
 * goes with: the same, as one. */
function asExpression(filter: unknown): unknown {
  const [op, key, ...values] = filter as [string, unknown, ...unknown[]];
  if (op === "all") return [op, ...[key, ...values].map(asExpression)];
  const older = typeof key === "string" && values.every((v) => typeof v !== "object");
  if (!older || !["in", "=="].includes(op)) return filter;
  const got = ["get", key];
  return op === "in" ? [op, got, ["literal", values]] : [op, got, ...values];
}
/** A layer of the basemap's names cut at the border, once known: under it those beyond, in what the
 * veil leaves of their colour, then itself, those that stand in the country, then the great towns
 * beyond. By colour and not by opacity, which
 * go/commune/names.ts sets on the same names; not their halo's, the veiled ground's own. And by a
 * filter, never by a colour that asks where the name stands: MapLibre sends a colour's expression,
 * the whole border in it, back with each tile, which stopped the zoom (2026-12-28). */
export function atBorder(l: LayerSpecification): LayerSpecification[] {
  const colour = l.type === "symbol" && l.paint?.["text-color"];
  if (!country || !PLACE_NAMES.test(l.id) || l.id.includes(BEYOND)) return [l];
  if (l.type !== "symbol" || typeof colour !== "string" || !/^#[0-9a-f]{6}$/i.test(colour))
    return [l];
  const alpha = Math.round((1 - VEIL) * 255).toString(16);
  const all = (...where: unknown[]) => [
    "all",
    ...(l.filter ? [asExpression(l.filter)] : []),
    ...where,
  ];
  const out = ["!", ["within", country]];
  const pale = { ...l.paint, "text-color": `${colour}${alpha}` };
  const towns = l.id === GREAT_TOWNS;
  return [
    {
      ...l,
      id: l.id + BEYOND,
      filter: towns ? all(["!", IS_GREAT], out) : all(out),
      paint: pale,
    },
    { ...l, filter: all(["within", country]) },
    ...(towns ? [{ ...l, id: l.id + GREAT, filter: all(IS_GREAT, out), paint: pale }] : []),
  ] as LayerSpecification[];
}

/** The half drawn with the streets: `<id>-within`. */
const WITHIN = "-within";
function placeNames(l: LayerSpecification): LayerSpecification[] {
  const names = OWN_NAMES[l.id];
  if (!names || l.type !== "symbol") return [l];
  const [kinds, own] = names;
  const of: ExpressionSpecification = ["in", KIND, ["literal", kinds]];
  return [
    { ...l, id: `${l.id}${WITHIN}`, filter: ["all", of, ["!", own]] },
    { ...l, filter: ["all", of, own], paint: { ...l.paint, ...onColours() } },
  ] as LayerSpecification[];
}

/** The names of places the open commune's own take over from (go/commune/names.ts). */
const BASE = Object.keys(OWN_NAMES).flatMap((id) => [`${id}${WITHIN}`, id]);
export const BASE_NAMES = [...BASE.flatMap((id) => [id, id + BEYOND]), GREAT_TOWNS + GREAT];
/** The same names again, those inside the open commune alone, over its neighbours' colours: whole
 * where they cross its edge. */
function insideNames(l: LayerSpecification): LayerSpecification[] {
  if (!BASE.includes(l.id) || l.type !== "symbol") return [];
  const { "source-layer": _, ...own } = l;
  return [
    { ...own, id: `inside-${l.id}`, source: NAMES_INSIDE, paint: { ...l.paint, ...onColours() } },
  ] as LayerSpecification[];
}
/** The names of what stands around it, each where its part in view has room, cut into its lines
 * already (go/commune/areashapes.ts). */
export const BESIDE_SIZE = 14;
export const BESIDE_LINE = 1.15;
const besideNames = (): LayerSpecification =>
  ({
    id: NAMES_BESIDE,
    type: "symbol",
    source: NAMES_BESIDE,
    layout: {
      "text-field": ["get", "t"],
      "text-font": ["Noto Sans Medium"],
      "text-size": BESIDE_SIZE,
      "text-line-height": BESIDE_LINE,
      "text-max-width": 100,
      "text-padding": 1,
      "symbol-sort-key": ["get", "i"],
    },
    paint: onColours(),
  }) as LayerSpecification;

/** The whole style's layers: basemap surfaces and lines, the streets and what is filmed there with
 * their names, the areas' colours over them (a commune beside the open one hides its own), the
 * names of places, then our symbols; punk: the water over every camera's fields, under the focused
 * camera's zone (punkFields), then the buildings and the basemap's roads (drawnBasemap) between our
 * fields (fill and outline: each level's outline lies under its own fill, there is no place
 * between them) and our streets. */
export function stacked(
  basemap: LayerSpecification[],
  ours: LayerSpecification[],
): LayerSpecification[] {
  const drawn = drawnBasemap(basemap);
  const labels = drawn.filter((l) => l.type === "symbol");
  const water = drawn.filter((l) => l.id === WATER_OVER || l.id === WATER_SHORE);
  // Go: the tunnels' dashes over our full lines, then the open roads over them (tunnelsOver).
  const under = drawn.filter((l) => /^roads_tunnels_.*(-ground|-lifted)$/.test(l.id));
  const roads = drawn.filter((l) => l.id.endsWith(LIFTED) && !under.includes(l));
  const buildings = drawn.filter((l) => ABOVE_FIELDS.has(l.id));
  const lifted = [...buildings, ...under, ...roads];
  const ground = drawn.filter(
    (l) => l.type !== "symbol" && !lifted.includes(l) && !water.includes(l),
  );
  let below = ours.filter((l) => !ABOVE_LABELS.has(l.id));
  // Under the focused camera's zone: before its first layer (punk: `focus-zone-1-line`; go
  // draws each level's outline above its fill).
  const zone = water.length ? below.findIndex((l) => l.id.startsWith(`${FOCUS_ZONE}-`)) : -1;
  if (zone >= 0) below = [...below.slice(0, zone), ...water, ...below.slice(zone)];
  const index = (id: string) => {
    const i = below.findIndex((l) => l.id === id);
    return i < 0 ? below.length : i;
  };
  const [streets, areas] = [index("streets"), index(AREAS_FIRST)];
  return [
    ...ground,
    ...below.slice(0, streets),
    ...(under.length
      ? [...buildings, ...below.slice(streets, streets + 1), ...under, ...roads]
      : lifted),
    ...below.slice(under.length ? streets + 1 : streets, areas),
    ...labels.filter((l) => !PLACE_LABELS.test(l.id)),
    ...below.slice(areas),
    franceTowns(),
    abroadVeil(),
    ...labels.filter((l) => PLACE_LABELS.test(l.id)),
    besideNames(),
    ...ours.filter((l) => ABOVE_LABELS.has(l.id)),
  ];
}

export type Breaks = { communes: number[] };

export function surveillanceLayers(breaks: Breaks, mode: Mode): LayerSpecification[] {
  const p = palette();
  return [
    // Punk: 20a's dot screen is the basemap earth's own fill (basemap.ts PAPER_EARTH).
    // --- streets -----------------------------------------------------------------------
    ...punkFields(mode),
    ...streetLayers(mode),
    ...focusStreets(mode),
    // --- areas, over the streets --------------------------------------------------------
    ...franceLayers(breaks.communes, mode),
    ...lostLayers(),
    ...nearLayers(breaks.communes, mode),
    farLayer(breaks.communes, mode),
    {
      // The communes' outlines before their colours, the communes' own border's look.
      id: "communes-early",
      type: "line",
      source: "admin7",
      "source-layer": "communes",
      minzoom: OUTLINES_FADE[0],
      maxzoom: AREA_FADE[1],
      paint: {
        "line-color": palette().areaBorder,
        "line-width": AREA_BORDER,
        "line-opacity": [
          "interpolate",
          ["linear"],
          ["zoom"],
          OUTLINES_FADE[0],
          0,
          OUTLINES_FADE[1],
          1,
          AREA_FADE[0],
          1,
          AREA_FADE[1],
          0,
        ],
      },
    } as LayerSpecification,
    ...communesLayers(breaks.communes, mode),
    {
      // Invisible: keeps the communes loaded down to the street level for the panel's
      // camera counts.
      id: "communes-count",
      type: "fill",
      source: "admin",
      "source-layer": "communes",
      minzoom: AREA_FADE[0],
      maxzoom: COUNT_MAX,
      paint: { "fill-opacity": 0 },
    },
    ...aroundLayers(),
    ...hoverLayers(),
    ...selectedLayers(),
    ...(go() ? [] : [reachTags()]),
    // --- cameras -----------------------------------------------------------------------
    {
      // Invisible, larger target for clicks, and the hover highlight.
      id: "camera-hit",
      type: "circle",
      source: "detail",
      "source-layer": "cameras",
      minzoom: DETAIL_MIN,
      filter: STANDING,
      paint: {
        "circle-radius": CAMERA_HIT_RADIUS,
        "circle-color": p.picto,
        "circle-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.18, 0],
        "circle-stroke-width": ["case", ["boolean", ["feature-state", "hover"], false], 2, 0],
        "circle-stroke-color": p.picto,
      },
    },
    {
      id: "cameras",
      type: "symbol",
      source: "detail",
      "source-layer": "cameras",
      minzoom: DETAIL_MIN,
      layout: {
        "icon-image": stickerImage(null),
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        // Go: the boards' 44 px at every zoom (go/stickers.ts MAP_STICKER).
        "icon-size": go() ? 1 : ["interpolate", ["linear"], ["zoom"], 15, 1, 20, 1.25],
      },
      filter: STANDING,
      paint: { "icon-color": pictoColour(null), ...pictoHalo() },
    },
    {
      // 20a's « peut-être disparue » without its hatching (DECISIONS 2026-10-06, « Hatching
      // keeps one meaning… »): a dashed ring around the sticker, a « ? » hooked at its top
      // right (stickers.ts maybeGone).
      id: "camera-gone",
      type: "symbol",
      source: "detail",
      "source-layer": "cameras",
      minzoom: DETAIL_MIN,
      filter: MAYBE_GONE as unknown as FilterSpecification,
      layout: {
        "icon-image": MARKS.maybeGone,
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "icon-offset": [1, -1],
        "icon-size": go() ? 1 : ["interpolate", ["linear"], ["zoom"], 15, 1, 20, 1.25],
      },
    },
    // Go: over the other cameras' dimmed stickers, which covered their words where no free place
    // was left between them.
    ...(go() ? [reachTags()] : []),
    // --- focus: the selected camera above everything, 1.5 times larger, its white outline
    // a little softer. It takes part in symbol placement, so the reach labels (placed after
    // it) avoid it.
    {
      id: "camera-selected",
      type: "symbol",
      source: "detail",
      "source-layer": "cameras",
      minzoom: DETAIL_MIN,
      filter: selectedFilter(NO_CAMERA),
      layout: {
        "icon-image": sticker([
          "case",
          VERIFIED_GONE,
          "-gone-big",
          "-full-big",
        ] as ExpressionSpecification),
        "icon-allow-overlap": true,
        // Go: the boards' 54 px in its fuchsia frame, drawn in the image (MAP_SELECTED).
        "icon-size": go() ? 1 : ["interpolate", ["linear"], ["zoom"], 15, 1.5, 20, 1.875],
      },
      paint: {
        "icon-color": pictoColour(null),
        "icon-halo-color": p.halo,
        "icon-halo-width": 2,
        "icon-halo-blur": 0.5,
      },
    },
  ] as LayerSpecification[];
}

/** Every street segment, grey, and what is filmed on it (the portions; punk: one pink stroke
 * whose intensity follows the level, without a casing). */
function streetLayers(mode: Mode): LayerSpecification[] {
  const p = palette();
  return [
    {
      // Unseen: the open commune's streets stay in memory below the communes' own zoom, or go on
      // coming (go/commune/mapside.ts ownTiles): dropped there, a zoom back in found the commune
      // empty for 4 s on a slow network (2026-12-27). None open, the source has nothing so far out.
      id: "streets-kept",
      type: "line",
      source: "streets",
      "source-layer": "portions",
      maxzoom: AREA_FADE[1],
      filter: ["==", ["get", "b"], -1],
      paint: { "line-opacity": 0 },
    },
    {
      // Every segment, grey, under what is filmed: axes from z14, sidewalks, crossings and
      // paths beside a road from z16 (tiles._edge_features).
      id: "streets",
      type: "line",
      source: "streets",
      "source-layer": "edges",
      minzoom: 14,
      paint: {
        "line-color": p.streetNone,
        "line-width": punkStreetWidth(),
        "line-opacity": STREETS_OPACITY,
      },
    },
    {
      // What is filmed, per hypothesis, in the colour of the highest level reached: the
      // filmed intervals of the axes at z12-14, the portions from z15. Below CITY_FADE[1] the
      // communes' colours hide them: their tiles come meanwhile, and the open commune, whose colour
      // is off (handover.ts), shows them, however large it is (go/commune/mapside.ts).
      id: "portions",
      type: "line",
      source: "streets",
      "source-layer": "portions",
      minzoom: AREA_FADE[1],
      filter: portionFilter(mode.est),
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": portionColour(),
        "line-width": punkStreetWidth(),
        "line-opacity": portionOpacity(),
      },
    },
  ] as LayerSpecification[];
}

// Since rules 3.1: the filmed, unfilmed and focused streets as wide as the basemap's road
// of their class, never narrower than the pink stroke before them (PUNK_PORTION_WIDTH,
// streetwidth.ts; product owner, 2026-10-16: the unfilmed street no longer thinner). Built
// once.
let punkWidth: ExpressionSpecification | null = null;
const punkStreetWidth = () =>
  (punkWidth ??= streetWidth(flavourLayers("protomaps", namedFlavor("light")), PUNK_PORTION_WIDTH));

/** The focused camera's streets (z15+), above the portions: the portions' own stroke
 * (DECISIONS 2026-10-08, « The more vivid… »: filmed streets in one style, in focus or not),
 * whole while the rest is dimmed. */
function focusStreets(mode: Mode): LayerSpecification[] {
  return [
    {
      id: "focus-streets",
      type: "line",
      source: "streets",
      "source-layer": "portions",
      minzoom: DETAIL_MIN,
      filter: focusPortionFilter(NO_CAMERA, mode.est),
      layout: { "line-cap": "round", "line-join": "round" },
      // Go: the camera's own streets in its green, whatever the level (the boards' --mme).
      paint: {
        "line-color": go() ? palette().focusStreet : levelColour(),
        "line-width": punkStreetWidth(),
      },
    } as LayerSpecification,
  ];
}

/** Punk fields (DECISIONS 2026-10-08, « One palette… » and « The more vivid… »): each level
 * an opaque layer of its own pattern (stickers.ts fieldPattern, aligned on the map), drawn
 * détecte, reconnaît, identifie, so that the overlaps of one level give the same image and a
 * higher level covers a lower one: each point shows the highest level reached, never a sum
 * of cameras. Each level's outline (dotted, dashed, solid) under its own fill: only the
 * union's edge shows, its outer half (each camera's outline is hidden inside the union by
 * the fill above it: nothing can go between them). Above the three levels the water, see
 * through (stacked, waterOver): the outlines under it too. In focus those take one dimmed
 * colour (fieldPaint); above them and the water the focused camera's whole zone, its three
 * levels drawn the same way (`focus-zone-*`), then its chosen level on top, its outline
 * thicker (`bands-fan`, `focus-field`; filters and dash set by filters.ts). Under them
 * `bands`, never drawn: the fields of the chosen estimate for a query (the smoke tests).
 * Buildings go above all of them (stacked). */
function punkFields(mode: Mode): LayerSpecification[] {
  const level = (lv: Level): FilterSpecification => [
    "all",
    ["==", ["get", "lv"], lv],
    ["==", ["get", "b"], mode.est],
  ];
  const none = focusFieldFilter(NO_CAMERA, mode.est, DEFAULT_LEVEL);
  return [
    {
      id: "bands",
      type: "fill",
      source: "detail",
      "source-layer": "bands",
      minzoom: DETAIL_MIN,
      filter: detailFilters(mode.est).bands as FilterSpecification,
      paint: { "fill-opacity": 0 },
    } as LayerSpecification,
    ...FIELD_LEVELS.flatMap((lv) => {
      const line = fieldLine(lv, `field-${lv}-line`, level(lv));
      return [
        go() ? goLine(line, lv, GO_FIELD_LINE, GO_OTHER_DASH) : line,
        fieldFill(lv, `field-${lv}`, level(lv)),
      ];
    }),
    ...FIELD_LEVELS.flatMap((lv) => {
      const zone = focusFieldFilter(NO_CAMERA, mode.est, lv);
      const line = fieldLine(lv, `${FOCUS_ZONE}-${lv}-line`, zone);
      const fill = fieldFill(lv, `${FOCUS_ZONE}-${lv}`, zone);
      return go() ? [fill, goLine(line, lv, GO_ZONE_LINE, GO_ZONE_DASH)] : [line, fill];
    }),
    ...goHidden([
      fieldLine(DEFAULT_LEVEL, "bands-fan", none, CHOSEN_LINE),
      fieldFill(DEFAULT_LEVEL, FOCUS_FIELD, none),
    ]),
  ];
}

/** Go: the focused camera's zone as the boards draw it, each level's whole outline above its
 * fill (one camera: nothing adds up), 3.5 px, dotted, dashed, solid (their z1, z2, z3: a dot
 * every 6 px, dashes of 9 every 6). */
const GO_ZONE_LINE = 3.5;
export const GO_ZONE_DASH: Record<Level, number[] | null> = {
  1: [0, 6 / GO_ZONE_LINE],
  2: [9 / GO_ZONE_LINE, 6 / GO_ZONE_LINE],
  3: null,
};
function goLine(
  l: LayerSpecification,
  lv: Level,
  width: number,
  dashes: Record<Level, number[] | null>,
): LayerSpecification {
  const dash = dashes[lv];
  const { "line-dasharray": _, ...paint } = (l as { paint: Record<string, unknown> }).paint;
  return {
    ...l,
    paint: {
      ...paint,
      "line-width": width,
      ...(dash ? { "line-dasharray": ["literal", dash] } : {}),
    },
  } as LayerSpecification;
}
/** Go: the other fields' outline under their fill, its visible half the boards' 3 px:
 * dashes of 9 every 6 px; dotted, its half-dots 6 px apart. */
const GO_FIELD_LINE = 6;
const GO_OTHER_DASH: Record<Level, number[] | null> = { 1: [0, 2], 2: [1.5, 1], 3: null };
/** Go: the chosen level drawn again on top (punk) is not drawn: the zone shows its three
 * levels, as the boards do (filters.ts still sets these layers' filter, pattern and dash). */
function goHidden(ls: LayerSpecification[]): LayerSpecification[] {
  if (!go()) return ls;
  return ls.map((l) => {
    const paint = (l as { paint: Record<string, unknown> }).paint;
    const prop = l.type === "line" ? "line-opacity" : "fill-opacity";
    return { ...l, paint: { ...paint, [prop]: 0 } } as LayerSpecification;
  });
}

/** A level's outline: a line centred on the edge, its inner half under the fill. */
function fieldLine(
  lv: Level,
  id: string,
  filter: FilterSpecification,
  width: ExpressionSpecification | number = FIELD_LINE,
): LayerSpecification {
  const dash = FIELD_DASH[lv];
  return {
    id,
    type: "line",
    source: "detail",
    "source-layer": "bands",
    minzoom: DETAIL_MIN,
    filter,
    layout: { "line-join": "round", "line-cap": dash?.[0] === 0 ? "round" : "butt" },
    paint: {
      "line-color": palette().fieldLine,
      "line-width": width,
      "line-opacity": FIELD_OPACITY,
      ...(dash ? { "line-dasharray": ["literal", dash] } : {}),
    },
  } as LayerSpecification;
}

/** A level's fill: its opaque pattern. */
function fieldFill(lv: Level, id: string, filter: FilterSpecification): LayerSpecification {
  return {
    id,
    type: "fill",
    source: "detail",
    "source-layer": "bands",
    minzoom: DETAIL_MIN,
    filter,
    paint: { "fill-pattern": MARKS.fields[lv - 1], "fill-opacity": FIELD_OPACITY },
  } as LayerSpecification;
}

/** The outline's width: twice what shows (its inner half lies under the fill). */
const FIELD_LINE: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 15, 3, 19, 4];
/** The chosen level's outline in focus: half as wide again as the others'. */
const CHOSEN_LINE: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 15, 5, 19, 6];
/** The outline's dash per level, in line widths: dotted (round caps), dashed, solid
 * (stickers.ts FIELD_DASH draws the legend's samples the same; tests/stickers.test.ts). */
export const FIELD_DASH: Record<Level, number[] | null> = { 1: [0, 2], 2: [3, 2], 3: null };
/** The level the focus shows first: identifie (DECISIONS 2026-10-08, « Punk focus… »). */
export const DEFAULT_LEVEL: Level = 3;
export const FOCUS_FIELD = "focus-field";
/** The focused camera's whole zone, one layer per level and its outline (punk):
 * `focus-zone-<lv>` and `focus-zone-<lv>-line`. */
export const FOCUS_ZONE = "focus-zone";
/** The focused camera's chosen level, for estimate `est` (punk). */
export const focusFieldFilter = (cameraId: number, est: number, lv: Level): FilterSpecification => [
  "all",
  ["==", ["get", "i"], cameraId],
  ["==", ["get", "b"], est],
  ["==", ["get", "lv"], lv],
];

/** Layers whose features are filtered by operator and type at the street level, with their
 * own base filter for the chosen estimate; cameras verified gone only with `showGone`. */
export function detailFilters(
  est: number,
  showGone = false,
): Record<string, FilterSpecification | null> {
  const cameras = showGone ? null : STANDING;
  return {
    bands: ["==", ["get", "b"], est],
    // Each level's fill and outline.
    ...Object.fromEntries(
      FIELD_LEVELS.flatMap((lv) => {
        const f = ["all", ["==", ["get", "lv"], lv], ["==", ["get", "b"], est]];
        return [
          [`field-${lv}`, f],
          [`field-${lv}-line`, f],
        ];
      }),
    ),
    "camera-hit": cameras,
    cameras,
    "camera-gone": ["all", MAYBE_GONE, STANDING] as unknown as FilterSpecification,
  } as Record<string, FilterSpecification | null>;
}

// --- the punk map's other marks (lot 3.1) -----------------------------------------------
/** 17a's level label, tilted -4°. */
const TAG_ROTATE = -4;

/** A proposal's tape (20a « correction en attente ») on its camera, in place of the
 * participation's badge (participate/proposals.ts draws it; main.ts hides it and the dot in
 * the punk interface). From the stickers' zoom only, never before (DECISIONS 2026-10-09,
 * « Pending proposals… »): a tape alone on a commune said nothing of what it corrects. An
 * add's ghost carries its tape in its image (stickers.ts). */
export const PROPOSAL_TAPE = "proposal-tape";
export function proposalTapeLayers(): LayerSpecification[] {
  return [
    {
      id: PROPOSAL_TAPE,
      type: "symbol",
      source: "proposals",
      minzoom: DETAIL_MIN,
      filter: ["!=", ["get", "k"], "add"],
      layout: {
        "icon-image": MARKS.tape,
        "icon-rotate": -28,
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "icon-size": ["interpolate", ["linear"], ["zoom"], 15, 1, 20, 1.25],
      },
    },
  ] as LayerSpecification[];
}

/** The proposals' tap targets and hover rings (punk), as the cameras' `camera-hit`: a pending
 * add's ghost from the street level (participate/proposals.ts `proposal-ghost`, its `a`).
 * Without it a pending add had no hover and a target as small as its image (the iPhone
 * test's « caméra anormale », 2026-10-09). main.ts adds it and answers it. */
export const PROPOSAL_HIT = "proposal-hit";
export function proposalHitLayers(): LayerSpecification[] {
  const p = palette();
  const ring = (radius: number) => ({
    "circle-radius": radius,
    "circle-color": p.picto,
    ...proposalHover(null),
    "circle-stroke-color": p.picto,
  });
  return [
    {
      id: PROPOSAL_HIT,
      type: "circle",
      source: "proposal-moves",
      minzoom: DETAIL_MIN,
      filter: ["all", ["==", ["geometry-type"], "Point"], ["==", ["get", "a"], 1]],
      paint: ring(22), // 44 px: what a finger touches
    },
  ] as LayerSpecification[];
}
/** The hover ring of the proposal whose camera id is `c` (null: none), as camera-hit's;
 * always an expression on the feature, so that a hover never changes the property's kind
 * (the sources are a few points: the change re-lays them out at once). */
export function proposalHover(c: string | null): Record<string, ExpressionSpecification> {
  const on: ExpressionSpecification = ["==", ["get", "c"], c ?? ""];
  return {
    "circle-opacity": ["case", on, 0.18, 0],
    "circle-stroke-width": ["case", on, 2, 0],
  };
}

/** A pending move's line (participate/proposals.ts `proposal-link`, from the camera to its
 * proposed place), punk: thicker, on a halo of the map's paper, so that it reads above the
 * fields it crosses (product owner, 2026-10-08). main.ts restyles the link and puts the halo
 * under it. */
export const PROPOSAL_LINK_HALO = "proposal-link-halo";
export const PROPOSAL_LINK_WIDTH = 3;
export const PROPOSAL_LINK_DASH = [1.5, 1.2];
export function proposalLinkHalo(): LayerSpecification {
  return {
    id: PROPOSAL_LINK_HALO,
    type: "line",
    source: "proposal-moves",
    minzoom: DETAIL_MIN,
    filter: ["==", ["geometry-type"], "LineString"],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": palette().halo, "line-width": PROPOSAL_LINK_WIDTH + 4 },
  } as LayerSpecification;
}

export const NO_CAMERA = -1;
/** The camera in focus, by feature id (NO_CAMERA: none). */
export const selectedFilter = (cameraId: number): FilterSpecification => ["==", ["id"], cameraId];

/** Street segments filmed by a camera (its compact number `n`) with an estimate at least
 * as certain as `est` (bands are nested): `cs` lists ";t;" for each camera filming the
 * segment, t = base 36 of n * 3 + band. */
export function focusStreetFilter(cameraN: number, est: number): FilterSpecification {
  const cs: ExpressionSpecification = ["coalesce", ["get", "cs"], ""];
  const any = Array.from({ length: est + 1 }, (_, b) => [
    "in",
    `;${(cameraN * 3 + b).toString(36)};`,
    cs,
  ]);
  return ["any", ...any] as FilterSpecification;
}

/** Focus: the clicked camera's filmed portions for estimate `est`. */
export const focusPortionFilter = (cameraN: number, est: number): FilterSpecification =>
  ["all", ["==", ["get", "b"], est], focusStreetFilter(cameraN, est)] as FilterSpecification;
