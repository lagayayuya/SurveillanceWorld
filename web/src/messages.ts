// A message's placeholders and plurals filled in ({name}, {n, plural, =0 {...} one {# ...} other
// {# ...}}): the catalogue's grammar, apart from the catalogue itself, so that a page that ships
// only its own keys (the register, registre/i18n.ts) shares the rules without the map's 1 600 keys.
const plurals = new Intl.PluralRules("fr");
const format = new Intl.NumberFormat("fr", { maximumFractionDigits: 1 });
// The thousands' space the display fonts hold (go/numbers.ts): Intl's is a narrower one.
const numbers = { format: (n: number) => format.format(n).replace(/\u202f/g, "\u00a0") };

export function render(template: string, params: Record<string, string | number> = {}): string {
  return template
    .replace(/\{(\w+), plural, ((?:[^{}]|\{[^{}]*\})*)\}/g, (_, name: string, body: string) => {
      // A number given as it is written (« 1 234 », go/numbers.ts) chooses its form too; what
      // is no number (« … ») takes « other » and is said as it is.
      const written = String(params[name] ?? "");
      const n = written ? Number(written.replace(/\s/g, "").replace(",", ".")) : Number.NaN;
      const cases = Object.fromEntries(
        [...body.matchAll(/(=\d+|\w+) \{([^{}]*)\}/g)].map((m) => [m[1], m[2]]),
      );
      const chosen = cases[`=${n}`] ?? cases[plurals.select(n)] ?? cases.other ?? "";
      return chosen.replace(/#/g, Number.isNaN(n) ? written : numbers.format(n));
    })
    .replace(/\{(\w+)\}/g, (_, name: string) => {
      const v = params[name];
      return typeof v === "number" ? numbers.format(v) : String(v ?? "");
    });
}
