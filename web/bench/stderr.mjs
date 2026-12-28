// What a bench lets through of what its servers write on stderr (states/harness.mjs,
// smoke-participate.mjs).
import { createInterface } from "node:readline";

/** A server's stderr shown: `all` of it, or the API's own failures alone, « unhandled <class> on
 * <route> » (lacarte.api.app's guard, which writes no value there): the page only says that the
 * server is down. By whole lines: a pipe cuts them anywhere. */
export function showStderr(child, all) {
  if (all) child.stderr.on("data", (d) => process.stderr.write(d));
  else
    createInterface({ input: child.stderr }).on("line", (line) => {
      if (line.startsWith("unhandled ")) process.stderr.write(`${line}\n`);
    });
}
