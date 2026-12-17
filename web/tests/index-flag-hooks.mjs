// Module hooks for tests/index-flag-sheets.ts (module.register): the sheets' modules as Vite reads
// them, under node — a relative specifier without an extension is its .ts file, and the catalogue
// (src/locales/fr.json, imported without an import attribute) a module of its own.
import { readFileSync } from "node:fs";

export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (e) {
    if (e?.code === "ERR_MODULE_NOT_FOUND" && /^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier))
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
  return next(url, context);
}
