// The site's counters as the page sends them (src/hit.ts): one POST /api/hit {event} with
// nothing else (no credentials, keepalive), the map's once the page is shown (now, at its
// first visibilitychange to visible, after a prerender's activation; never for a page
// never shown), nothing under navigator.webdriver, and never an error out of it.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type HitEnv,
  hit,
  hitOnce,
  hitWhenShown,
  keepUncounted,
  keptUncounted,
  opensItself,
  sheetOpened,
  skipHitsIf,
  sourceOf,
} from "../src/hit.ts";

type Sent = { url: string; init: RequestInit };

/** A browser: `visible`, `prerendering`, `webdriver` as given; `fire(type)` dispatches. */
function fake(
  opts: {
    webdriver?: boolean;
    prerendering?: boolean;
    visible?: boolean;
    phone?: boolean;
    referrer?: string;
    search?: string;
  } = {},
) {
  const sent: Sent[] = [];
  const listeners = new Map<string, Set<() => void>>();
  const state = { visible: opts.visible ?? true };
  const env: HitEnv = {
    webdriver: opts.webdriver ?? false,
    prerendering: opts.prerendering ?? false,
    visible: () => state.visible,
    listen: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)?.add(fn);
    },
    unlisten: (type, fn) => listeners.get(type)?.delete(fn),
    send: async (url, init) => {
      sent.push({ url, init });
    },
    phone: () => opts.phone ?? false,
    referrer: opts.referrer ?? "",
    search: opts.search ?? "",
    origin: "https://here.example",
  };
  const fire = (type: string) => {
    for (const fn of [...(listeners.get(type) ?? [])]) fn();
  };
  const count = (type: string) => listeners.get(type)?.size ?? 0;
  return { env, sent, state, fire, count };
}

test("a hit is one anonymous POST of its event, kept alive, nothing else", () => {
  const f = fake();
  hit("welcome", f.env);
  assert.equal(f.sent.length, 1);
  const [{ url, init }] = f.sent;
  assert.equal(url, "/api/hit");
  assert.equal(init.method, "POST");
  assert.equal(init.body, '{"event":"welcome"}');
  assert.equal(init.keepalive, true);
  assert.equal(init.credentials, "omit");
  assert.deepEqual(init.headers, { "Content-Type": "application/json" });
});

test("an assistant is one word, by the page before or by the link's own mark (utm_source)", () => {
  const here = "https://here.example";
  for (const host of [
    "chatgpt.com",
    "claude.ai",
    "www.perplexity.ai",
    "gemini.google.com",
    "copilot.microsoft.com",
    "chat.mistral.ai",
  ])
    assert.equal(sourceOf(`https://${host}/c/1`, here), "assistant", host);
  // The mark an assistant writes in its links, with no page before it.
  assert.equal(sourceOf("", here, "?utm_source=chatgpt.com&insee=69266"), "assistant");
  assert.equal(sourceOf("https://www.google.com/", here, "?utm_source=chatgpt.com"), "assistant");
  // Any other mark is not read, and google's own assistant is no search.
  assert.equal(sourceOf("", here, "?utm_source=newsletter"), "direct");
  assert.equal(sourceOf("https://www.google.fr/", here, ""), "search");
  const f = fake({ search: "?utm_source=chatgpt.com" });
  hitWhenShown("map", f.env);
  assert.equal(f.sent[0].init.body, '{"event":"map","device":"computer","source":"assistant"}');
});

test("« envoyer » without an account: one hit a page load", () => {
  const f = fake();
  hitOnce("send", undefined, f.env);
  hitOnce("send", undefined, f.env);
  assert.deepEqual(f.sent.map((s) => s.init.body), ['{"event":"send"}']);
});

test("under navigator.webdriver nothing is sent, neither hit nor the map's", () => {
  const f = fake({ webdriver: true });
  hit("welcome", f.env);
  hitWhenShown("map", f.env);
  f.fire("visibilitychange");
  assert.equal(f.sent.length, 0);
  assert.equal(f.count("visibilitychange"), 0);
});

test("the map's hit: at once on a visible page, once", () => {
  const f = fake();
  hitWhenShown("map", f.env);
  f.fire("visibilitychange");
  assert.deepEqual(
    f.sent.map((s) => s.init.body),
    ['{"event":"map","device":"computer","source":"direct"}'],
  );
});

test("a page opened hidden sends at its first visibilitychange to visible, then never again", () => {
  const f = fake({ visible: false });
  hitWhenShown("map", f.env);
  assert.equal(f.sent.length, 0);
  f.fire("visibilitychange"); // still hidden
  assert.equal(f.sent.length, 0);
  f.state.visible = true;
  f.fire("visibilitychange");
  f.state.visible = false;
  f.fire("visibilitychange");
  f.state.visible = true;
  f.fire("visibilitychange");
  assert.equal(f.sent.length, 1);
  assert.equal(f.count("visibilitychange"), 0, "its listener removed");
});

test("a prerendered page sends nothing until it is activated, and nothing if never shown", () => {
  const never = fake({ prerendering: true, visible: false });
  hitWhenShown("map", never.env);
  never.fire("visibilitychange");
  assert.equal(never.sent.length, 0);

  const shown = fake({ prerendering: true, visible: true });
  hitWhenShown("map", shown.env);
  assert.equal(shown.sent.length, 0, "visible but still prerendering");
  shown.fire("prerenderingchange");
  assert.equal(shown.sent.length, 1);
  shown.fire("prerenderingchange");
  assert.equal(shown.sent.length, 1);
});

test("a failing network or a throwing fetch never reaches the page", async () => {
  const rejecting = fake();
  rejecting.env.send = () => Promise.reject(new TypeError("offline"));
  assert.doesNotThrow(() => hit("map", rejecting.env));
  const throwing = fake();
  throwing.env.send = () => {
    throw new Error("no fetch");
  };
  assert.doesNotThrow(() => hit("map", throwing.env));
  assert.doesNotThrow(() => hitWhenShown("map", throwing.env));
  // The rejection is swallowed (an unhandled one would fail this test run).
  await new Promise((r) => setTimeout(r, 10));
});

test("the map's hit says what loaded it and one word for where from, nothing more", () => {
  const body = (opts: Parameters<typeof fake>[0]) => {
    const f = fake(opts);
    hit("map", f.env);
    return JSON.parse(String(f.sent[0].init.body));
  };
  assert.deepEqual(body({ phone: true, referrer: "https://forum.example/thread/12?u=someone" }), {
    event: "map",
    device: "phone",
    source: "other",
  });
  assert.deepEqual(body({ referrer: "https://old.reddit.com/r/x" }), {
    event: "map",
    device: "computer",
    source: "reddit.com",
  });
  // Within the site: no source.
  assert.deepEqual(body({ referrer: "https://here.example/a" }), {
    event: "map",
    device: "computer",
  });
});

test("a source is direct, search, a listed site or other", () => {
  const of = (r: string) => sourceOf(r, "https://here.example");
  assert.equal(of(""), "direct");
  for (const r of ["https://www.google.fr/", "https://google.com/", "https://www.google.co.uk/",
    "https://duckduckgo.com/", "https://www.bing.com/", "https://search.brave.com/"]) {
    assert.equal(of(r), "search", r);
  }
  assert.equal(of("https://mastodon.social/"), "mastodon.social");
  assert.equal(of("https://github.com/"), "github.com");
  // Look-alikes and other services are others: a suffix is not a subdomain, mail no search.
  for (const r of ["https://notreddit.com/", "https://reddit.com.example/",
    "https://mail.google.com/", "https://google.evil.example/", "android-app://a.b/", "nonsense"]) {
    assert.equal(of(r), "other", r);
  }
});

// Before the tests below say « sheet »: once a page load, and this module is one page.
test("the sheet the page opens itself after an add is not a sheet opened", () => {
  const f = fake();
  opensItself("c0123456789ab");
  sheetOpened("c0123456789ab", f.env);
  assert.equal(f.sent.length, 0);
  sheetOpened("n42", f.env);
  sheetOpened("n43", f.env);
  assert.deepEqual(
    f.sent.map((s) => s.init.body),
    ['{"event":"sheet"}'],
  );
});

test("a sheet, a département and « + ajouter » are said once a page load", () => {
  const f = fake();
  hitOnce("add", undefined, f.env);
  hitOnce("add", undefined, f.env);
  hitOnce("dep", "75", f.env);
  hitOnce("dep", "69", f.env);
  hitOnce("dep", "75", f.env);
  assert.deepEqual(
    f.sent.map((s) => s.init.body),
    ['{"event":"add"}', '{"event":"dep","dep":"75"}', '{"event":"dep","dep":"69"}'],
  );
});

const later = () => new Promise((r) => setTimeout(r, 5));

/** The device's storage, in memory. */
function storage() {
  const kept: Record<string, string> = {};
  return {
    kept,
    getItem: (k: string) => kept[k] ?? null,
    setItem: (k: string, v: string) => {
      kept[k] = v;
    },
    removeItem: (k: string) => {
      delete kept[k];
    },
  };
}

test("only a device of the team keeps a mark, one word and nothing of whom", () => {
  const s = storage();
  assert.equal(keptUncounted(s), false);
  keepUncounted({ uncounted: false }, s);
  assert.deepEqual(s.kept, {});
  keepUncounted({ uncounted: true }, s);
  assert.deepEqual(s.kept, { "lacarte.uncounted": "1" });
  assert.equal(keptUncounted(s), true);
  keepUncounted(null, s);
  assert.deepEqual(s.kept, {});
  // Storage refused: then no session is kept either; no mark, and none of it is an error.
  const refused = () => {
    throw new Error("denied");
  };
  const closed = { getItem: refused, setItem: refused, removeItem: refused };
  assert.doesNotThrow(() => keepUncounted({ uncounted: true }, closed));
  assert.equal(keptUncounted(closed), false);
});

test("the team's visits are not sent; a failing question counts the visit", async () => {
  const f = fake();
  const marked = () => true;
  try {
    skipHitsIf(async () => true, marked);
    hit("welcome", f.env);
    await later();
    assert.equal(f.sent.length, 0);
    skipHitsIf(async () => false, marked);
    hit("welcome", f.env);
    await later();
    assert.equal(f.sent.length, 1);
    skipHitsIf(() => Promise.reject(new TypeError("offline")), marked);
    hit("welcome", f.env);
    await later();
    assert.equal(f.sent.length, 2);
  } finally {
    skipHitsIf(null);
  }
});

test("without the mark a hit leaves at once: a visit shorter than the API's answer counts", () => {
  const f = fake();
  try {
    skipHitsIf(
      () => new Promise(() => {}),
      () => false,
    );
    hit("map", f.env);
    assert.equal(f.sent.length, 1);
  } finally {
    skipHitsIf(null);
  }
});
