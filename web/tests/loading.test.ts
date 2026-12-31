// « Chargement » as index.html's script decides and draws it (public/carte-chargement.js,
// src/loading.ts; boards G-Chargement, -tel): run in a sandbox with a page made of the few parts it
// touches. The first load only once 300 ms have passed since the navigation (at once past them),
// not at all when the map was in first; a return from OpenStreetMap or the account's address
// « de votre compte », at once; a register path leaves or opens the register. The drawing laid out
// as the two boards measure it (1440 × 900, 390 × 844), the word cut into its letters lit in the
// cone's order, the line, its words said a moment after it is in the page; its colours the
// tokens' (go/chargement/chargement.css, written before the theme arrives).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const SCRIPT = readFileSync(new URL("../public/carte-chargement.js", import.meta.url), "utf8");
assert.ok(SCRIPT.includes("window.__loading ="), "index.html's « Chargement » script");

/** An element as the script uses one. */
class El {
  className = "";
  id = "";
  tag: string;
  dataset: Record<string, string> = {};
  children: El[] = [];
  textContent = "";
  attrs: Record<string, string> = {};
  src = "";
  removed = false;
  style = {
    props: {} as Record<string, string>,
    animationDelay: "",
    setProperty(k: string, v: string) {
      this.props[k] = v;
    },
  };
  constructor(tag = "div", className = "", children: El[] = []) {
    this.tag = tag;
    this.className = className;
    this.children = children;
  }
  get classList() {
    return { add: (c: string) => (this.className = `${this.className} ${c}`.trim()) };
  }
  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
    if (k === "class") this.className = v;
  }
  append(...kids: (El | string)[]) {
    for (const k of kids) if (typeof k !== "string") this.children.push(k);
  }
  remove() {
    this.removed = true;
  }
  cloneNode(): El {
    const copy = new El(
      this.tag,
      this.className,
      this.children.map((c) => c.cloneNode()),
    );
    copy.textContent = this.textContent;
    return copy;
  }
  /** `.cls`, `tag`, or a descendant selector's last part. */
  querySelector(sel: string): El | null {
    return this.all(sel.split(" ").pop() as string)[0] ?? null;
  }
  all(part: string): El[] {
    const hit = (e: El) =>
      part.startsWith(".") ? e.className.split(" ").includes(part.slice(1)) : e.tag === part;
    return this.children.flatMap((c) => [...(hit(c) ? [c] : []), ...c.all(part)]);
  }
}

type Run = {
  shown: El[];
  mark: () => string | undefined;
  delays: number[];
  tick: () => void;
  end: () => void;
  build: (line: string, first?: boolean) => El;
  layout: Layout;
};
type Layout = (
  W: number,
  H: number,
  phone: boolean,
  n: number,
  bar: number,
) => {
  F: number;
  base: number;
  letters: { x: number; delay: number }[];
  logo: { x: number; y: number; w: number; h: number };
  origin: { x: number; y: number; dx: number };
  cone: { a0: number; a1: number };
  frame: { x: number; y: number; w: number; h: number };
  line: { y: number; size: number };
};

function run({ search = "", stored = {} as Record<string, string>, now = 0, phone = false } = {}): Run {
  const template = new El("template");
  template.dataset = {
    name: "Surveillance Go",
    word: "Chargement",
    map: "de la carte",
    account: "de votre compte",
    saidMap: "Chargement de la carte",
    saidAccount: "Chargement de votre compte",
  };
  const component = new El("div", "go-ldg", [
    new El("span", "ldsr"),
    new El("div", "ldbar", [
      new El("span", "ldbrand", [
        new El("span", "lgo", [new El("img"), new El("img", "off")]),
        new El("span", "ldname"),
        new El("b"),
      ]),
    ]),
    new El("div", "ldbody"),
  ]);
  (template as unknown as { content: unknown }).content = { firstElementChild: component };
  const root = new El("html");
  const shown: El[] = [];
  const timers: { fn: () => void; done: boolean }[] = [];
  const delays: number[] = [];
  const window: Record<string, unknown> = {};
  runInNewContext(SCRIPT, {
    window,
    document: {
      documentElement: root,
      getElementById: (id: string) => (id === "loading-template" ? template : null),
      createElementNS: (_ns: string, tag: string) => new El(tag),
      body: { append: (e: El) => shown.push(e) },
    },
    location: { search, pathname: "/" },
    localStorage: { getItem: (k: string) => stored[k] ?? null },
    matchMedia: (q: string) => ({
      matches: /prefers-color-scheme: dark/.test(q) ? false : phone,
    }),
    innerWidth: phone ? 390 : 1440,
    innerHeight: phone ? 844 : 900,
    performance: { now: () => now },
    URLSearchParams,
    setTimeout: (fn: () => void, ms: number) => {
      timers.push({ fn, done: false });
      delays.push(ms);
    },
  });
  return {
    shown,
    mark: () => root.dataset.loading,
    delays,
    tick: () => {
      for (const t of [...timers])
        if (!t.done) {
          t.done = true;
          t.fn();
        }
    },
    end: () => {
      delete root.dataset.loading;
    },
    build: window.__loading as Run["build"],
    layout: window.__loadingLayout as Layout,
  };
}

test("the first load: « de la carte » once 300 ms have passed since the navigation", () => {
  const r = run({ now: 120 });
  assert.equal(r.mark(), "map");
  assert.deepEqual(r.delays, [180]);
  r.tick();
  assert.equal(r.shown.length, 1);
  const el = r.shown[0];
  assert.equal(el.id, "loading");
  assert.match(el.className, /\bgo-ldg\b.*\bfirst\b/);
  assert.equal(el.dataset.line, "map");
  // its own bar: the logo's images of the mode, the name cut before its last word
  assert.equal(el.querySelector(".ldname")?.textContent, "Surveillance");
  assert.equal(el.querySelector(".ldbrand b")?.textContent, "Go");
  assert.deepEqual(
    el.querySelector(".lgo")?.children.map((i) => i.src),
    ["/logo/clair-allume-40.svg", "/logo/clair-eteint-40.svg"],
  );
  // a phone's bar is higher: its own drawing, the ball in the middle of 48 px
  const phone = run({ now: 900, phone: true });
  phone.tick();
  assert.deepEqual(
    phone.shown[0].querySelector(".lgo")?.children.map((i) => i.src),
    ["/logo/clair-allume-48.svg", "/logo/clair-eteint-48.svg"],
  );
  assert.equal(el.querySelector(".ldbar")?.removed, false);
});

test("past 300 ms already: at once; the map in before the wait: never shown", () => {
  assert.deepEqual(run({ now: 900 }).delays, [0]);
  const r = run({ now: 50 });
  r.end();
  r.tick();
  assert.equal(r.shown.length, 0);
});

test("back from OpenStreetMap or to the account's address: « de votre compte », at once", () => {
  for (const search of ["?osm=signup", "?osm=denied&osm_why=reseau", "?compte=motdepasse"]) {
    const r = run({ search, now: 10 });
    assert.equal(r.mark(), "account", search);
    assert.equal(r.delays[0], 0, search);
    r.tick();
    const text = r.shown[0]?.all("text").find((t) => t.className === "lline");
    assert.ok(text, search);
  }
});

test("dark mode asked or followed: the screen drawn dark from the start", () => {
  const r = run({ search: "?mode=sombre" });
  r.tick();
  assert.equal(r.shown[0]?.dataset.mode, "dark");
  const light = run({ search: "?mode=clair" });
  light.tick();
  assert.equal(light.shown[0]?.dataset.mode, "light");
});

test("one component: the word in its letters, lit in the cone's order, said a moment after", () => {
  const r = run({ stored: { "lacarte.fonts": "1" }, now: 50 });
  r.end();
  const el = r.build("account");
  // In the account's sheet: no bar of its own.
  assert.equal(el.querySelector(".ldbar")?.removed, true);
  const groups = el.all(".ll");
  assert.equal(groups.map((g) => g.children[1].textContent).join(""), "CHARGEMENT");
  const delays = groups.map((g) => Number.parseFloat(g.style.animationDelay));
  assert.deepEqual(
    delays,
    [...delays].sort((a, b) => a - b),
  );
  assert.equal(el.dataset.fonts, "");
  assert.equal(el.querySelector(".ldsr")?.textContent, "");
  r.tick();
  assert.equal(r.shown.length, 0);
  assert.equal(el.querySelector(".ldsr")?.textContent, "Chargement de votre compte");
  assert.equal(run().build("map").dataset.fonts, undefined);
});

/** The boards' measures (G-Chargement at 1440 × 900, G-Chargement-tel at 390 × 844). */
const BOARDS = [
  {
    phone: false,
    W: 1440,
    H: 900,
    bar: 40,
    F: 175,
    base: 590,
    x0: 360.9,
    logo: { x: 637, y: 40, w: 166 },
    origin: { x: 720, y: 170.5, dx: 34.5 },
    a0: 134.1,
    frame: { x: 326, y: 436, w: 788, h: 206 },
    line: 681,
    delays: [-0.08, 0.14, 0.4, 0.71, 1.05, 1.4, 1.74, 2.05, 2.31, 2.53],
  },
  {
    phone: true,
    W: 390,
    H: 844,
    bar: 48,
    F: 74,
    base: 480,
    x0: 43.2,
    logo: { x: 150, y: 48, w: 90 },
    origin: { x: 195, y: 118.8, dx: 18.7 },
    a0: 114.9,
    frame: { x: 28, y: 415, w: 333, h: 87 },
    line: 518,
    delays: [-0.01, 0.25, 0.51, 0.79, 1.08, 1.37, 1.65, 1.93, 2.2, 2.46],
  },
];

test("the layout: the two boards' geometry, within a few pixels", () => {
  const { layout } = run();
  const near = (a: number, b: number, tol: number, what: string) =>
    assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(1)} for ${b}`);
  for (const b of BOARDS) {
    const L = layout(b.W, b.H, b.phone, 10, b.bar);
    const at = b.phone ? "phone" : "wide";
    near(L.F, b.F, 1, `${at} size`);
    near(L.base, b.base, 2, `${at} baseline`);
    near(L.letters[0].x, b.x0, 1, `${at} first letter`);
    near(L.logo.x, b.logo.x, 1, `${at} logo x`);
    near(L.logo.y, b.logo.y, 0, `${at} logo y`);
    near(L.logo.w, b.logo.w, 1, `${at} logo width`);
    near(L.origin.x, b.origin.x, 0.5, `${at} cone x`);
    near(L.origin.y, b.origin.y, 1, `${at} cone y`);
    near(L.origin.dx, b.origin.dx, 0.5, `${at} eye travel`);
    near(L.cone.a0, b.a0, 1.5, `${at} sweep`);
    near(L.frame.x, b.frame.x, 1, `${at} frame x`);
    near(L.frame.y, b.frame.y, 3, `${at} frame y`);
    near(L.frame.w, b.frame.w, 2, `${at} frame width`);
    near(L.frame.h, b.frame.h, 1, `${at} frame height`);
    near(L.line.y, b.line, 2, `${at} line`);
    L.letters.forEach((l, i) => {
      near(l.delay, b.delays[i], 0.2, `${at} letter ${i} lit`);
    });
  }
});

test("the loading's colours are the tokens', in light and dark", () => {
  const css = readFileSync(new URL("../src/go/chargement/chargement.css", import.meta.url), "utf8");
  const tokens = readFileSync(new URL("../src/theme/go/tokens.css", import.meta.url), "utf8");
  const block = (src: string, sel: string) => {
    const i = src.indexOf(`${sel} {`);
    assert.ok(i >= 0, sel);
    return src.slice(i, src.indexOf("\n}", i));
  };
  const value = (src: string, name: string) =>
    new RegExp(`${name}:\\s*([^;]+);`).exec(src)?.[1].trim().toLowerCase();
  const pairs = {
    "--ld-bg": "--bg",
    "--ld-line": "--line",
    "--ld-text": "--text",
    "--ld-text-2": "--text-2",
    "--ld-cam": "--cam",
    "--ld-ramp-3": "--map-ramp-3",
    "--ld-scanline": "--scanline",
  };
  for (const [mode, ld, tk] of [
    ["light", block(css, ".go-ldg"), block(tokens, ':root[data-ui="go"]')],
    ["dark", block(css, '.go-ldg[data-mode="dark"]'), block(tokens, ':root[data-ui="go"][data-mode="dark"]')],
  ])
    for (const [mine, token] of Object.entries(pairs))
      assert.equal(value(ld, mine), value(tk, token), `${mode} ${mine} = ${token}`);
});

test("the page's text: its colours are the tokens', in light and dark", () => {
  const css = readFileSync(new URL("../src/go/texte.css", import.meta.url), "utf8");
  const tokens = readFileSync(new URL("../src/theme/go/tokens.css", import.meta.url), "utf8");
  const after = (src: string, sel: string) => {
    const i = src.indexOf(`${sel} {`);
    assert.ok(i >= 0, sel);
    return src.slice(i, src.indexOf("}", i));
  };
  const value = (src: string, name: string) =>
    new RegExp(`${name}:\\s*([^;]+);`).exec(src)?.[1].trim().toLowerCase();
  const dark = after(tokens, ':root[data-ui="go"][data-mode="dark"]');
  for (const [mode, mine, theirs] of [
    ["light", after(css, ".txt"), after(tokens, ':root[data-ui="go"]')],
    ["dark, no script", after(css, "html:not([data-js]) .txt"), dark],
    ["dark", after(css, "html[data-dark] .txt"), dark],
  ])
    for (const name of ["bg", "line", "text", "text-2", "action"])
      assert.equal(value(mine, `--tx-${name}`), value(theirs, `--${name}`), `${mode} --${name}`);
});

// The page's text stands in for « Chargement » where it is the address's own: never both, never
// neither.
test("the page's text is read where it is the address's, « Chargement » elsewhere", () => {
  const visit = (at: string, pathname: string, search = "") => {
    const root = { dataset: {} as Record<string, string> };
    const text = { dataset: { at } as Record<string, string>, hidden: false };
    let waits = 0;
    runInNewContext(SCRIPT, {
      window: {},
      document: {
        documentElement: root,
        getElementById: (id: string) => (id === "texte" ? text : { dataset: {} }),
      },
      location: { search, pathname },
      localStorage: { getItem: () => null },
      performance: { now: () => 0 },
      setTimeout: () => waits++,
      URLSearchParams,
    });
    return { text: !text.hidden, loading: waits > 0, told: root.dataset.texte === "" };
  };
  const read = { text: true, loading: false, told: true };
  const wait = { text: false, loading: true, told: true };
  assert.deepEqual(visit("/commune/69266", "/commune/villeurbanne-69266"), read);
  assert.deepEqual(visit("/commune/69266", "/commune/un-autre-nom-69266/"), read);
  assert.deepEqual(visit("/departement/2A", "/departement/corse-du-sud-2A"), read);
  assert.deepEqual(visit("/camera/n12", "/camera/n12"), read);
  assert.deepEqual(visit("/sources", "/sources"), read);
  // The welcome's text, served or kept, is no other screen's; nor its own with the scripts.
  assert.deepEqual(visit("/", "/"), wait);
  assert.deepEqual(visit("/", "/commune/villeurbanne-69266"), wait);
  assert.deepEqual(visit("/commune/69266", "/commune/bron-69029"), wait);
  // Back from OpenStreetMap: the account is waited for, whatever the page.
  assert.deepEqual(visit("/sources", "/sources", "?osm=1"), wait);
});

// Without the index a register path is unknown: the browser leaves for « / » by a real
// navigation; with it, the register opens: no wait.
test("a register path: a real navigation to « / » without the index, nothing with it", () => {
  const visit = (index: string | undefined) => {
    const gone: string[] = [];
    const root = { dataset: { ...(index ? { index } : {}) } as Record<string, string> };
    const timers: unknown[] = [];
    runInNewContext(SCRIPT, {
      window: {},
      document: { documentElement: root, getElementById: () => ({ dataset: {} }) },
      location: {
        search: "",
        pathname: "/registre/commune/69256",
        replace: (to: string) => gone.push(to),
      },
      localStorage: { getItem: () => null },
      matchMedia: () => ({ matches: false }),
      performance: { now: () => 0 },
      URLSearchParams,
      setTimeout: (fn: unknown) => timers.push(fn),
    });
    return { gone, loading: root.dataset.loading, timers: timers.length };
  };
  assert.deepEqual(visit(undefined), { gone: ["/"], loading: undefined, timers: 0 });
  assert.deepEqual(visit("on"), { gone: [], loading: undefined, timers: 0 });
});
