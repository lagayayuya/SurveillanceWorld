// Run by tests/index-flag.test.ts in a process of its own, once per setting (INDEX=on: the build's
// constant defined true, as vite.config.ts does with VITE_SITE_INDEX=on; otherwise left undefined,
// as outside a build): the commune's and the département's sheets (areapunk.ts) drawn on the fake
// DOM (tests/fakedom.ts, with the few members the sheets use), a département file served by a fake
// fetch; prints what they hold, as JSON, on stdout.
import { register } from "node:module";
import { FDocument, FElement, type FText } from "./fakedom.ts";

register("./index-flag-hooks.mjs", import.meta.url);
if (process.env.INDEX === "on") (globalThis as { __SITE_INDEX__?: boolean }).__SITE_INDEX__ = true;

// --- the members the sheets use, beyond fakedom's ------------------------------------------------
class Element extends FElement {
  scrollTop = 0;
  offsetHeight = 0;
  get isConnected() {
    return false;
  }
  get className() {
    return this.getAttribute("class") ?? "";
  }
  set className(v: string) {
    this.setAttribute("class", v);
  }
  get id() {
    return this.getAttribute("id") ?? "";
  }
  set id(v: string) {
    this.setAttribute("id", v);
  }
  get href() {
    return this.getAttribute("href") ?? "";
  }
  set href(v: string) {
    this.setAttribute("href", v);
  }
  get hidden() {
    return this.hasAttribute("hidden");
  }
  set hidden(v: boolean) {
    if (v) this.setAttribute("hidden", "");
    else this.removeAttribute("hidden");
  }
  override get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join("");
  }
  override set textContent(v: string) {
    this.childNodes = [];
    if (v) this.appendChild(this.ownerDocument.createTextNode(v));
  }
  get dataset(): Record<string, string> {
    return new Proxy(
      {},
      {
        get: (_, k) => this.getAttribute(`data-${String(k)}`) ?? undefined,
        set: (_, k, v) => {
          this.setAttribute(`data-${String(k)}`, String(v));
          return true;
        },
      },
    );
  }
  get classList() {
    const list = () => this.className.split(/\s+/).filter(Boolean);
    const set = (c: string[]) => {
      this.className = c.join(" ");
    };
    return {
      add: (...c: string[]) => set([...new Set([...list(), ...c])]),
      remove: (...c: string[]) => set(list().filter((x) => !c.includes(x))),
      contains: (c: string) => list().includes(c),
      toggle: (c: string, on?: boolean) => {
        const now = on ?? !list().includes(c);
        set(now ? [...new Set([...list(), c])] : list().filter((x) => x !== c));
        return now;
      },
    };
  }
  append(...nodes: (Element | FText | string)[]) {
    for (const n of nodes)
      this.appendChild(typeof n === "string" ? this.ownerDocument.createTextNode(n) : n);
  }
  replaceChildren(...nodes: (Element | FText | string)[]) {
    for (const c of [...this.childNodes]) this.removeChild(c);
    this.append(...nodes);
  }
  after(n: Element) {
    const parent = this.parentNode;
    if (!parent) return;
    n.parentNode?.removeChild(n);
    parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, n);
    n.parentNode = parent;
  }
  querySelectorAll(sel: string): Element[] {
    const m = /^\.([\w-]+)$/.exec(sel);
    if (!m) throw new Error(`fake querySelector: ${sel}`);
    const out: Element[] = [];
    const walk = (e: Element) => {
      for (const c of e.childNodes)
        if (c instanceof Element) {
          if (c.classList.contains(m[1])) out.push(c);
          walk(c);
        }
    };
    walk(this);
    return out;
  }
  querySelector(sel: string): Element | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
}
class Document extends FDocument {
  override createElementNS(ns: string, name: string) {
    return new Element(this, ns, name) as unknown as FElement;
  }
}
const doc = new Document();
Object.assign(globalThis, {
  document: doc,
  window: { location: new URL("http://localhost/") },
});

// --- a département's register file, served by the fake fetch ------------------------------------
const AUT = { mairie: 404, commerces: 3739, autres: 2213, periode: ["2025-09-30", "2026-11-04"] };
const DEP = {
  departement: { code: "69", nom: "Rhône", pop: 1_900_000 },
  communes: {
    "69123": { nom: "Lyon", pop: 520_000, epci: "200046977" },
    "69266": { nom: "Villeurbanne", pop: 150_000, epci: "200046977" },
  },
  acheteurs: { "200046977": { nom: "Métropole de Lyon", categorie: "metropole" } },
  stats: {
    depStats: { cam: 900, con: 40, montant: 1_200_000, dr_commune: 3, cam_aut: AUT },
    communes: {
      "69123": {
        docs: 30,
        con: 12,
        cam: 447,
        dr: 2,
        montant: 900_000,
        carte: 2113,
        couverture_actes: { cam: "lu", dr: "lu" },
        cam_aut: AUT,
      },
      "69266": { docs: 3, carte: 300 },
    },
  },
  couverture: { etat: "collecte", depuis: "2025-01-01" },
};
const asked: string[] = [];
globalThis.fetch = (async (url: string) => {
  asked.push(String(url));
  return { ok: true, json: async () => DEP };
}) as unknown as typeof fetch;

const flag = await import("../src/index-flag.ts");
const { loadDep } = await import("../src/placedata.ts");
const { punkAreaSheet } = await import("../src/areapunk.ts");

/** A sheet drawn, as the page would: its département's file asked first (with the index). */
async function sheet(departement: boolean) {
  await loadDep("69");
  const frame = doc.createElement("div") as unknown as Element;
  const part = () => doc.createElement("button") as unknown as HTMLElement;
  const p = departement
    ? { c: "69", nm: "Rhône", d: "69", n: 4100, n_pub: 900 }
    : {
        c: "69123",
        nm: "Lyon",
        d: "69",
        dn: "Rhône",
        n: 2113,
        n_pub: 600,
        n_pro: 900,
        n_pri: 400,
        n_unk: 213,
        hi: 31.5,
        hi_pub: 12.2,
        road_km: 800,
        ops: JSON.stringify([["Ville de Lyon", 500]]),
      };
  punkAreaSheet(frame as unknown as HTMLElement, {
    p,
    line: departement ? "Département (69)" : "Commune · Rhône (69)",
    departement,
    publicOnly: false,
    parts: { grab: part(), close: part(), share: part() },
    sticker: () => doc.createElement("canvas") as unknown as HTMLCanvasElement,
    onAdd: () => {},
    onStreets: () => {},
    onCommune: () => {},
  });
  const all: Element[] = [];
  const walk = (e: Element) => {
    all.push(e);
    for (const c of e.childNodes) if (c instanceof Element) walk(c);
  };
  walk(frame);
  return {
    classes: [...new Set(all.flatMap((e) => e.className.split(/\s+/)).filter(Boolean))].sort(),
    hrefs: all.map((e) => e.getAttribute("href")).filter((h): h is string => h !== null),
    figures: frame.querySelector(".kf3")?.childNodes.length ?? 0,
    text: frame.textContent,
  };
}

const commune = await sheet(false);
const departement = await sheet(true);
process.stdout.write(
  JSON.stringify({
    index: flag.SITE_INDEX,
    // whether each loader asks its chunk (its promise left to fail here: no page to load into)
    loaders: [flag.loadRegistre, flag.loadCameraGap, flag.loadReviewRegistre].map((load) => {
      const p = load();
      p?.catch(() => {});
      return p !== null;
    }),
    asked,
    commune,
    departement,
  }),
);
process.exit(0);
