// The map page's router (src/go/router.ts) and its registry (src/go/views.ts), on a history of
// the test's own: each screen parameter, Back and Forward, deep links, ✕, and the register's
// address kept aside (SITE_INDEX on) or absent (off).
import assert from "node:assert/strict";
import test from "node:test";
import {
  type Extent,
  type Mounted,
  type RouteMatch,
  Router,
  type RouterEnv,
} from "../src/go/router.ts";
import { resolve, resolver, ROUTES, type RouteDef, SCREEN_KEYS } from "../src/go/views.ts";

/** A browser history: entries of [url, state], a cursor, popstate on back/forward. */
function fakeHistory(start: string) {
  const entries: { url: string; state: unknown }[] = [{ url: start, state: null }];
  let i = 0;
  let pathOverride: string | null = null;
  let aside: string | null = null;
  const pops: (() => void)[] = [];
  const env: RouterEnv = {
    address: () => aside ?? entries[i].url,
    aside: () => aside !== null,
    setAside: (a) => {
      aside = a;
    },
    foreign: () => /^\/registre(\/|$)/.test(pathOverride ?? entries[i].url),
    push: (url, state) => {
      entries.splice(i + 1);
      entries.push({ url, state });
      i++;
    },
    replace: (url, state) => {
      entries[i] = { url, state };
    },
    back: (n) => {
      i = Math.max(0, i - n);
      for (const p of pops) p();
    },
    state: () => entries[i].state,
    onPop: (l) => pops.push(l),
  };
  return {
    env,
    url: () => entries[i].url,
    length: () => entries.length,
    forward: () => {
      if (i < entries.length - 1) i++;
      for (const p of pops) p();
    },
    /** The register opens over the map: the page's address is its own, the map's aside. */
    openRegister: (path: string) => {
      aside = entries[i].url;
      entries.splice(i + 1);
      entries.push({ url: path, state: { rg: 1 } });
      i++;
    },
    closeRegister: () => {
      const a = aside ?? "/";
      aside = null;
      entries.splice(i + 1);
      entries.push({ url: a, state: null });
      i++;
    },
    popTo: (n: number) => {
      i = n;
      for (const p of pops) p();
    },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness(start: string) {
  const h = fakeHistory(start);
  const log: string[] = [];
  const mount = async (m: RouteMatch): Promise<Mounted> => {
    log.push(`mount ${m.name}:${m.key}`);
    return {
      update: (p) => log.push(`update ${m.name} ${JSON.stringify(p)}`),
      unmount: () => log.push(`unmount ${m.name}:${m.key}`),
    };
  };
  const router = new Router(h.env, resolver(), mount);
  return { h, log, router };
}

test("each screen parameter opens its route, in the registry's precedence", () => {
  const q = (s: string) => resolve(new URLSearchParams(s))?.name ?? null;
  assert.equal(q(""), null);
  assert.equal(q("est=prudent&f=x"), null);
  assert.equal(q("cam=n1"), "camera");
  assert.equal(q("insee=69123"), "commune");
  assert.equal(q("dep=69"), "departement");
  assert.equal(q("page=mentions-legales"), "legal");
  assert.equal(q("accueil"), "accueil");
  assert.equal(q("projet"), "projet");
  assert.equal(q("filtres"), "filtres");
  assert.equal(q("compte"), "compte");
  assert.equal(q("compte=moi"), "compte");
  assert.equal(q("compte=connexion"), "connexion");
  assert.equal(q("compte=motdepasse"), "motdepasse");
  assert.equal(q("classement"), "classement");
  // a page over a panel: the page wins, the panel's parameter waits under it
  assert.equal(q("cam=n1&page=mentions-legales"), "legal");
  assert.equal(q("cam=n1&compte"), "compte");
  assert.equal(q("q=lyon"), "recherche");
  assert.equal(q("profil=quelqun"), "profil");
  assert.equal(q("compte=badges"), "compte.badges");
  assert.equal(q("compte=badges&badge=voyeur"), "compte");
  // the key tells one subject from another
  assert.equal(resolve(new URLSearchParams("cam=n1"))?.key, "n1");
  assert.deepEqual(resolve(new URLSearchParams("cam=n1&onglet=historique&est=x"))?.params, {
    cam: "n1",
    onglet: "historique",
  });
});

test("the registry: one name per route, every route a lot, examples on « / »", () => {
  const names = ROUTES.map((r) => r.name);
  assert.equal(new Set(names).size, names.length);
  for (const r of ROUTES) {
    assert.ok(r.lot, r.name);
    assert.ok(r.params.length > 0, r.name);
    if (r.example) {
      assert.match(r.example, /^\/\?/, r.name);
      const q = new URLSearchParams(r.example.slice(2).split("#")[0]);
      assert.equal(resolve(q)?.name, r.name, `${r.name}'s example opens it`);
    }
    if (r.host === "legacy") assert.ok(r.load, `${r.name}: a legacy route has its adapter`);
  }
  // the map's state is never a screen's
  for (const k of ["est", "f", "op", "mode", "debug", "osm", "osm_why"])
    assert.ok(!SCREEN_KEYS.includes(k), k);
});

test("go pushes a step; Back unmounts and returns to the screen before", async () => {
  const { h, log, router } = harness("/?est=prudent#15/45/4");
  await router.apply();
  assert.deepEqual(log, []);
  await router.go({ cam: "n1" });
  assert.equal(h.url(), "/?est=prudent&cam=n1#15/45/4");
  await router.go({ page: "mentions-legales" });
  // another screen: the camera's parameter cleared, the map's state kept
  assert.equal(h.url(), "/?est=prudent&page=mentions-legales#15/45/4");
  assert.equal(h.length(), 3);
  h.env.back(1);
  await settle();
  assert.equal(router.route?.name, "camera");
  h.env.back(1);
  await settle();
  assert.equal(router.route, null);
  assert.deepEqual(log, [
    "mount camera:n1",
    "unmount camera:n1",
    "mount legal:mentions-legales",
    "unmount legal:mentions-legales",
    "mount camera:n1",
    "unmount camera:n1",
  ]);
  h.forward();
  await settle();
  assert.equal(router.route?.name, "camera");
});

test("the same screen updated in place; another subject mounted again", async () => {
  const { log, router } = harness("/");
  await router.go({ cam: "n1" });
  router.note({ onglet: "historique" });
  await router.apply();
  await router.go({ cam: "n2" }, { replace: true });
  assert.deepEqual(log, [
    "mount camera:n1",
    'update camera {"cam":"n1","onglet":"historique"}',
    "unmount camera:n1",
    "mount camera:n2",
  ]);
});

/** A map on the router's history: where it stands (`#z/lat/lng`), and what it shows. */
function mapped(start: string, seen: () => string[]) {
  const h = fakeHistory(start);
  const at = { place: start.slice(start.indexOf("#")), moves: 0, moving: false };
  const log: string[] = [];
  const keep = () => {
    const url = h.env.address().replace(/#.*$/, "");
    h.env.replace(`${url}${at.place}`, h.env.state());
  };
  h.env.map = {
    stop: () => {
      at.moving = false;
    },
    keep,
    restore: () => {
      const to = h.env.address().slice(h.env.address().indexOf("#"));
      if (to !== at.place) at.moves++;
      at.place = to;
    },
    extent: (): Extent => [1, 2, 3, 4],
    shows: (m) => seen().includes(m.key),
  };
  const router = new Router(h.env, resolver(), async (m, arrival) => {
    log.push(`${m.name}:${m.key} ${arrival}`);
    return { unmount() {} };
  });
  /** The map comes to rest at `place`: where the screen takes it, or by hand. */
  const move = (place: string) => {
    at.place = place;
    keep();
    router.settled();
  };
  return { h, at, log, router, move };
}
const close = async (r: Router) => {
  await r.close();
  await settle();
};

test("✕ never moves the map: the territory comes back if it shows still, unframed", async () => {
  let seen = ["27681"];
  const near = mapped("/#6/46/2", () => seen);
  await near.router.go({ insee: "27681" });
  near.move("#12/49/1");
  await near.router.go({ cam: "n1" });
  near.move("#18/49.1/1.5");
  await close(near.router);
  assert.equal(near.h.url(), "/?insee=27681#18/49.1/1.5", "its step takes the map's place");
  assert.deepEqual(near.log.at(-1), "commune:27681 closed");
  assert.equal(near.at.moves, 0);
  await close(near.router);
  assert.equal(near.h.url(), "/#18/49.1/1.5", "a second ✕: the bare map, there too");
  assert.equal(near.at.moves, 0);

  seen = [];
  const far = mapped("/#6/46/2", () => seen);
  await far.router.go({ insee: "27681" });
  far.move("#12/49/1");
  await far.router.go({ cam: "n1" });
  far.move("#14/45/4");
  await close(far.router);
  assert.equal(far.router.route, null, "off the screen: all closed");
  assert.equal(far.h.url(), "/#14/45/4");
  assert.equal(far.at.moves, 0);
  // Back: the screen before, and its place; not the camera just closed.
  far.h.env.back(1);
  await settle();
  assert.equal(far.router.route?.key, "27681");
  assert.equal(far.at.place, "#12/49/1");
  assert.equal(far.log.at(-1), "commune:27681 back");
  // ✕ then Back never goes round.
  await close(far.router);
  assert.equal(far.router.route, null);
  assert.equal(far.at.place, "#12/49/1");
});

test("✕ on a camera: over the cameras seen since and the search, to the territory", async () => {
  const { h, at, log, router, move } = mapped("/#6/46/2", () => ["27681"]);
  await router.go({ insee: "27681" });
  await router.go({ q: "rue" });
  await router.go({ cam: "n1" });
  await router.go({ cam: "n2" });
  move("#18/49.1/1.5");
  await close(router);
  assert.equal(h.url(), "/?insee=27681#18/49.1/1.5");
  assert.equal(log.at(-1), "commune:27681 closed");
  assert.equal(at.moves, 0);
});

test("✕ on a camera found by the search or the account: the map, and Back gives them back", async () => {
  for (const [open, name] of [
    [{ q: "rue" }, "recherche"],
    [{ compte: "" }, "compte"],
  ] as const) {
    const { h, at, router, move } = mapped("/#6/46/2", () => []);
    await router.go(open);
    await router.go({ cam: "n1" });
    move("#18/49.1/1.5");
    const steps = h.length();
    await close(router);
    assert.equal(router.route, null, name);
    assert.equal(h.url(), "/#18/49.1/1.5");
    assert.equal(h.length(), steps, "✕ adds no step");
    h.env.back(1);
    await settle();
    assert.equal(router.route?.name, name);
    assert.equal(at.place, "#6/46/2");
  }
});

test("✕ on a dialog or a page: what it covered, wherever the map is; on the filters, if it shows", async () => {
  const over = mapped("/#6/46/2", () => []);
  await over.router.go({ cam: "n1" });
  await over.router.go({ page: "vie-privee" });
  await close(over.router);
  assert.equal(over.log.at(-1), "camera:n1 closed");
  for (const seen of [["n1"], []]) {
    const { log, router } = mapped("/#6/46/2", () => seen);
    await router.go({ cam: "n1" });
    await router.go({ filtres: "" });
    await close(router);
    assert.equal(router.route?.key ?? null, seen[0] ?? null);
    if (seen.length) assert.equal(log.at(-1), "camera:n1 closed");
  }
});

test("a bare map in between: what was closed there does not come back", async () => {
  const { h, router } = mapped("/#6/46/2", () => ["27681"]);
  await router.go({ insee: "27681" });
  await router.go({});
  await router.go({ cam: "n1" });
  await close(router);
  assert.equal(router.route, null);
  assert.equal(h.length(), 4);
});

test("✕ stops the map; a screen left while it flew to it is framed again by Back", async () => {
  const { at, h, log, router } = mapped("/#6/46/2", () => ["27681"]);
  await router.go({ insee: "27681" });
  await router.go({ cam: "n1" });
  h.env.back(1);
  await settle();
  assert.equal(log.at(-1), "commune:27681 opened");
  at.moving = true;
  await close(router);
  assert.equal(at.moving, false);
});

test("✕ on the screen the page was opened at: the address says where the map has stopped", async () => {
  const { at, h, router } = mapped("/?cam=n1#18/49.1/1.5", () => []);
  await router.apply();
  // The wheel turns: nothing is written until the map rests, and a map stopped says nothing.
  at.moving = true;
  at.place = "#20/49.2/1.6";
  await close(router);
  assert.equal(h.url(), "/#20/49.2/1.6");
});

test("Back while the map flies to a screen, then Forward: it is framed again, once", async () => {
  const { at, h, log, router, move } = mapped("/#6/46/2", () => []);
  await router.go({ dep: "27" });
  move("#8.5/49/1");
  await router.go({ insee: "27681" });
  h.env.back(1);
  await settle();
  assert.equal(log.at(-1), "departement:27 back");
  h.forward();
  await settle();
  assert.equal(log.at(-1), "commune:27681 opened");
  move("#11.8/49.1/1.5");
  h.env.back(1);
  await settle();
  h.forward();
  await settle();
  assert.equal(log.at(-1), "commune:27681 back", "left at rest since: its place");
  assert.equal(at.place, "#11.8/49.1/1.5");
});

test("a screen left in flight and given back: its place, the next time", async () => {
  const { h, log, router, move } = mapped("/#6/46/2", () => []);
  await router.go({ insee: "27681" });
  await router.go({ page: "sources" });
  h.env.back(1);
  await settle();
  assert.equal(log.at(-1), "commune:27681 opened");
  move("#11.8/49.1/1.5");
  await router.go({ page: "sources" });
  h.env.back(1);
  await settle();
  assert.equal(log.at(-1), "commune:27681 back");
});

test("a step without a place frames its screen", async () => {
  const h = fakeHistory("/?dep=27");
  const log: string[] = [];
  const router = new Router(h.env, resolver(), async (m, arrival) => {
    log.push(`${m.name} ${arrival}`);
    return { unmount() {} };
  });
  await router.apply();
  await router.go({ page: "sources" });
  h.env.back(1);
  await settle();
  assert.equal(log.at(-1), "departement opened");
});

test("a page loaded again gives the view back; a link frames; one left in flight too", async () => {
  const again = mapped("/?insee=27681#17.5/49.1/1.5", () => []);
  await again.router.resume();
  assert.deepEqual(again.log, ["commune:27681 back"]);
  const link = mapped("/?insee=27681#17.5/49.1/1.5", () => []);
  await link.router.apply();
  assert.deepEqual(link.log, ["commune:27681 opened"]);
  const bare = fakeHistory("/?insee=27681");
  const log: string[] = [];
  await new Router(bare.env, resolver(), async (m, arrival) => {
    log.push(arrival);
    return { unmount() {} };
  }).resume();
  assert.deepEqual(log, ["opened"], "no place: framed");
  // Loaded again while the map flies: the address has the place it came from.
  const flying = mapped("/#6/46/2", () => []);
  await flying.router.go({ insee: "27681" });
  const reloaded = new Router(flying.h.env, resolver(), async (m, arrival) => {
    flying.log.push(`${m.name} ${arrival} again`);
    return { unmount() {} };
  });
  await reloaded.resume();
  assert.equal(flying.log.at(-1), "commune opened again");
});

test("✕ on a territory opened from inside it: not what she went up from", async () => {
  const { at, h, router, move } = mapped("/#6/46/2", () => ["27681", "27", "75101", "75056"]);
  await router.go({ dep: "27" });
  await router.go({ insee: "27681" });
  await router.go({ cam: "n1" });
  move("#18/49.1/1.5");
  await router.go({ dep: "27" });
  await close(router);
  assert.equal(router.route, null);
  assert.equal(at.moves, 0);
  h.env.back(1);
  await settle();
  assert.equal(router.route?.name, "camera");
  // Down from the département, it comes back.
  const down = mapped("/#6/46/2", () => ["27"]);
  await down.router.go({ dep: "27" });
  await down.router.go({ insee: "27681" });
  await close(down.router);
  assert.equal(down.router.route?.name, "departement");
});

test("✕ pressed twice before the browser has stepped back closes once", async () => {
  const { h, router } = mapped("/#6/46/2", () => ["75"]);
  await router.go({ dep: "75" });
  await router.go({ insee: "75109" });
  await router.go({ page: "vie-privee" });
  const back = h.env.back;
  let asked = 0;
  h.env.back = () => {
    asked++;
  };
  await router.close();
  await router.close();
  assert.equal(asked, 1);
  back(1);
  await settle();
  assert.equal(router.route?.key, "75109");
});

test("✕ steps back when the screen was opened here, replaces on a deep link", async () => {
  const opened = harness("/#12/45/4");
  await opened.router.apply();
  await opened.router.go({ insee: "69123" });
  await opened.router.close();
  await settle();
  assert.equal(opened.h.url(), "/#12/45/4");
  assert.equal(opened.h.length(), 2, "the step is still there, forward");
  assert.equal(opened.router.route, null);

  const deep = harness("/?cam=n9&est=prudent");
  await deep.router.apply();
  assert.deepEqual(deep.log, ["mount camera:n9"]);
  await deep.router.close();
  assert.equal(deep.h.url(), "/?est=prudent", "the deep link's step replaced by the map");
  assert.equal(deep.h.length(), 1, "no step back out of the site");
  assert.deepEqual(deep.log, ["mount camera:n9", "unmount camera:n9"]);
  // ✕ to a parent: a commune's camera back to its commune
  const sub = harness("/?cam=n9");
  await sub.router.apply();
  await sub.router.close({ insee: "69123" });
  assert.equal(sub.h.url(), "/?insee=69123");
  assert.equal(sub.router.route?.name, "commune");
});

test("a screen knows it is closed, not left by a link followed in it", async () => {
  const h = fakeHistory("/");
  const seen: string[] = [];
  const router: Router = new Router(h.env, resolver(), async (m) => ({
    unmount: () => seen.push(`${m.name} ${router.closing ? "closed" : "left"}`),
  }));
  await router.go({ cam: "n1" });
  await router.go({ q: "rue" });
  await router.close();
  await settle();
  await router.go({ cam: "n2" });
  h.env.back(1);
  await settle();
  assert.deepEqual(seen, ["camera left", "recherche closed", "camera left", "camera left"]);
  assert.equal(router.closing, false);
  const deep = harness("/?cam=n9");
  await deep.router.apply();
  await deep.router.close();
  assert.equal(deep.router.closing, false);
});

test("deep links at load, every legacy parameter kept meaning what it means", async () => {
  for (const [url, name] of [
    ["/?cam=n1#18/45/4", "camera"],
    ["/?insee=75056", "commune"],
    ["/?page=vie-privee", "legal"],
    ["/?compte=motdepasse", "motdepasse"],
    ["/?mode=sombre&est=prudent&f=dome", null],
  ] as const) {
    const { router } = harness(url);
    await router.apply();
    assert.equal(router.route?.name ?? null, name, url);
  }
});

test("the register over the map (SITE_INDEX on): its steps are not ours, the map's address aside", async () => {
  const { h, log, router } = harness("/?cam=n1");
  await router.apply();
  h.openRegister("/registre/commune/69123");
  // a popstate on a register path is the register's
  h.popTo(1);
  await settle();
  assert.equal(router.route?.name, "camera");
  // while the register holds the address, a screen of the map is written aside, no step
  await router.go({ insee: "69123" });
  assert.equal(h.url(), "/registre/commune/69123");
  assert.equal(h.env.address(), "/?insee=69123");
  assert.equal(h.length(), 2);
  h.closeRegister();
  assert.equal(h.url(), "/?insee=69123");
  // Back onto the map's own step before the register
  h.popTo(0);
  await settle();
  assert.equal(router.route?.name, "camera");
  assert.deepEqual(log.slice(-2), ["unmount commune:69123", "mount camera:n1"]);
});

test("without the index, a register path is never interpreted as a screen", async () => {
  const { router } = harness("/registre/commune/69123");
  await router.apply();
  assert.equal(router.route, null);
});

test("the open screen asked again adds no step: ✕ closes it at once", async () => {
  // A tap on the camera whose sheet is open: ✕ and Escape went back to the same sheet.
  const { h, router } = harness("/");
  await router.go({ cam: "n1" });
  const steps = h.length();
  await router.go({ cam: "n1" });
  assert.equal(h.length(), steps);
  await router.close();
  await router.apply();
  assert.equal(h.url(), "/");
  assert.equal(router.route, null);
  // Another camera is a step: Back returns to the first (✕ closes them all).
  await router.go({ cam: "n1" });
  await router.go({ cam: "n2" });
  h.env.back(1);
  await settle();
  assert.equal(router.route?.params.cam, "n1");
});

test("the same screen asked twice while it mounts is mounted once and kept", async () => {
  const h = fakeHistory("/");
  const log: string[] = [];
  const defs: RouteDef[] = [
    { name: "a", host: "panel", params: ["a", "tab"], key: (q) => q.get("a") ?? "", example: null, lot: "t", load: async () => ({ mount: () => ({ unmount() {} }) }) },
  ];
  let release: () => void = () => {};
  const router = new Router(h.env, resolver(defs), async (m) => {
    await new Promise<void>((r) => (release = r));
    log.push(`mounted ${m.name} ${m.params.tab ?? ""}`);
    return {
      update: (p) => log.push(`update ${p.tab ?? ""}`),
      unmount: () => log.push(`unmount ${m.name}`),
    };
  });
  const first = router.go({ a: "1" });
  await router.go({ a: "1", tab: "x" }, { keep: true });
  release();
  await first;
  assert.deepEqual(log, ["mounted a ", "update x"]);
  assert.equal(router.route?.name, "a");
});
test("overlapping mounts: the latest wins, an earlier one is unmounted on arrival", async () => {
  const h = fakeHistory("/");
  const log: string[] = [];
  const slow: RouteDef[] = [
    { name: "a", host: "panel", params: ["a"], example: null, lot: "t", load: async () => ({ mount: () => ({ unmount() {} }) }) },
    { name: "b", host: "panel", params: ["b"], example: null, lot: "t", load: async () => ({ mount: () => ({ unmount() {} }) }) },
  ];
  let release: () => void = () => {};
  const router = new Router(h.env, resolver(slow), async (m) => {
    if (m.name === "a") await new Promise<void>((r) => (release = r));
    log.push(`mounted ${m.name}`);
    return { unmount: () => log.push(`unmount ${m.name}`) };
  });
  const first = router.go({ a: "1" });
  await router.go({ b: "1" });
  release();
  await first;
  assert.deepEqual(log, ["mounted b", "mounted a", "unmount a"]);
  assert.equal(router.route?.name, "b");
});
