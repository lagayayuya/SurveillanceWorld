// The legal pages' texts as rich values (go/dc.ts): a paragraph's placeholders (legal/index.ts
// template()) made links or words, and the coats of arms' credits as rows. Pure:
// tests/go-pages.test.ts.
import type { BlasonCredit, BlasonCredits } from "../data.ts";
import type { RichItem } from "../dc.ts";

export type LegalEnv = {
  /** The build's contact address ("" without one: `fallback` said instead). */
  contact: string;
  fallback: string;
  /** The publisher's identity the API gives, or null. */
  publisher: string | null;
  /** Outward links: their address and their words (« ↗ » added, grammar 3). */
  out: Record<string, { href: string; text: string }>;
  /** A page of the four: its address and its name. */
  page(slug: string): { href: string; text: string } | null;
};

/** An outward link: « ↗ » seen, the words alone said. */
export const outward = (href: string, text: string): RichItem => ({
  a: { href, text: `${text} ↗`, label: text },
});

/** `text` with its placeholders ({contact}, {publisher}, {cnil}, {osm}, {notices}, a page's
 * slug) as links or words; an unknown one stays as written. */
export function legalRich(text: string, env: LegalEnv): RichItem[] {
  const out: RichItem[] = [];
  for (const part of text.split(/(\{[a-z-]+\})/)) {
    if (!part) continue;
    const name = /^\{([a-z-]+)\}$/.exec(part)?.[1];
    if (!name) out.push(part);
    else if (name === "contact")
      out.push(
        env.contact ? { a: { href: `mailto:${env.contact}`, text: env.contact } } : env.fallback,
      );
    else if (name === "publisher") out.push(env.publisher ?? "");
    else if (env.out[name]) out.push(outward(env.out[name].href, env.out[name].text));
    else {
      const p = env.page(name);
      out.push(p ? { a: { href: p.href, text: p.text } } : part);
    }
  }
  return out;
}

export type CreditRow = { key: string; credit: BlasonCredit };

/** Every credit, the départements first, then the communes, each by code; only those whose
 * links are https addresses (anything else is not shown). */
export function creditRows(c: BlasonCredits | null): CreditRow[] {
  if (!c) return [];
  const ok = (x: BlasonCredit | undefined): x is BlasonCredit =>
    !!x &&
    typeof x.file === "string" &&
    /^https:\/\//.test(x.page ?? "") &&
    (x.source === "armorial" ||
      (typeof x.licence === "string" && /^https:\/\//.test(x.licence_url ?? "")));
  const rows: CreditRow[] = [];
  for (const kind of ["d", "c"] as const) {
    const set = c[kind];
    if (!set || typeof set !== "object") continue;
    for (const code of Object.keys(set).sort())
      if (ok(set[code])) rows.push({ key: `${kind}${code}`, credit: set[code] });
  }
  return rows;
}

/** Lower case, without accents nor ligatures, dashes, apostrophes and underscores as spaces. */
const folded = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/[-_'’]/g, " ");

/** The rows holding every word of `query`: in the place's name or code, the file's title, the
 * author or the licence. All of them without a word. */
export function searchCredits(rows: CreditRow[], query: string): CreditRow[] {
  const words = folded(query).split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((r) => {
    const c = r.credit;
    const from = c.source === "armorial" ? "armorial de france" : c.licence;
    const text = folded(`${c.place ?? ""} ${c.file} ${c.author ?? ""} ${from} ${r.key.slice(1)}`);
    return words.every((w) => text.includes(w));
  });
}

/** The place a row is of: « Vernon (27) », « Eure (département) »; "" without a name. */
function placeOf(row: CreditRow, departement?: (name: string) => string): string {
  const name = row.credit.place;
  if (!name) return "";
  if (row.key.startsWith("d")) return departement ? departement(name) : name;
  const insee = row.key.slice(1);
  return `${name} (${insee.slice(0, insee.startsWith("97") ? 3 : 2)})`;
}

/** A credit's row: « {place} — {file} — {author} — {licence} ↗ — page Commons ↗ — image
 * modifiée », the author only where the licence asks for the name; a drawing of Armorial de
 * France is credited to the site, with its page (the place names it: the site writes names in
 * capitals). */
export function creditRich(
  row: CreditRow,
  words: {
    commons: string;
    modified: string;
    armorial?: string;
    armorialModified?: string;
    departement?: (name: string) => string;
  },
): RichItem[] {
  const c = row.credit;
  const where = placeOf(row, words.departement);
  if (c.source === "armorial")
    return [
      `${where || c.file} — `,
      outward(c.page, words.armorial ?? ""),
      ` — ${words.armorialModified}`,
    ];
  const title = [where, c.file.replace(/^File:/, "")].filter(Boolean).join(" — ");
  return [
    typeof c.author === "string" && c.author ? `${title} — ${c.author} — ` : `${title} — `,
    outward(c.licence_url ?? "", c.licence ?? ""),
    " — ",
    outward(c.page, words.commons),
    ` — ${words.modified}`,
  ];
}
