// The written pages (pipeline/lacarte_pages/) in the build a bench serves, as a deploy puts them:
// made once per build, by the local gate or by the first bench that needs them.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DIST, WEB } from "./dist.mjs";

export function writePages(dist = DIST) {
  if (existsSync(join(dist, "sitemap.xml"))) return;
  const work = mkdtempSync(join(tmpdir(), "lacarte-pages-"));
  try {
    const site = ["--site", "https://surveillance.example", "--dist", dist, "--work", work];
    execFileSync("uv", ["run", "lacarte-pages", "ecrire", "--region", "ci", ...site], {
      cwd: resolve(WEB, ".."),
      stdio: ["ignore", "ignore", "inherit"],
    });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
