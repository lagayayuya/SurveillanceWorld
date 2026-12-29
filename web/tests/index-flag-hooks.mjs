// Module hooks for tests/index-flag-sheets.ts (module.register): the sheets' modules as Vite reads
// them, under node — a relative specifier without an extension is its .ts file, and the catalogue
// (src/locales/fr.json, imported without an import attribute) a module of its own.
import { readFileSync } from "node:fs";

export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (e) {
    // « ./theme » is theme.ts, beside the folder of that name.
    const missing = ["ERR_MODULE_NOT_FOUND", "ERR_UNSUPPORTED_DIR_IMPORT"].includes(e?.code);
    if (missing && /^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier))
      return next(`${specifier}.ts`, context);
    throw e;
  }
}

export async function load(url, context, next) {
  if (url.startsWith("file:") && url.endsWith(".json"))
    return {
      format: "module",
      source: `export default ${readFileSync(new URL(url), "utf8")};`,
      shortCircuit: true,
    };
  // A module's styles are the page's business.
  if (url.startsWith("file:") && url.endsWith(".css"))
    return { format: "module", source: "", shortCircuit: true };
  // A template read as its text (Vite's « ?raw »).
  if (url.startsWith("file:") && url.endsWith("?raw"))
    return {
      format: "module",
      source: `export default ${JSON.stringify(readFileSync(new URL(url), "utf8"))};`,
      shortCircuit: true,
    };
  return next(url, context);
}
