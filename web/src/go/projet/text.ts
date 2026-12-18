// « le projet »'s texts as the boards write them (V-Projet-carte): a catalogue text holds its
// underlined words between brackets (« [Big Data] », the boards' <u>), and the contact link as
// `{mail}`, given here as a link to the site's address, or as its bare word in a build without
// one (legal/contact.ts). Pure: tests/go-projet.test.ts.
import type { RichItem } from "../dc.ts";

/** `text`'s bracketed words underlined (a span `.u`), the rest as it is; `{mail}` becomes
 * `mail` (a node the caller made, or its word). */
export function marked(text: string, mail: RichItem | null = null): RichItem[] {
  const out: RichItem[] = [];
  for (const part of text.split(/(\[[^\]]+\]|\{mail\})/)) {
    if (!part) continue;
    if (part === "{mail}") {
      if (mail) out.push(mail);
    } else if (part.startsWith("[") && part.endsWith("]"))
      out.push({ span: part.slice(1, -1), cls: "u" });
    else out.push(part);
  }
  return out;
}

/** The contact link of section 01: a mailto: link on `word` when the build has an address,
 * else the word alone (the sentence still reads). */
export function mailLink(address: string, word: string): RichItem {
  return address ? { a: { href: `mailto:${address}`, text: word, cls: "u" } } : word;
}

/** Paragraphs joined as the boards write them in one <p>: an empty line between two. */
export function joined(parts: RichItem[][], gap = 2): RichItem[] {
  const out: RichItem[] = [];
  parts.forEach((p, i) => {
    if (i > 0) for (let k = 0; k < gap; k++) out.push({ br: true });
    out.push(...p);
  });
  return out;
}

/** A figure of points as the boards print it: « +20 ». */
export const plus = (n: number): string => `+${n}`;
