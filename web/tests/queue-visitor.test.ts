// What a visitor sends: kept on the device, nobody's, without one request, until somebody signs in
// (participate/queue.ts); who has just made an account publishes only what it has been shown.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fakeIndexedDB } from "./fakeidb.ts";

type Sent = { url: string; body: Record<string, unknown> };
let sent: Sent[] = [];
let answers: (s: Sent) => Response = () => Response.json({ game: null }, { status: 201 });
let db = fakeIndexedDB();
const stored = new Map<string, string>();
const events = { addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true };
Object.assign(globalThis, {
  window: { ...events, setTimeout: () => 0, location: { search: "", pathname: "/", hash: "" } },
  document: { ...events, visibilityState: "visible", documentElement: { hasAttribute: () => false } },
  localStorage: {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, v),
    removeItem: (k: string) => void stored.delete(k),
  },
  fetch: async (url: string, init?: RequestInit) => {
    const s = { url: String(url), body: JSON.parse(String(init?.body ?? "{}")) };
    sent.push(s);
    return answers(s);
  },
});
const { Queue, addedId } = await import("../src/participate/queue.ts");
const { pendingOf } = await import("../src/go/connexion/publier.ts");

const body = (kind: string, more = {}) =>
  ({ kind, build_id: "b", day: "2026-12-31", on_site: null, ...more }) as never;
const settle = () => new Promise((r) => setTimeout(r, 60));
const rows = () => db.rows("participation", "outbox") as { uuid: string; owner?: string; aside?: boolean }[];

beforeEach(() => {
  sent = [];
  stored.clear();
  db = fakeIndexedDB();
  (globalThis as { indexedDB?: unknown }).indexedDB = db;
  answers = () => Response.json({ game: null }, { status: 201 });
});

const visitor = async () => {
  const q = new Queue(() => {});
  q.nobody = true;
  await settle();
  return q;
};
const signIn = async (who: string) => {
  const q = new Queue(() => {});
  q.owner = who;
  await q.refresh();
  await q.flush("account");
  await settle();
  return q;
};

test("a visitor's send asks nothing of the API, whatever wakes the queue", async () => {
  const q = await visitor();
  await q.addAll([{ uuid: "u1", body: body("add", { lon: 2, lat: 48 }) }]);
  for (const why of ["online", "visible", "retry"]) await q.flush(why);
  await settle();
  assert.deepEqual(sent, []);
  assert.equal(q.needsLogin, true);
  assert.equal(q.unclaimed(q.items[0]), true);
  assert.equal(q.waiting(addedId("u1")).length, 1);
});

test("nobody known yet: who it is comes before anything leaves", async () => {
  let asked = 0;
  const q = new Queue(() => {}, () => {}, () => void asked++);
  await q.addAll([{ uuid: "u1", body: body("shape", { camera: "n1", answer: "ball" }) }]);
  await settle();
  assert.deepEqual(sent, []);
  assert.ok(asked > 0);
});

test("an account that exists has them at its next session, nothing to do", async () => {
  const v = await visitor();
  await v.addAll([
    { uuid: "u1", body: body("shape", { camera: "n1", answer: "ball" }) },
    { uuid: "u2", body: body("height", { camera: "n1", answer: "wall" }) },
  ]);
  await signIn("ana");
  assert.deepEqual(sent.map((s) => s.body.uuid), ["u1", "u2"]);
  assert.deepEqual(rows(), []);
});

test("a shared phone: what an account queued stays its own", async () => {
  const a = new Queue(() => {});
  a.owner = "ana";
  answers = () => Response.json({ error: "session" }, { status: 401 });
  await a.addAll([{ uuid: "hers", body: body("shape", { camera: "n1", answer: "ball" }) }]);
  await settle();
  sent = [];
  answers = () => Response.json({ game: null }, { status: 201 });
  await signIn("gil");
  assert.deepEqual(sent, []);
  assert.equal(rows()[0].owner, "ana");
});

test("a new account publishes what it was shown, and only that", async () => {
  const v = await visitor();
  await v.addAll([{ uuid: "mine", body: body("add", { lon: 2, lat: 48 }) }]);
  await v.addAll([{ uuid: "other", body: body("shape", { camera: "n9", answer: "ball" }) }]);
  const shown = pendingOf(await Queue.nobodys());
  assert.deepEqual(shown.map((p) => [p.camera, p.add]), [[addedId("mine"), true], ["n9", false]]);
  await Queue.leaveAside();
  await Queue.putBack(["mine"], "Neuf");
  const q = await signIn("neuf");
  assert.deepEqual(sent.map((s) => s.body.uuid), ["mine"]);
  // The other stays, said on its camera, and leaves when she says so.
  assert.equal(q.unclaimed(q.items[0]), true);
  await q.publish("n9");
  await settle();
  assert.deepEqual(sent.map((s) => s.body.uuid), ["mine", "other"]);
});

test("a page closed while the account is made: nothing leaves in silence", async () => {
  const v = await visitor();
  await v.addAll([{ uuid: "u1", body: body("add", { lon: 2, lat: 48 }) }]);
  const aside = await Queue.leaveAside();
  assert.deepEqual(aside, ["u1"]);
  await signIn("neuf");
  assert.deepEqual(sent, []);
  // No account was made of it: whoever signs in has it again.
  await Queue.putBack(aside);
  await signIn("ana");
  assert.deepEqual([...new Set(sent.map((s) => s.body.uuid))], ["u1"]);
});

test("refused once signed in: said, its answers kept", async () => {
  const v = await visitor();
  await v.addAll([{ uuid: "u1", body: body("add", { lon: 2, lat: 48 }) }]);
  answers = () => Response.json({ error: "removed" }, { status: 409 });
  const q = await signIn("ana");
  const r = q.refusal(addedId("u1"));
  assert.equal(r?.code, "removed");
  assert.equal(r?.items[0].body.lon, 2);
});

test("the figure of a send is counted once, whatever its pieces", () => {
  const about = { name: "Gargouille", kind: "ball", place: "Lyon 2e", points: 60 };
  const at = { tries: 0, about };
  const [p] = pendingOf([
    { uuid: "u1", body: body("add", { batch: "b1" }), ...at },
    { uuid: "u2", body: body("shape", { batch: "b1", camera: addedId("u1") }), ...at },
  ] as never);
  assert.deepEqual([p.points, p.uuids, p.name, p.add], [60, ["u1", "u2"], "Gargouille", true]);
});

test("one figure a send, whatever its pieces", () => {
  const about = { name: "Lynx", kind: "fixed", place: "", points: 50 };
  const camera = addedId("a1");
  const [added, mended] = pendingOf([
    { uuid: "a1", body: body("add", { lon: 2, lat: 48 }), about },
    { uuid: "a2", body: body("shape", { camera, answer: "bullet" }), about },
    { uuid: "b1", body: body("shape", { camera: "n9", batch: "b" }), about: { ...about, points: 35 } },
    { uuid: "b2", body: body("height", { camera: "n9", batch: "b" }), about: { ...about, points: 35 } },
  ]);
  assert.deepEqual([added.points, mended.points], [50, 35]);
});
