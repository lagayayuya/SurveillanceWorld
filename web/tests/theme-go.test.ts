// The Surveillance Go theme (src/theme/go/): its entry imports every file of its folder once,
// in the cascade's order; every variable its rules read is a token, defined in light, and in
// dark too when it holds a colour; its text colours meet 4.5:1 (WCAG 2.x, RGAA 3.2) on its
// grounds in light and in dark; its shared rules hold no colour of their own (tokens only)
// and sit under :where(.go), so that they never touch a punk screen; every animation stops
// when the system asks for less motion; its faces are the files the site serves.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { namedFlavor } from "@protomaps/basemaps";
import { colourMap, over, paletteFrom } from "../src/theme.ts";

const DIR = new URL("../src/theme/go/", import.meta.url);
const read = (f: string) => readFileSync(new URL(f, DIR), "utf8");
const ENTRY = read("go.css");
const FILES = [...ENTRY.matchAll(/@import\s+"\.\/([\w-]+\.css)";/g)].map((m) => m[1]);
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

type Rule = { at: string[]; selector: string; body: string };
/** Every rule with a body of declarations, with the at-rules it sits in (comments removed). */
function rules(css: string): Rule[] {
  const out: Rule[] = [];
  const stack: string[] = [];
  let text = "";
  for (const ch of bare(css)) {
    if (ch === "{") {
      stack.push(text.trim());
      text = "";
    } else if (ch === "}") {
      const head = stack.pop() ?? "";
      out.push({ at: stack.filter((h) => h.startsWith("@")), selector: head, body: text });
      text = "";
    } else if (ch === ";" && stack.length === 0) text = "";
    else text += ch;
  }
  return out;
}
const declarations = (body: string) =>
  [...body.matchAll(/([\w-]+)\s*:\s*([^;]+)(;|$)/g)].map((m) => [m[1], m[2].trim()] as const);

const TOKENS = read("tokens.css");
/** The custom properties of the top-level rule `selector` of tokens.css (or of `css`). */
function block(selector: string, css = TOKENS): Map<string, string> {
  const found = rules(css).filter((r) => r.selector === selector && r.at.length === 0);
  assert.equal(found.length, 1, `one rule ${selector}`);
  return new Map(declarations(found[0].body).filter(([k]) => k.startsWith("--")));
}
const light = block(':root[data-ui="go"]');
const darkOwn = block(':root[data-ui="go"][data-mode="dark"]');
const dark = new Map([...light, ...darkOwn]);
const isColour = (v: string) => /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(/i.test(v);

test("the go entry imports every file of its folder once, in the cascade's order", () => {
  const files = readdirSync(DIR)
    .filter((f) => f.endsWith(".css") && f !== "go.css")
    .sort();
  assert.deepEqual([...FILES].sort(), files, "imported files against the folder");
  assert.deepEqual(FILES, ["tokens.css", "map.css", "fonts.css", "base.css", "kit.css"]);
  const rest = bare(ENTRY).replace(/@import\s+"[^"]+";/g, "");
  assert.equal(rest.trim(), "", "the entry holds only comments and @import lines");
});

const STYLES = ["base.css", "kit.css"];
const ALL = FILES.map(read).join("\n");
const varsRead = (css: string) => new Set([...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]));

test("every variable the go rules read is a token, in light and, for a colour, in dark", () => {
  const used = varsRead(bare(ALL));
  assert.deepEqual(
    [...used].filter((v) => !light.has(v)),
    [],
  );
  const colours = [...light].filter(([, v]) => isColour(v)).map(([k]) => k);
  assert.deepEqual(
    colours.filter((k) => !darkOwn.has(k)),
    [],
    "colours not redefined in dark",
  );
  assert.deepEqual(
    [...darkOwn.keys()].filter((k) => !light.has(k)),
    [],
    "dark tokens with no light value",
  );
  // The phone's measures change tokens light already defines.
  for (const r of rules(TOKENS).filter((r) => r.at.length > 0))
    for (const [k] of declarations(r.body)) assert.ok(light.has(k), `${k} only on the phone`);
});

const GROUNDS = ["--bg", "--surface", "--tile", "--field"];
const TEXT = 4.5;
// --text-3 is no text to read (a disabled button, a gauge's off segments): exempt.
const PAIRS: [string, string][] = [
  ...["--text", "--text-2", "--action", "--cam"].flatMap((fg) =>
    GROUNDS.map((bg) => [fg, bg] as [string, string]),
  ),
  ["--on-action", "--action"],
  ["--on-action-2", "--action"],
  ["--on-cam", "--cam"],
  ["--text-soft", "--bg"],
  ["--text-soft", "--surface"],
  ["--text-caption", "--bg"],
  ["--text-caption", "--surface"],
];

function luminance(colour: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(colour.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

for (const [name, tokens] of [
  ["light", light],
  ["dark", dark],
] as const) {
  test(`go ${name}: text 4.5:1 on its grounds`, () => {
    const failures = PAIRS.map(([fg, bg]) => {
      const [a, b] = [tokens.get(fg), tokens.get(bg)];
      assert.ok(a && b, `${fg} or ${bg} undefined`);
      assert.match(a, /^#[0-9a-f]{6}$/, `${fg} is an opaque colour`);
      assert.match(b, /^#[0-9a-f]{6}$/, `${bg} is an opaque colour`);
      const ratio = contrast(a, b);
      return ratio >= TEXT ? null : `${fg} ${a} on ${bg} ${b}: ${ratio.toFixed(2)}`;
    }).filter(Boolean);
    assert.deepEqual(failures, []);
  });
}

const NAMED =
  /\b(white|black|red|green|blue|yellow|gr[ae]y|silver|magenta|fuchsia|lime|cyan|aqua|purple|pink|orange)\b/i;
const LITERAL = /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;

test("the shared rules hold no colour of their own: tokens only", () => {
  const found: string[] = [];
  for (const f of STYLES)
    for (const r of rules(read(f)))
      for (const [prop, value] of declarations(r.body)) {
        const v = value.replace(/var\(--[\w-]+\)/g, "");
        if (LITERAL.test(v) || NAMED.test(v)) found.push(`${f} ${r.selector} { ${prop}: ${value} }`);
      }
  assert.deepEqual(found, []);
});

// The phone's overrides keep the boards' specificity (their `.tel9 X`, one class more than
// X): `.go X`, in the site's phone query (layout.ts PHONE_QUERY), never another breakpoint.
const PHONE_QUERY = readFileSync(new URL("../src/layout.ts", import.meta.url), "utf8").match(
  /export const PHONE_QUERY = "([^"]+)";/,
)?.[1];

test("every shared rule sits under :where(.go), or .go on the phone; keyframes are go-*", () => {
  assert.ok(PHONE_QUERY, "layout.ts PHONE_QUERY");
  const out: string[] = [];
  for (const f of STYLES) {
    const css = bare(read(f));
    assert.doesNotMatch(css, /@font-face/, `${f}: faces belong to fonts.css`);
    for (const m of css.matchAll(/@keyframes\s+([\w-]+)/g))
      if (!m[1].startsWith("go-")) out.push(`${f} @keyframes ${m[1]}`);
    for (const m of css.matchAll(/@media\s+([^{]+)\{/g))
      if (/width|height|pointer/.test(m[1]) && m[1].trim() !== PHONE_QUERY)
        out.push(`${f} @media ${m[1].trim()}`);
    for (const r of rules(css)) {
      if (r.selector.startsWith("@") || r.at.some((a) => a.startsWith("@keyframes"))) continue;
      const phone = r.at.some((a) => a === `@media ${PHONE_QUERY}`);
      for (const s of r.selector.split(","))
        if (!s.trim().startsWith(":where(.go)") && !(phone && s.trim().startsWith(".go ")))
          out.push(`${f} ${s.trim()}`);
    }
  }
  assert.deepEqual(out, []);
});

/** A selector list's selectors, « :is(a, b) » written out. */
const selectorsOf = (list: string): string[] => {
  const is = /:is\(([^()]*)\)/.exec(list);
  if (is)
    return is[1]
      .split(",")
      .flatMap((one) => selectorsOf(list.replace(is[0], () => one.trim())));
  return list.split(",").map((one) => one.trim().replace(/\s+/g, " "));
};
const compounds = (selector: string) =>
  selector.split(/\s*[>+~]\s*|\s+/).map((c) => new Set(c.match(/::?[\w-]+(\([^)]*\))?|[.#]?[\w-]+|\[[^\]]*\]|\*/g)));
/** Whether `still` matches all that `moving` matches: « .a * » and « .a .b » over « .a.x > .b ». */
const covers = (still: string, moving: string): boolean => {
  const [a, b] = [compounds(still), compounds(moving)];
  const within = (s: Set<string>, m: Set<string>) => [...s].every((x) => x === "*" || m.has(x));
  const last = a.pop() as Set<string>;
  const end = b.pop() as Set<string>;
  // « * » reaches no pseudo-element.
  if ([...end].some((x) => x.startsWith("::") && !last.has(x))) return false;
  if (!within(last, end)) return false;
  let i = 0;
  for (const compound of b) if (i < a.length && within(a[i], compound)) i++;
  return i === a.length;
};

// A « prefers-reduced-motion » rule stops what moves only when it wins: by the very selector of
// the rule that moves it, or « !important » over it. « .go-sent * » lost to « .go-sent .lg7 ».
test("every animation and transition stops when less motion is asked", () => {
  const own = readdirSync(new URL("../src/go/", import.meta.url), { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".css"))
    .map((f) => [`go/${f}`, readFileSync(new URL(`../src/go/${f}`, import.meta.url), "utf8")]);
  const sheets = [...STYLES.map((f) => [`theme/go/${f}`, read(f)]), ...own];
  const still = (r: Rule) => r.at.some((a) => /prefers-reduced-motion:\s*reduce/.test(a));
  const moving: string[] = [];
  let found = 0;
  for (const [file, css] of sheets) {
    const all = rules(css).filter((r) => !r.selector.startsWith("@"));
    const stops = all
      .filter(still)
      .flatMap((r) =>
        declarations(r.body)
          .filter(([, value]) => /^none\b/.test(value))
          .flatMap(([prop, value]) =>
            selectorsOf(r.selector).map((s) => ({ s, prop, hard: value.includes("!important") })),
          ),
      );
    for (const r of all) {
      if (still(r) || r.at.some((a) => a.startsWith("@keyframes"))) continue;
      for (const [prop, value] of declarations(r.body)) {
        const kind = /^(animation|transition)(-name|-duration)?$/.exec(prop)?.[1];
        if (!kind || /^none\b/.test(value)) continue;
        for (const s of selectorsOf(r.selector)) {
          found++;
          const stopped = stops.some(
            (x) => x.prop === kind && (x.s === s || (x.hard && covers(x.s, s))),
          );
          if (!stopped) moving.push(`${file}: ${s} { ${prop} }`);
        }
      }
    }
  }
  assert.ok(found > 20, `${found} moving rules read`);
  assert.deepEqual(moving, []);
});

// The boards draw a field's edge, and a window's, #3a3342 in light as in dark; « --frame », pale
// in light, is for what one does not act in (the (i) bubble, sheets, chips).
test("a field and its window have the one edge the boards draw", () => {
  assert.equal(light.get("--field-edge"), "#3a3342");
  assert.equal(dark.get("--field-edge"), "#3a3342");
  const drawn = [
    ["compte/reglages.css", ":where(.go) .go-compte .rgl .nmf"],
    ["modifier/ligne.css", ":where(.go) .go-modifier .ex9"],
    ["modifier/ligne.css", ":where(.go) .go-modifier .nm9 button, :where(.go) .go-modifier .pp9"],
    ["recherche/recherche.css", ":where(.go) .go-search"],
    ["recherche/recherche.css", ":where(.go) .go-search kbd"],
    ["ajouter/noms.css", ":where(.go) .go-noms .mdlg"],
    ["suivi/suivi.css", "dialog.su-dlg"],
  ];
  for (const [file, selector] of drawn) {
    const css = readFileSync(new URL(`../src/go/${file}`, import.meta.url), "utf8");
    const borders = rules(css)
      .filter((r) => r.selector.replace(/\s+/g, " ") === selector && r.at.length === 0)
      .flatMap((r) => declarations(r.body))
      .filter(([prop]) => prop === "border");
    assert.deepEqual(borders, [["border", "1px solid var(--field-edge)"]], `${file} ${selector}`);
  }
});

// A tab's count (« historique · 1 ») is the label's colour, paled: 4.5:1 still (RGAA 3.2), open
// or not. The boards pale it to 0.7, which gives 3.3 to 4.2.
test("a tab's count reads at 4.5:1, in the open tab and in the others, light and dark", () => {
  const sheets = [
    ["theme/go/kit.css", read("kit.css"), ":where(.go) .gtab button span"],
    [
      "go/fiche/fiche.css",
      readFileSync(new URL("../src/go/fiche/fiche.css", import.meta.url), "utf8"),
      ":where(.go) .go-fiche .gtab button span",
    ],
  ];
  const paled = (ink: string, ground: string, a: number) =>
    `#${[1, 3, 5]
      .map((i) => {
        const [f, g] = [ink, ground].map((c) => Number.parseInt(c.slice(i, i + 2), 16));
        return Math.round(f * a + g * (1 - a))
          .toString(16)
          .padStart(2, "0");
      })
      .join("")}`;
  const failures: string[] = [];
  for (const [file, css, selector] of sheets) {
    const rule = rules(css).filter((r) => r.selector === selector && r.at.length === 0);
    assert.equal(rule.length, 1, `${file} ${selector}`);
    const alpha = Number(new Map(declarations(rule[0].body)).get("opacity") ?? 1);
    for (const [mode, tokens] of [
      ["light", light],
      ["dark", dark],
    ] as const)
      for (const [state, ink, ground] of [
        ["other", "--action", "--bg"],
        ["open", "--on-action", "--action"],
      ]) {
        const [a, b] = [tokens.get(ink) as string, tokens.get(ground) as string];
        const ratio = contrast(paled(a, b, alpha), b);
        if (ratio < TEXT) failures.push(`${file} ${mode} ${state} tab: ${ratio.toFixed(2)}`);
      }
  }
  assert.deepEqual(failures, []);
});

test("the faces: the files the site serves, VT323 enlarged but for SVG text", () => {
  const faces = rules(read("fonts.css")).filter((r) => r.selector === "@font-face");
  const byFamily = new Map<string, Map<string, string>[]>();
  for (const f of faces) {
    const d = new Map(declarations(f.body));
    const family = (d.get("font-family") ?? "").replace(/"/g, "");
    const src = d.get("src")?.match(/url\("([^"]+)"\)/)?.[1] ?? "";
    assert.ok(existsSync(new URL(src, DIR)), `${family}: ${src} is not served`);
    byFamily.set(family, [...(byFamily.get(family) ?? []), d]);
  }
  assert.deepEqual([...byFamily.keys()].sort(), ["JetBrains Mono", "VT323", "VT323 SVG"]);
  assert.deepEqual(
    (byFamily.get("JetBrains Mono") ?? []).map((d) => d.get("font-weight")).sort(),
    ["400", "700"],
  );
  assert.equal(byFamily.get("VT323")?.[0].get("size-adjust"), "125%");
  assert.equal(byFamily.get("VT323 SVG")?.[0].has("size-adjust"), false);
  for (const [token, family] of [
    ["--font-text", "JetBrains Mono"],
    ["--font-display", "VT323"],
    ["--font-svg", "VT323 SVG"],
  ])
    assert.equal(light.get(token)?.split(",")[0].replace(/"/g, "").trim(), family, token);
});

// --- the map's names (map.css) -----------------------------------------------------------
// What theme.ts, layers.ts, basemap.ts and icons.ts read from the page, as getComputedStyle
// gives it: each var() replaced by its token's value.
const MAP = read("map.css");
const mapLight = block(':root[data-ui="go"]', MAP);
const mapDarkOwn = block(':root[data-ui="go"][data-mode="dark"]', MAP);
const computed = (tokens: Map<string, string>) => {
  const all = new Map([...tokens]);
  const value = (v: string, depth = 0): string => {
    assert.ok(depth < 8, `var() loop in ${v}`);
    return v.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
      const found = all.get(name);
      assert.ok(found !== undefined, `${name} is not defined`);
      return value(found, depth + 1);
    });
  };
  return (name: string) => {
    const v = all.get(`--${name}`);
    assert.ok(v !== undefined, `--${name} is not defined for go`);
    return value(v).toLowerCase();
  };
};
const MODES = {
  light: computed(new Map([...light, ...mapLight])),
  dark: computed(new Map([...dark, ...mapLight, ...mapDarkOwn])),
};
const HEX = /^#[0-9a-f]{6}$/;

/** Every name of the page read as a colour at run time (the list of the brief: grep theme.ts,
 * layers.ts, basemap.ts, icons.ts and stickers.ts). */
function colourNames(): string[] {
  const names: string[] = [];
  paletteFrom((n) => {
    names.push(n);
    return "#000000";
  });
  const flavour = namedFlavor("light") as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(flavour)) {
    if (typeof v === "string") names.push(`basemap-${k}`);
    else if (k === "landcover")
      for (const c of Object.keys(v as object)) names.push(`basemap-landcover-${c}`);
  }
  return [
    ...names,
    // icons.ts markInks, goInks; stickers.ts themeInks; theme.ts waterOverFields; roadedge.
    ...["map-tag", "map-tag-ink", "map-tape", "map-dots", "map-paper-dots", "map-field-dim"],
    ...["map-field-1", "map-field-2", "map-field-3", "map-maybe-ring", "map-maybe-disc"],
    ...["map-maybe-mark", "map-zone-ink", "map-hatch-ground", "map-water-shore"],
    ...["map-road-edge", "map-eye", "map-pupil"],
  ];
}

for (const [mode, v] of Object.entries(MODES)) {
  test(`go map ${mode}: every colour the map reads is defined, as #rrggbb`, () => {
    const bad = colourNames().filter((n) => !HEX.test(v(n)));
    assert.deepEqual(bad, []);
    // The sticker's shadow: a colour stickers.ts finds in a shadow (its last hex).
    assert.match(v("shadow-small"), /#[0-9a-f]{6}$/);
    assert.ok(["light", "dark"].includes(v("basemap")), "--basemap names a flavour");
    assert.equal(Number(v("map-area-opacity")), 1);
    const water = Number(v("map-water-opacity"));
    assert.ok(water > 0 && water < 1, "--map-water-opacity");
    // Go keeps the flavour's label colours (no one-colour labels: theme.labelHalo).
    assert.equal(MAP.includes("--map-label-halo-width"), false);
  });

  test(`go map ${mode}: names 4.5:1 on their halo and on the plan's grounds`, () => {
    const grounds = ["bg", "surface", "map-park", "tile"];
    const labels = [
      ["basemap-city_label", "basemap-city_label_halo"],
      ["basemap-roads_label_minor", "basemap-roads_label_minor_halo"],
      ["basemap-roads_label_major", "basemap-roads_label_major_halo"],
      ["basemap-address_label", "basemap-address_label_halo"],
      ["basemap-subplace_label", "basemap-subplace_label_halo"],
      ["map-tag-ink", "map-tag"],
    ];
    const low: string[] = [];
    for (const [fg, halo] of labels)
      for (const bg of [halo, ...(fg === "map-tag-ink" ? [] : grounds)]) {
        const r = contrast(v(fg), v(bg));
        if (r < TEXT) low.push(`${fg} on ${bg}: ${r.toFixed(2)}`);
      }
    assert.deepEqual(low, []);
  });

  test(`go map ${mode}: a street no camera films is one full line, seen on the ground and never a filmed one`, () => {
    // Its inside was the buildings' colour and its edge 1.28:1 on the ground: nobody saw it (2026-12-29).
    const road = v("map-road");
    const flavour = Object.keys(namedFlavor("light")).filter((k) =>
      /^(bridges_)?(highway|major|minor|minor_a|minor_b|minor_service|link|other)(_casing(_early|_late)?)?$/.test(k),
    );
    assert.ok(flavour.length > 20, `${flavour.length} road colours`);
    const other = [...flavour.map((k) => `basemap-${k}`), "map-street-none", "map-road-edge"]
      .filter((n) => v(n) !== road);
    assert.deepEqual(other, []);
    // The account's plan too.
    assert.equal(v("map-street-edge"), road);
    // 3:1 in dark (2026-12-31; 1.97 before); the light one was seen well enough.
    const least = mode === "dark" ? 3 : 1.55;
    assert.ok(contrast(road, v("bg")) >= least, `on the ground: ${contrast(road, v("bg")).toFixed(2)}`);
    // Buildings and squares are not streets.
    assert.ok(contrast(road, v("basemap-buildings")) >= 1.4);
    for (const lv of [1, 2, 3])
      for (const [eye, as] of Object.entries(EYES)) {
        const apart = seen(as(road), as(v(`map-level-${lv}`)));
        assert.ok(apart >= 9, `against level ${lv}, ${eye}: ${apart.toFixed(1)}`);
      }
    // The railways stay behind the streets; what is under the ground is their line, dashed.
    assert.ok(contrast(v("basemap-railway"), v("bg")) < contrast(road, v("bg")));
    for (const k of ["highway", "major", "link", "minor", "other"])
      assert.equal(v(`basemap-tunnel_${k}`), road, k);
    assert.equal(v("map-tunnel-dash"), "2 1.6");
  });

  test(`go map ${mode}: each level's ground is the boards' green over the page's ground`, () => {
    for (const [lv, alpha] of [
      [1, 0.1],
      [2, 0.28],
      [3, 0.55],
    ] as const)
      assert.equal(v(`map-field-${lv}`), over(v("cam"), alpha, v("bg")), `--map-field-${lv}`);
  });
}

test("go map: the ramp of the communes goes one way, light to dark in light, dark to light in dark", () => {
  for (const [mode, v] of Object.entries(MODES)) {
    const l = [1, 2, 3, 4, 5].map((i) => luminance(v(`map-area-${i}`)));
    for (let i = 1; i < 5; i++) {
      const step = mode === "light" ? l[i - 1] - l[i] : l[i] - l[i - 1];
      assert.ok(step > 0, `${mode}: class ${i + 1} against ${i}`);
    }
  }
});

/** A colour as each eye has it: the three dichromacies simulated in linear light (Machado, Oliveira
 * and Fernandes 2009, severity 1). */
const dichromat = (m: number[]) => (hex: string): string => {
  const lin = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return `#${[0, 3, 6]
    .map((i) => Math.min(1, Math.max(0, m[i] * lin[0] + m[i + 1] * lin[1] + m[i + 2] * lin[2])))
    .map((c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055))
    .map((c) => Math.round(c * 255).toString(16).padStart(2, "0"))
    .join("")}`;
};
const EYES: Record<string, (hex: string) => string> = {
  everyone: (hex) => hex,
  protanopia: dichromat([0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998]),
  deuteranopia: dichromat([0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881]),
  tritanopia: dichromat([1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039]),
};

/** The distance the eye sees between two colours: OKLab's, × 100. */
function seen(a: string, b: string): number {
  const lab = (hex: string): [number, number, number] => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  };
  const [p, q] = [lab(a), lab(b)];
  return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

test("go map: two neighbouring classes of communes are told apart at a glance", () => {
  // The first boards' light classes 4 and 5 were 1.2 apart: one green for both (2026-12-22).
  for (const [mode, v] of Object.entries(MODES))
    for (let i = 1; i < 5; i++) {
      const d = seen(v(`map-area-${i}`), v(`map-area-${i + 1}`));
      assert.ok(d >= 9, `${mode}: classes ${i} and ${i + 1}: ${d.toFixed(1)}`);
    }
});

test("go map: under the vignette, at the very corner, a class reads as itself and no other", () => {
  // At 55 % in dark, « 5–15 » in a corner was « < 5 % » in the middle (2026-12-22).
  const alphas = [...TOKENS.matchAll(/--map-vignette: rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/g)];
  assert.equal(alphas.length, 2);
  Object.values(MODES).forEach((v, m) => {
    const [r, g, b, alpha] = alphas[m].slice(1).map(Number);
    const under = (hex: string) =>
      `#${[r, g, b]
        .map((ink, i) => {
          const c = Number.parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
          return Math.round(c * (1 - alpha) + ink * alpha)
            .toString(16)
            .padStart(2, "0");
        })
        .join("")}`;
    const ramp = [1, 2, 3, 4, 5].map((i) => v(`map-area-${i}`));
    ramp.forEach((c, i) => {
      const near = ramp.map((x) => seen(under(c), x));
      assert.equal(near.indexOf(Math.min(...near)), i, `mode ${m}, class ${i + 1}: ${near}`);
    });
  });
});

test("go map: a change of mode maps each colour of the map to one, both ways", () => {
  const palettes = Object.fromEntries(
    Object.entries(MODES).map(([m, v]) => [m, paletteFrom((n) => v(n))]),
  );
  for (const [from, to] of [
    ["light", "dark"],
    ["dark", "light"],
  ]) {
    const clashes: string[] = [];
    colourMap(palettes[from], palettes[to], (c, a, b) => clashes.push(`${c}: ${a} / ${b}`));
    assert.deepEqual(clashes, [], `${from} to ${to}`);
  }
});
