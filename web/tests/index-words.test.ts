// A build without the index says nothing of it: every string it ships is read (scripts/index-keys.ts
// is what vite.config.ts filters the catalogue with).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { shipped } from "../scripts/index-keys.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const FR = JSON.parse(read("../src/locales/fr.json")) as Record<string, string>;

/** The register, its drones, its graph, its contracts and its acts. */
const INDEX =
  /(?<!\p{L})(registres?|index|graphes?|drones?|SIREN|marchés?|contrats?|appels? d.offres|arrêtés? (?:des?|du|préfector)|préfectures?|qui achète)(?!\p{L})/iu;
/** The team's journal says what was decided in the register's days: read on /revue alone. */
const JOURNAL = /^(review\.feed|go\.suivi\.team)\.registre_(accept|refuse)$/;

test("without the index, no string of the site speaks of it nor of its graph", () => {
  const out = shipped(FR, false);
  assert.ok(Object.keys(out).length > 2000);
  assert.deepEqual(
    Object.entries(out)
      .filter(([k, v]) => INDEX.test(v) && !JOURNAL.test(k))
      .map(([k, v]) => `${k}: ${v}`),
    [],
  );
});

test("with the index its words are there, the register's own frame's never", () => {
  const out = shipped(FR, true);
  assert.ok("go.shell.register" in out && "door.registre.title" in out === "door.registre.title" in FR);
  assert.ok(!Object.keys(out).some((k) => k.startsWith("registre.")));
});

test("the build filters its catalogue with that very list", () => {
  const config = read("../vite.config.ts");
  assert.match(config, /import \{ shipped \} from "\.\/scripts\/index-keys\.ts"/);
  assert.match(config, /JSON\.stringify\(shipped\(JSON\.parse\(code\)/);
});
