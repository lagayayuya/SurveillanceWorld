// The Surveillance Go theme (src/theme/go/): its entry imports every file of its folder once,
// in the cascade's order; every variable its rules read is a token, defined in light, and in
// dark too when it holds a colour; its text colours meet 4.5:1 (WCAG 2.x, RGAA 3.2) on its
// grounds in light and in dark; its shared rules hold no colour of their own (tokens only)
// and sit under :where(.go), so that they never touch a punk screen; every animation stops
// when the system asks for less motion; its faces are the files the site serves.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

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
/** The custom properties of the top-level rule `selector` of tokens.css. */
function block(selector: string): Map<string, string> {
  const found = rules(TOKENS).filter((r) => r.selector === selector && r.at.length === 0);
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
  assert.deepEqual(FILES, ["tokens.css", "fonts.css", "base.css", "kit.css"]);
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

test("every animation and transition stops when less motion is asked", () => {
  const all = STYLES.flatMap((f) => rules(read(f)));
  const still = (r: Rule) => r.at.some((a) => /prefers-reduced-motion:\s*reduce/.test(a));
  const stopped = new Map<string, Set<string>>();
  for (const r of all.filter(still))
    for (const [prop, value] of declarations(r.body))
      if (/^(animation|transition)$/.test(prop) && /^none\b/.test(value))
        stopped.set(r.selector, (stopped.get(r.selector) ?? new Set()).add(prop));
  const moving: string[] = [];
  for (const r of all) {
    if (still(r) || r.selector.startsWith("@") || r.at.some((a) => a.startsWith("@keyframes")))
      continue;
    for (const [prop, value] of declarations(r.body)) {
      const kind = prop.startsWith("animation") ? "animation" : prop.startsWith("transition") ? "transition" : null;
      if (!kind || /^none\b/.test(value)) continue;
      if (!stopped.get(r.selector)?.has(kind)) moving.push(`${r.selector} { ${prop} }`);
    }
  }
  assert.deepEqual(moving, []);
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
