// « le projet »'s drawings (src/go/projet/projet.css): each one's edge or fill is told from the
// card it is drawn on by 3:1 at least (WCAG 2.x 1.4.11, RGAA 3.3), in light and in dark.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = (f: string) =>
  readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const VIEW = src("go/projet/projet.css");
const TOKENS = src("theme/go/tokens.css");

/** The colours of the theme: the light block, then the dark one's over it. */
const themes = (() => {
  const blocks = [...TOKENS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    head: m[1],
    vars: [...m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((v) => [v[1], v[2].trim()] as const),
  }));
  const light = new Map(blocks.filter((b) => !/dark/.test(b.head)).flatMap((b) => b.vars));
  const dark = new Map([...light, ...blocks.filter((b) => /dark/.test(b.head)).flatMap((b) => b.vars)]);
  return { light, dark };
})();

/** What a rule of the view declares, by its selector after `.go-projet `. */
function declared(selector: string, property: string): string {
  const head = `:where(.go) .go-projet ${selector} {`;
  const at = VIEW.indexOf(head);
  assert.ok(at >= 0, `no rule ${selector}`);
  const body = VIEW.slice(at + head.length, VIEW.indexOf("}", at));
  const found = body.match(new RegExp(`(?:^|[;\\s])${property}\\s*:\\s*([^;]+);`));
  assert.ok(found, `${selector}: no ${property}`);
  return found[1];
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

/** The drawings, and the property that sets each one's shape off its card. */
const DRAWN: [name: string, selector: string, property: string][] = [
  ["the density's swatches", ".ramp .sw", "border-color"],
  ["the gauge's empty cells", ".gco .bar7 i", "box-shadow"],
  ["the gauge's full cells", ".gco .bar7 i.on", "background"],
  ["the three ranges", ".rng i", "box-shadow"],
  ["the details' frames", ".zm .vis .fl span", "border"],
  ["the timeline, online", ".tl4 .tr.a", "background"],
  ["the timeline, to come", ".tl4 .nd.b::before", "box-shadow"],
];

for (const [mode, tokens] of Object.entries(themes))
  for (const [name, selector, property] of DRAWN)
    test(`${mode}: ${name}, 3:1 on the card`, () => {
      const colour = declared(selector, property).match(/var\((--[\w-]+)\)/)?.[1];
      assert.ok(colour, `${selector}: ${property} is a token's colour`);
      const ratio = contrast(tokens.get(colour) as string, tokens.get("--surface") as string);
      assert.ok(ratio >= 3, `${colour}: ${ratio.toFixed(2)}:1`);
    });

test("the three ranges wear the map's three colours, a lighter one for a lesser reach", () => {
  assert.equal(declared(".rng i", "background"), "var(--cam)");
  assert.equal(declared(".rng i.b", "background"), "var(--map-ramp-4)");
  assert.equal(declared(".rng i.c", "background"), "var(--map-ramp-3)");
});
