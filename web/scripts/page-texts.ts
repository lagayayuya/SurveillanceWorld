// The pages of text as HTML, for the pages the deploy writes (pipeline/lacarte_pages/pages.py, which
// runs this and reads JSON on its output): « le projet » and the four of legal/pages.ts, each paragraph
// the catalogue's, its links resolved as the screens resolve them. Nothing of the publisher here: the
// screen says it from the API (GET /api/config), a page an engine keeps does not.
//   node scripts/page-texts.ts   (VITE_CONTACT_EMAIL, VITE_SITE_INDEX as the build's; ARMORIAL=on when
//                                 drawings of Armorial de France are among the coats of arms)
import { readFileSync } from "node:fs";
import type { RichItem } from "../src/go/dc.ts";
import { type LegalEnv, legalRich } from "../src/go/pages/text.ts";
import { TEXTS } from "../src/go/paths.ts";
import { mailLink, marked } from "../src/go/projet/text.ts";
import { isSlug, page, type Slug, shownSections } from "../src/legal/pages.ts";

const FR = JSON.parse(
  readFileSync(new URL("../src/locales/fr.json", import.meta.url), "utf8"),
) as Record<string, string>;
const CONTACT = process.env.VITE_CONTACT_EMAIL ?? "";
const app = FR["app.name"];
const say = (key: string): string => {
  const text = FR[key];
  if (text === undefined) throw new Error(`page-texts: no "${key}" in fr.json`);
  return text.replaceAll("{app}", app);
};
const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const plain = (items: RichItem[]): string =>
  items
    .map((i) =>
      typeof i === "string"
        ? i
        : i && typeof i === "object" && "a" in i
          ? String(i.a.text).replace(/ ↗$/, "")
          : i && typeof i === "object" && "span" in i
            ? String(i.span)
            : "",
    )
    .join("");
const rich = (items: RichItem[]): string =>
  items
    .map((i) => {
      if (typeof i === "string") return esc(i);
      if (i && typeof i === "object" && "a" in i)
        return `<a href="${esc(String(i.a.href))}">${esc(String(i.a.text))}</a>`;
      return i && typeof i === "object" && "span" in i ? esc(String(i.span)) : "";
    })
    .join("");
const p = (html: string): string => `<p>${html}</p>`;
const h = (n: 1 | 2 | 3, key: string): string => `<h${n}>${esc(say(key))}</h${n}>`;

const pathOf = (slug: Slug): string =>
  Object.keys(TEXTS).find((path) => TEXTS[path][1] === slug) as string;
const env: LegalEnv = {
  contact: CONTACT,
  fallback: say("legal.contact.fallback"),
  publisher: null,
  out: {
    cnil: { href: "https://www.cnil.fr/fr/plaintes", text: say("legal.link.cnil") },
    osm: { href: "https://www.openstreetmap.org/copyright", text: say("legal.link.osm") },
    notices: { href: "/licences.txt", text: say("legal.link.notices") },
  },
  page: (slug) =>
    isSlug(slug) ? { href: pathOf(slug), text: say(`${page(slug).key}.nav`) } : null,
};

const links = (list: [href: string, text: string][]): string =>
  `<ul class="txl">${list.map(([href, text]) => `<li><a href="${esc(href)}">${esc(text)}</a></li>`).join("")}</ul>`;
const others = (path: string): string =>
  links([
    ["/", say("lieu.link.map")],
    ...Object.keys(TEXTS)
      .filter((x) => x !== path)
      .map((x): [string, string] => [
        x,
        x === "/projet" ? say("go.projet.page") : say(`${page(TEXTS[x][1] as Slug).key}.title`),
      ]),
  ]);

function legal(path: string, slug: Slug) {
  const { key } = page(slug);
  const sections = shownSections(page(slug), {
    open: true,
    publisher: false,
    publish: false,
    index: process.env.VITE_SITE_INDEX === "on",
    armorial: process.env.ARMORIAL === "on",
  });
  // The page's first words, but no mail address in what an engine shows.
  const first = say(sections[0].paragraphs[0].key);
  return {
    path,
    name: say(`${key}.title`),
    title: `${say(`${key}.title`)} · ${app}`,
    description: first.includes("{contact}")
      ? say("app.description")
      : plain(legalRich(first, env)),
    html: [
      h(1, `${key}.title`),
      ...sections.flatMap((s) => [
        ...(FR[`${s.key}.h`] ? [h(2, `${s.key}.h`)] : []),
        ...s.paragraphs.map((x) => p(rich(legalRich(say(x.key), env)))),
      ]),
      others(path),
    ].join("\n"),
  };
}

function projet() {
  const k = (name: string) => `go.projet.${name}`;
  const mail = mailLink(CONTACT, say(k("why.mail")));
  const own = (n: number) => rich(marked(say(k(`why.${n}`)), mail));
  const part = (title: string, text: string) => [h(3, k(title)), p(esc(say(k(text))))];
  return {
    path: "/projet",
    name: say(k("page")),
    title: `${say(k("page"))} · ${app}`,
    description: say("app.description"),
    html: [
      `<h1>${esc(app)}</h1>`,
      h(2, k("why")),
      ...[1, 2, 3, 4, 5, 6, 7].map((n) => p(own(n))),
      h(2, k("map")),
      p(esc(say(k("map.lead")))),
      ...part("map.density", "map.density_text"),
      ...part("map.filmed", "map.filmed_text"),
      ...part("map.camera", "map.camera_text"),
      h(2, k("join")),
      p(esc(say(k("join.lead")))),
      ...part("join.add", "join.add_text"),
      ...part("join.complete", "join.complete_text"),
      ...part("join.badges_title", "join.badges_text"),
      h(2, k("use")),
      p(esc(say(k("use.1")))),
      h(2, k("data")),
      p(esc(say(k("data.1")))),
      p(esc(say(k("data.2")))),
      h(2, k("ai")),
      p(esc(say(k("ai.1")))),
      others("/projet"),
    ].join("\n"),
  };
}

console.log(
  JSON.stringify(
    Object.entries(TEXTS).map(([path, [param, slug]]) =>
      param === "projet" ? projet() : legal(path, slug as Slug),
    ),
  ),
);
