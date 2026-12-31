// The drafts kept on the device (go/modifier/kept.ts): in a base of their own, for the tab closed
// too; the tab's storage of the version before taken in; a visitor's follow who signs in.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeIndexedDB } from "./fakeidb.ts";

const db = fakeIndexedDB();
const tab = new Map<string, string>();
Object.assign(globalThis, {
  indexedDB: db,
  sessionStorage: {
    getItem: (k: string) => tab.get(k) ?? null,
    setItem: (k: string, v: string) => void tab.set(k, v),
    removeItem: (k: string) => void tab.delete(k),
  },
});
const add = (uuid: string) => ({ uuid, at: [2, 48] as [number, number], changes: {}, dunno: [] });
/** The page loaded again: its module anew, the device as it is; `closed`: in a new tab. */
let turn = 0;
const page = async (closed = false) => {
  if (closed) tab.clear();
  const k = (await import(`../src/go/modifier/kept.ts?${++turn}`)) as typeof import("../src/go/modifier/kept.ts");
  await k.keptReady();
  return k;
};

test("what the version before left in the tab is taken in, once", async () => {
  tab.set("go-drafts", JSON.stringify([{ camera: "n1", who: "ana", changes: { height: "pole" }, dunno: [] }]));
  tab.set("go-add", JSON.stringify({ ...add("old"), who: "ana", near: true }));
  const k = await page();
  assert.equal(k.kept("n1", "ana")?.changes.height, "pole");
  assert.deepEqual(k.keptAdd("ana")?.near, []);
  assert.equal(k.kept("n1", "gil"), null, "a shared device");
  await k.keptReady();
  assert.equal(tab.has("go-drafts"), false);
  k.keepAdd("ana", null);
  k.keep("n1", "ana", null);
  await k.keptReady();
  assert.deepEqual(db.rows("participation-drafts", "kept"), []);
});

test("a tab closed and opened again finds its draft and its add", async () => {
  const k = await page();
  k.keep("n2", "", { changes: { shape: "ball" }, dunno: [] } as never);
  k.keepAdd("", add("u1"));
  await k.keptReady();
  const again = await page(true);
  assert.equal(again.kept("n2", "")?.changes.shape, "ball");
  assert.equal(again.keptAdd("")?.uuid, "u1");
  // Signed in since: hers, one of each.
  again.keep("n2", "ana", again.kept("n2", "ana"));
  await again.keptReady();
  assert.equal(again.kept("n2", "gil"), null);
  assert.equal(again.kept("n2", "ana")?.changes.shape, "ball");
  again.keep("n2", "ana", null);
  again.keepAdd("ana", null);
  await again.keptReady();
  assert.deepEqual(db.rows("participation-drafts", "kept"), []);
});

test("two tabs keep an add each; the oldest go beyond twelve; no date is kept", async () => {
  const one = await page(true);
  one.keepAdd("ana", add("one"));
  await one.keptReady();
  const two = await page(true);
  two.keepAdd("ana", add("one"));
  two.keepAdd("ana", null);
  two.keepAdd("ana", add("two"));
  one.keepAdd("ana", add("one"));
  await Promise.all([one.keptReady(), two.keptReady()]);
  for (let i = 0; i < 13; i++) two.keep(`n${i}`, "ana", { changes: {}, dunno: [] });
  await two.keptReady();
  const rows = db.rows("participation-drafts", "kept");
  assert.equal(rows.length <= 13, true);
  assert.equal(rows.some((r) => r.camera === "n12"), true);
  for (const r of rows) assert.equal(Object.keys(r).some((key) => /day|date|time/.test(key)), false);
});
