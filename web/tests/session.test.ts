// Who is signed in, and a network that comes and goes (web/src/account/session.ts): asked as soon
// as it answers, whatever the page was doing when it did.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

type Answer = () => Promise<Response>;
let answer: Answer;
let asked = 0;
const store = new Map<string, string>();
Object.assign(globalThis, {
  window: { location: { pathname: "/", search: "", hash: "", origin: "http://site" } },
  history: { state: null },
  fetch: (path: string) => {
    if (path === "/api/me") asked++;
    return answer();
  },
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
});
const { callsWithout } = await import("../src/participate/api.ts");
const { followSession, session } = await import("../src/account/session.ts");

const ME = { author: "ada", pseudonym: "ada", reviewer: false, since: "2026-01", leaderboard: true };
const signed: Answer = async () => Response.json(ME);
const visitor: Answer = async () => Response.json({ error: "session" }, { status: 401 });
const lost: Answer = async () => {
  throw new TypeError("fetch failed");
};

/** The network as offline/net.ts says it. */
let down = false;
let told: ((off: boolean) => void)[] = [];
const net = {
  offline: () => down,
  onNet: (l: (off: boolean) => void) => told.push(l),
  probe: async () => {},
};
const say = (off: boolean) => {
  down = off;
  for (const l of told) l(off);
};
callsWithout({ ...net, kept: async () => undefined, suspect: () => {} });
const rest = () => new Promise((done) => setTimeout(done, 5));

beforeEach(async () => {
  told = [];
  answer = visitor;
  say(false);
  store.clear();
  followSession(net);
  await rest();
  assert.equal(session().state, "visitor");
  told = [];
  asked = 0;
});

test("a browser wrongly without network at the opening: asked as soon as the server answers", async () => {
  answer = signed;
  say(true);
  followSession(net);
  // Before the page has gone any further, the first request not even given up.
  await Promise.resolve();
  say(false);
  await rest();
  assert.equal(session().state, "signed");
});

test("a kept page, its account's name with it, then the network: its session is over, and said so", async () => {
  store.set("lacarte.gardees", "1");
  store.set("lacarte.compte", "ada");
  say(true);
  followSession(net);
  await rest();
  assert.equal(session().state, "signed");
  assert.equal(asked, 0);
  say(false);
  await rest();
  assert.equal(session().state, "visitor");
});

test("a request that never ends keeps nobody from asking again, and changes nothing once late", async () => {
  let late: (r: Response) => void = () => {};
  answer = () =>
    new Promise((done) => {
      late = done;
    });
  followSession(net);
  await rest();
  say(true);
  answer = signed;
  say(false);
  await rest();
  assert.equal(session().state, "signed");
  late(Response.json({ error: "session" }, { status: 401 }));
  await rest();
  assert.equal(session().state, "signed");
});

test("one request lost, the server there all the same: asked again once, not for ever", async () => {
  answer = async () => {
    answer = signed;
    throw new TypeError("fetch failed");
  };
  followSession(net);
  await rest();
  assert.equal(session().state, "signed");
  asked = 0;
  answer = lost;
  followSession(net);
  await rest();
  assert.equal(asked, 2);
});
