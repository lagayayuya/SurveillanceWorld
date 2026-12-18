// The index's setting (SITE_INDEX; src/index-flag.ts): one boolean, read from one constant that
// vite.config.ts alone defines from VITE_SITE_INDEX; the index's code asked only through that
// module's loaders (the map's register host aside: registre/entree.ts, which the bundler empties
// without the index), so that an off build emits none of it; and the map's sheets without it: no
// « Combien en manque-t-il ? », no doors, no link to the register, no figure of its own, no file
// asked — with it, all of them as before (tests/index-flag-sheets.ts, run once per setting).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(WEB, "src");

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? files(join(dir, d.name)) : /\.(ts|js)$/.test(d.name) ? [join(dir, d.name)] : [],
  );
}
const source = files(SRC).map((f) => ({ path: relative(WEB, f), text: readFileSync(f, "utf8") }));

test("one source: VITE_SITE_INDEX read by vite.config.ts alone, its constant by src/index-flag.ts alone", () => {
  const config = readFileSync(join(WEB, "vite.config.ts"), "utf8");
  assert.match(config, /const INDEX = process\.env\.VITE_SITE_INDEX === "on";/);
  assert.match(config, /__SITE_INDEX__: JSON\.stringify\(INDEX\)/);
  for (const { path, text } of source)
    if (path !== "src/index-flag.ts") assert.doesNotMatch(text, /VITE_SITE_INDEX|__SITE_INDEX__/, path);
});

// The index's own modules: the register's folder, the camera sheet's gap block, /revue's
// « Registre ». Asked by no other module but the flag's loaders (a static import would put them in
// the map's or /revue's bundle; a dynamic import elsewhere would emit their chunks in an off build),
// and the map's page's static import of registre/entree.ts, which vite.config.ts replaces by an
// empty module without the index (static: loaded later, a drone view opened cold in WebKit read
// the theme's tokens before they applied, now and then).
const OWN = /^src\/(registre\/|cameragap\.ts$|review\/registre(-value)?\.ts$)/;
const ENTRY = "src/registre/entree.ts";
const IMPORTS = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;

/** A relative specifier's file, as Vite finds it (its .ts, or its folder's index.ts). */
function target(from: string, spec: string): string {
  const abs = resolve(dirname(join(WEB, from)), spec);
  const file = /\.\w+$/.test(abs)
    ? abs
    : existsSync(`${abs}.ts`)
      ? `${abs}.ts`
      : join(abs, "index.ts");
  return relative(WEB, file);
}

test("the index's modules are asked by the flag's loaders alone", () => {
  let seen = 0;
  for (const { path, text } of source) {
    if (OWN.test(path) || path === "src/index-flag.ts") continue;
    text.split("\n").forEach((code, line) => {
      if (/^\s*(\/\/|\*)/.test(code) || /^\s*import\s+type\b/.test(code)) return;
      for (const m of code.matchAll(IMPORTS)) {
        if (!m[1].startsWith(".")) continue;
        seen++;
        const to = target(path, m[1]);
        if (path === "src/main.ts" && to === ENTRY) continue;
        // The template engine: no register-specific dependency, read by the suivi until it
        // moves to src/go/dc.ts.
        if (to === "src/registre/dc.ts") continue;
        assert.ok(!OWN.test(to), `${path}:${line + 1} imports ${m[1]}`);
      }
    });
  }
  assert.ok(seen > 200, `${seen} imports read`);
  // the rule's own check: /revue's « Registre » named as its module would be
  assert.equal(target("src/review/main.ts", "./registre"), "src/review/registre.ts");
  const flag = readFileSync(join(SRC, "index-flag.ts"), "utf8");
  for (const m of ["./cameragap.ts", "./review/registre.ts"])
    assert.ok(flag.includes(`import("${m}")`), m);
  // the entry: hote.ts re-exported, emptied by the build without the index
  assert.equal(readFileSync(join(WEB, ENTRY), "utf8").match(/^export .*$/gm)?.join(), 'export * from "./hote.ts";');
  const config = readFileSync(join(WEB, "vite.config.ts"), "utf8");
  assert.match(config, /const REGISTRE_ENTRY = resolve\(import\.meta\.dirname, "src\/registre\/entree\.ts"\);/);
  assert.match(config, /if \(INDEX \|\| !source\.includes\("registre\/entree"\)\) return null;/);
  assert.match(config, /load: \(id\) => \(id === ABSENT \? "export \{\};" : null\)/);
});

test("outside a build the setting is off: no loader asks anything", async () => {
  const flag = await import("../src/index-flag.ts");
  assert.equal(flag.SITE_INDEX, false);
  assert.equal(flag.loadCameraGap(), null);
  assert.equal(flag.loadReviewRegistre(), null);
});

type Sheet = { classes: string[]; hrefs: string[]; figures: number; text: string };
type Run = {
  index: boolean;
  loaders: boolean[];
  asked: string[];
  commune: Sheet;
  departement: Sheet;
};
function run(index: "on" | "off"): Run {
  const r = spawnSync(
    process.execPath,
    ["--experimental-strip-types", "--no-warnings", join(WEB, "tests", "index-flag-sheets.ts")],
    { cwd: WEB, env: { ...process.env, INDEX: index }, encoding: "utf8", timeout: 60_000 },
  );
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as Run;
}

const REGISTER_PARTS = ["gap", "gap-cta", "doors", "rdoor", "dr"];

test("off: the sheets without the register — no gap block, no door, no link, no file asked", () => {
  const off = run("off");
  assert.equal(off.index, false);
  assert.deepEqual(off.loaders, [false, false]);
  assert.deepEqual(off.asked, []);
  for (const sheet of [off.commune, off.departement]) {
    for (const c of REGISTER_PARTS) assert.ok(!sheet.classes.includes(c), c);
    assert.deepEqual(
      sheet.hrefs.filter((h) => h.includes("registre")),
      [],
    );
    assert.doesNotMatch(sheet.text, /registre|drone|arrêté|autorisées|manque-t-il/i);
  }
  // the commune's three figures, its ratio « non lu » (no population without the file)
  assert.equal(off.commune.figures, 3);
  assert.match(off.commune.text, /non lupour 1\s000 hab\./);
  // the département: its cameras alone, neither its acts nor its drones
  assert.equal(off.departement.figures, 1);
  assert.doesNotMatch(off.departement.text, /Où sont-elles/);
});

test("on: the sheets as before — the gap block, the two doors, the register's links and figures", () => {
  const on = run("on");
  assert.equal(on.index, true);
  assert.deepEqual(on.loaders, [true, true]);
  assert.deepEqual(on.asked, ["http://localhost/data/registre/departement/69.json"]);
  for (const c of ["gap", "gap-cta", "doors", "rdoor"]) assert.ok(on.commune.classes.includes(c), c);
  assert.deepEqual(on.commune.hrefs, [
    "/registre/commune/69123",
    "/registre/commune/69123/carte",
    "/registre/commune/69123",
  ]);
  assert.match(on.commune.text, /combien en manque-t-il/);
  assert.match(on.commune.text, /4,1pour 1\s000 hab\.\s·\s1er sur 2 de la Métropole/);
  assert.equal(on.departement.figures, 3);
  assert.ok(on.departement.hrefs.includes("/registre/communes?dep=69"));
  assert.ok(on.departement.hrefs.includes("/registre/departement/69"));
  assert.match(on.departement.text, /Où sont-elles/);
});
