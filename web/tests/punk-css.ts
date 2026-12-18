// The punk theme's rules as their authors wrote them, for the tests that name them. Since
// Surveillance Go took the page (html[data-ui="go"]), punk applies inside any element marked
// data-ui="punk" (the old screens, go/legacy/scope.ts): `:root[data-ui="punk"] #sheet .x` reads
// `#sheet:is([data-ui="punk"], [data-ui="punk"] *):is(:root, *) .x` in theme/punk/, and the tokens'
// `:root[data-ui="punk"]` reads `[data-ui="punk"]:is(:root, *)`. `unscoped` gives the first form
// back, each selector on one line (whitespace collapsed), so that a rule keeps its test's name.

const ON = (a: string) => `:is\\(\\[${a}\\], \\[${a}\\] \\*\\)`;
const EXTRA = new RegExp(ON('(data-mode="dark"|data-page-zoomed)'), "g");
const EXTRAS = `((?:${ON('(?:data-mode="dark"|data-page-zoomed)')})*)`;
const TOKENS = new RegExp(`^\\[data-ui="punk"\\]${EXTRAS}:is\\(:root, \\*\\)$`);
const MARK = new RegExp(`:is\\(\\[data-ui="punk"\\], \\[data-ui="punk"\\] \\*\\)${EXTRAS}:is\\(:root, \\*\\)`);

const root = (extras: string) =>
  `:root[data-ui="punk"]${extras.replace(EXTRA, (_m, a: string) => `[${a}]`)}`;

/** One selector of a list, back to its `:root[data-ui="punk"] …` form. */
export function unscopedSelector(selector: string): string {
  const s = selector
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\( /g, "(")
    .replace(/ \)/g, ")");
  const tokens = TOKENS.exec(s);
  if (tokens) return root(tokens[1]);
  const mark = MARK.exec(s);
  if (!mark) return s;
  return `${root(mark[1])} ${s.replace(MARK, "")}`;
}

/** Split a selector list at its top-level commas (not those inside :is() or :not()). */
function selectors(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const c of list) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

/** The stylesheet with every punk selector list back in its first form. */
export function unscoped(css: string): string {
  return css.replace(/([^{};]+)\{/g, (whole, prelude: string) => {
    // The comment before a rule stays as it is.
    const end = prelude.lastIndexOf("*/") + 1;
    const lead = end > 0 ? prelude.slice(0, end + 1) : "";
    const list = prelude.slice(lead.length);
    if (!list.includes('[data-ui="punk"]') || list.trim().startsWith("@")) return whole;
    const space = list.match(/^\s*/)?.[0] ?? "";
    return `${lead}${space}${selectors(list).map(unscopedSelector).join(", ")} {`;
  });
}
