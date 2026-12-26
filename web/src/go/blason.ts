// The shield of a place without a coat of arms (board G-Icones, « écu sans blason ») holds the
// place's initial: the first letter of its proper name, the article left out (« Le Neubourg »
// is N), its accent kept (« Évreux » is É, which the site's VT323 draws). Pure:
// tests/go-blason.test.ts.

const ARTICLE = /^\s*(?:(?:le|la|les)\s+|l['’]\s*)/i;

/** The initial in capitals, "" when the name gives no letter (not read yet, a code). */
export function initial(name: string | null | undefined): string {
  const first = (name ?? "").replace(ARTICLE, "").trim().charAt(0);
  return /\p{L}/u.test(first) ? first.toLocaleUpperCase("fr-FR") : "";
}

/** What a shield shows: the initial from its first draw, the image in its place once it has
 * arrived (`src` undefined while asked, null without one). */
export function shield(src: string | null | undefined, name: unknown) {
  return { src, empty: !src, letter: src ? "" : initial(typeof name === "string" ? name : "") };
}
