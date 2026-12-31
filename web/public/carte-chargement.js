// The map's « Chargement » (index.html, after its template; boards G-Chargement, -tel). A file of its
// own, not inline, so that the register's paths keep a strict Content-Security-Policy (script-src
// 'self'); no inline style either: every position and delay below goes through the CSSOM.
// window.__loading(line) builds one: « de la carte » (`map`) or « de votre compte » (`account`).
// The first load shows it over the page until the map's first display (main.ts, loading.ts), from
// here: the page is blank until the scripts have arrived and run (measured: 0.7 to 3.5 s on a slow
// phone, bench/loading-timeline.mjs). Only when the wait passes 300 ms from the navigation (no
// flash); at once on a return from OpenStreetMap or to the account's address, whose sheet then
// takes over. The page's own text (<main id="texte">, src/go/texte.ts: a commune's, a page of text's)
// stands in its place from the first paint, when it is the text of the address; else that text is
// not shown. The drawing is the boards': the logo hung under the bar, a cone leaving its green
// round sweeps « CHARGEMENT » letter by letter, the line under it; one SVG laid out for the screen
// it covers (layout below: the two boards' geometry, the wide one at 1440 × 900, the phone's at
// 390 × 844, measured on them), still under reduced motion (chargement.css).
(() => {
  const SVG = "http://www.w3.org/2000/svg";
  const root = document.documentElement;
  const template = document.getElementById("loading-template");
  const data = template.dataset;
  const said = { map: data.saidMap, account: data.saidAccount };
  const PHONE = "(max-width: 600px), (pointer: coarse) and (max-height: 500px)";
  // The logo's drawing (go/accueil/logo.html): its colours are the logo's own.
  const INK = { dark: ["#ffffff", "#000000"], light: ["#000000", "#ffffff"] };

  /** Where everything stands on a screen W × H (the bar `bar` px high), for a word of `n`
   * letters: the boards' proportions (letters 0.4104 em apart, the shadow 0.083 em down and
   * right, the frame 0.2 em around, the line 0.52 em under the baseline). */
  const layout = (W, H, phone, n, bar) => {
    const F = phone
      ? Math.max(24, Math.min(74, (W - 87) / (0.4104 * n)))
      : Math.max(40, Math.min(175, (W * 0.4987) / (0.4104 * n), H * 0.1944));
    const adv = 0.4104 * F;
    const lw = phone ? (90 / 74) * F : (166 / 175) * F;
    const base = Math.max(H * (phone ? 0.5687 : 0.6556), bar + lw * 1.29 + 0.9 * F);
    const cx = W / 2;
    const oy = bar + lw * (570 / 721);
    const dy = base - 0.35 * F - oy;
    const half = (n / 2) * adv;
    const amp = (Math.atan2(half, dy) * 180) / Math.PI;
    const sweep = (x) => {
      const th = (Math.atan2(dy, x - cx) * 180) / Math.PI;
      return Math.round(((2.808 * (90 + amp - th)) / (2 * amp)) * 100) / 100;
    };
    const letters = [];
    for (let i = 0; i < n; i++) {
      const x = cx + (i - n / 2) * adv;
      letters.push({ x, delay: sweep(x) });
    }
    const cone = Math.max(200, (phone ? 0.67 : 0.72) * (H - oy));
    return {
      W,
      H,
      F,
      base,
      shadow: 0.0829 * F,
      letters,
      logo: { x: cx - lw / 2, y: bar, w: lw, h: lw * (931 / 721) },
      origin: { x: cx, y: oy, dx: lw * (150 / 721) },
      cone: { near: [0.1096 * lw, 0.0771 * lw], far: [cone, 0.114 * cone], a0: 90 + amp, a1: 90 - amp },
      frame: { x: cx - half - 0.2 * F, y: base - 0.88 * F, w: 2 * half + 0.4 * F, h: 1.18 * F },
      line: { y: base + 0.52 * F, size: phone ? 18 : 26 },
    };
  };
  window.__loadingLayout = layout;

  const make = (name, attrs, parent) => {
    const e = document.createElementNS(SVG, name);
    for (const k in attrs) e.setAttribute(k, String(attrs[k]));
    if (parent) parent.append(e);
    return e;
  };
  const r1 = (v) => Math.round(v * 10) / 10;

  /** The drawing, one SVG of W × H. */
  // `fit`: drawn before VT323 is there (a first visit, the system's monospace, about 0.6 em a
  // letter): each letter, and the line, held to the board's cells (VT323's own advance).
  const drawing = (L, mode, word, lineText, id, fit) => {
    const svg = make("svg", {
      class: "lsv",
      viewBox: `0 0 ${r1(L.W)} ${r1(L.H)}`,
      "aria-hidden": "true",
      focusable: "false",
    });
    const defs = make("defs", {}, svg);
    const pat = make("pattern", { id: `${id}-shd`, width: 3, height: 3, patternUnits: "userSpaceOnUse" }, defs);
    make("rect", { width: 1.5, height: 1.5, class: "ds" }, pat);
    make("rect", { x: 1.5, y: 1.5, width: 1.5, height: 1.5, class: "ds" }, pat);
    const grad = make("linearGradient", { id: `${id}-cgd`, x1: 0, x2: 1, y1: 0, y2: 0 }, defs);
    make("stop", { offset: 0, class: "s0" }, grad);
    make("stop", { offset: 1, class: "s1" }, grad);
    const letter = (ch, x, y, attrs, parent) => {
      const cell = fit ? { textLength: r1(0.38 * L.F), lengthAdjust: "spacingAndGlyphs" } : {};
      const t = make("text", { x: r1(x), y: r1(y), "font-size": r1(L.F), ...cell, ...attrs }, parent);
      t.textContent = ch;
      return t;
    };
    L.letters.forEach((p, i) => letter(word[i], p.x, L.base, { class: "lo" }, svg));
    L.letters.forEach((p, i) => {
      const g = make("g", { class: "ll an" }, svg);
      g.style.animationDelay = `${p.delay}s`;
      letter(word[i], p.x + L.shadow, L.base + L.shadow, { fill: `url(#${id}-shd)` }, g);
      letter(word[i], p.x, L.base, { class: "px" }, g);
    });
    // The cone, from the eye's round: it follows the eye and sweeps the word.
    const exg = make("g", { class: "exg" }, svg);
    exg.style.setProperty("--dx", `${r1(L.origin.dx)}px`);
    const at = make("g", { transform: `translate(${r1(L.origin.x)} ${r1(L.origin.y)})` }, exg);
    const pan = make("g", { class: "pan" }, at);
    pan.style.setProperty("--a0", `${r1(L.cone.a0)}deg`);
    pan.style.setProperty("--a1", `${r1(L.cone.a1)}deg`);
    const [nx, ny] = L.cone.near.map(r1);
    const [fx, fy] = L.cone.far.map(r1);
    make("polygon", { points: `${nx},${-ny} ${fx},${-fy} ${fx},${fy} ${nx},${ny}`, fill: `url(#${id}-cgd)` }, pan);
    make("path", { d: `M${nx} ${-ny}L${fx} ${-fy}M${nx} ${ny}L${fx} ${fy}`, class: "ce" }, pan);
    // The logo, hung under the bar (its eye moves with the cone).
    const [ink, paper] = INK[mode];
    const logo = make("svg", {
      class: "lgs",
      x: r1(L.logo.x),
      y: r1(L.logo.y),
      width: r1(L.logo.w),
      height: r1(L.logo.h),
      viewBox: "138 0 721 931",
    }, svg);
    const clip = make("clipPath", { id: `${id}-cid` }, make("defs", {}, logo));
    make("circle", { cx: 498, cy: 570, r: 325 }, clip);
    make("rect", { x: 254, y: 0, width: 492, height: 34, fill: ink }, logo);
    make("rect", { x: 483, y: 30, width: 34, height: 150, fill: ink }, logo);
    make("rect", { x: 377, y: 176, width: 246, height: 60, fill: ink }, logo);
    const inside = make("g", { "clip-path": `url(#${id}-cid)` }, logo);
    make("rect", { x: 139, y: 211, width: 718, height: 359, fill: "#ff45dc" }, inside);
    make("rect", { x: 139, y: 570, width: 718, height: 359, fill: paper }, inside);
    make("rect", { x: 139, y: 552, width: 718, height: 34, fill: ink }, inside);
    const eye = make("g", { class: "eyx" }, inside);
    make("circle", { cx: 498, cy: 570, r: 96.5, fill: "#50ec72", stroke: ink, "stroke-width": 35 }, eye);
    make("circle", { cx: 498, cy: 570, r: 341.5, fill: "none", stroke: ink, "stroke-width": 35 }, logo);
    // The frame's four corners around the word (22 px, 3 px thick, 4 px out).
    const f = L.frame;
    const c = 22 - 4;
    const [x0, y0, x1, y1] = [f.x - 4 + 1.5, f.y - 4 + 1.5, f.x + f.w + 4 - 1.5, f.y + f.h + 4 - 1.5];
    for (const d of [
      `M${x0} ${y0 + c}V${y0}H${x0 + c}`,
      `M${x1 - c} ${y0}H${x1}V${y0 + c}`,
      `M${x0} ${y1 - c}V${y1}H${x0 + c}`,
      `M${x1 - c} ${y1}H${x1}V${y1 - c}`,
    ])
      make("path", { d: d.replace(/\d+\.\d+/g, (v) => String(r1(Number(v)))), class: "vfl" }, svg);
    // The line under it, « > de la carte » and its block cursor.
    const size = L.line.size * 1.25;
    // In cells of VT323's advance and the line's spacing, from the left: « > », a space, the words.
    const cellW = 0.4104 * size + 0.1 * L.line.size;
    const width = (lineText.length + 2) * cellW;
    const lx = L.W / 2 - width / 2;
    const ty = r1(L.line.y + size * 0.74);
    const fitted = (n) => (fit ? { textLength: r1(n * cellW - 0.1 * L.line.size), lengthAdjust: "spacingAndGlyphs" } : {});
    const pr = make("text", { class: "lline pr", x: r1(lx), y: ty, "font-size": r1(size), ...fitted(1) }, svg);
    pr.textContent = ">";
    const text = make("text", { class: "lline", x: r1(lx + 2 * cellW), y: ty, "font-size": r1(size), ...fitted(lineText.length) }, svg);
    text.textContent = lineText;
    make("rect", {
      class: "cu",
      x: r1(L.W / 2 + width / 2 + 0.3 * size),
      y: r1(L.line.y + size * 0.74 - 0.66 * size),
      width: r1(0.4 * size),
      height: r1(0.66 * size),
    }, svg);
    return svg;
  };

  let count = 0;
  /** One « Chargement », its line `line`; the first load's covers the screen under its own bar. */
  window.__loading = (line, first = false) => {
    const el = template.content.firstElementChild.cloneNode(true);
    el.dataset.line = line;
    const mode = (() => {
      try {
        const q = new URLSearchParams(location.search);
        const m = q.get("mode") || localStorage.getItem("lacarte.mode") || "auto";
        return m === "sombre" || (m !== "clair" && matchMedia("(prefers-color-scheme: dark)").matches)
          ? "dark"
          : "light";
      } catch {
        return "light";
      }
    })();
    el.dataset.mode = root.dataset.mode || mode;
    const phone = matchMedia(PHONE).matches;
    const bar = first ? (phone ? 48 : 40) : 0;
    const word = Array.from(data.word.toLocaleUpperCase("fr"));
    const W = first ? innerWidth : 390;
    const H = first ? innerHeight : 640;
    const L = layout(W, H, first ? phone : true, word.length, bar);
    count += 1;
    // Its own face once the device has it (theme/fonts.ts): from the cache; a first visit
    // keeps the fallback, not to slow the map, its letters held to their cells.
    let fonts = false;
    try {
      fonts = localStorage.getItem("lacarte.fonts") === "1";
    } catch {}
    if (fonts) el.dataset.fonts = "";
    el.querySelector(".ldbody").append(drawing(L, el.dataset.mode, word, data[line], `ld${count}`, !fonts));
    const brand = el.querySelector(".ldbar");
    if (first) {
      const name = data.name;
      const cut = name.lastIndexOf(" ");
      el.querySelector(".ldname").textContent = cut < 0 ? name : name.slice(0, cut);
      el.querySelector(".ldbrand b").textContent = cut < 0 ? "" : name.slice(cut + 1);
      const imgs = el.querySelector(".lgo").children;
      const tone = el.dataset.mode === "dark" ? "sombre" : "clair";
      // Drawn for the bar it hangs from (go/brand.ts), 40 px high or a phone's 48.
      imgs[0].src = `/logo/${tone}-allume-${bar}.svg`;
      imgs[1].src = `/logo/${tone}-eteint-${bar}.svg`;
    } else brand.remove();
    // A live region says a change, not what it held when it appeared.
    setTimeout(() => {
      el.querySelector(".ldsr").textContent = said[line];
    }, 150);
    return el;
  };
  /** Is the page's text that of the address? A place by its code alone (go/paths.ts), a page kept
   * on the device (sw/sw.js) or an old address (`/?insee=`) having the welcome's; without scripts,
   * and so never here, the welcome's text shows too. */
  const text = document.getElementById("texte");
  const at = location.pathname
    .replace(/^(\/(?:commune|departement)\/)(?:[^/]*-)?([\dAB]+)\/?$/, "$1$2")
    .replace(/(.)\/$/, "$1");
  const reads = !!text && text.dataset.at === at && at !== "/";
  if (text) {
    text.hidden = !reads;
    try {
      if (localStorage.getItem("lacarte.fonts") === "1") text.dataset.fonts = "";
    } catch {}
    root.dataset.texte = "";
  }
  try {
    const q = new URLSearchParams(location.search);
    const line = q.has("osm") || q.get("compte") === "motdepasse" ? "account" : "map";
    // A register path: in a build with the index (<html data-index="on">, vite.config.ts) its page
    // opens over the map and shows at once, not the map's wait; without it the path is unknown
    // here: the browser leaves for « / » by a real navigation, the map then opening at its own
    // address (src/url.ts replaces it too, should this not run).
    if (/^\/registre(\/|$)/.test(location.pathname)) {
      if (root.dataset.index === "on") return;
      location.replace("/");
      return;
    }
    // Waiting: main.ts removes this mark (and the screen) at the end.
    root.dataset.loading = line;
    // The text is there to read until the map is.
    if (reads && line === "map") return;
    if (text) text.hidden = true;
    const wait = line === "account" ? 0 : Math.max(0, 300 - performance.now());
    setTimeout(() => {
      if (!root.dataset.loading) return;
      const el = window.__loading(line, true);
      el.id = "loading";
      el.classList.add("first");
      document.body.append(el);
    }, wait);
  } catch {}
})();
