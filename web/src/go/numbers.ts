// Numbers as every screen of Surveillance Go writes them: French, the thousands kept together by
// a no-break space the display font holds. Intl writes a narrower one (U+202F) that VT323 does
// not: a phone drew it from another font, wider than a digit, and the figure left its box
// (2026-12-22).
const writer = (decimals: number) => {
  const f = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: decimals });
  return (n: number): string => f.format(n).replace(/\u202f/g, "\u00a0");
};
/** « 2 210 », rounded. */
export const int = writer(0);
/** « 2,6 »: one decimal at most. */
export const dec = writer(1);

/** The class a figure of `text` needs to hold in a four-column summary (compte.css .s9): five
 * signs and more are drawn smaller, « 2 210 » not over its neighbour. */
export const figureClass = (text: string): string =>
  text.length < 5 ? "" : ` w${Math.min(text.length, 7)}`;
