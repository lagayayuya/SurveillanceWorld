// What the API refused, kept in the tab (src/participate/refusals.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Item } from "../src/participate/queue.ts";
import { Refusals } from "../src/participate/refusals.ts";

function store(): Storage {
  const held = new Map<string, string>();
  return {
    getItem: (k: string) => held.get(k) ?? null,
    setItem: (k: string, v: string) => void held.set(k, v),
    removeItem: (k: string) => void held.delete(k),
  } as Storage;
}
const item = (camera: string, owner?: string): Item => ({
  uuid: `u-${camera}`,
  tries: 0,
  body: { kind: "height", camera, build_id: "B", day: "2026-12-22", on_site: null, answer: "first" },
  ...(owner ? { owner } : {}),
});

test("a refusal is found again by a page loaded again, until it is read", () => {
  const s = store();
  new Refusals(() => s).set("n1", { code: "too_far", items: [item("n1", "ivo")] });
  const again = new Refusals(() => s);
  assert.equal(again.get("n1", "ivo")?.code, "too_far");
  assert.deepEqual(again.get("n1", "ivo")?.items, [item("n1", "ivo")]);
  assert.equal(again.delete("n1"), true);
  assert.equal(new Refusals(() => s).get("n1", "ivo"), null);
  assert.equal(s.getItem("go-refusals"), null);
});

test("on a shared device a refusal is its author's alone", () => {
  const s = store();
  const r = new Refusals(() => s);
  r.set("n1", { code: "too_far", items: [item("n1", "ivo")] });
  assert.equal(r.get("n1", "ana"), null);
  assert.equal(r.get("n1", null), null);
  r.set("n2", { code: "too_far", items: [item("n2")] });
  assert.equal(r.get("n2", "ana")?.code, "too_far");
});

test("without a storage it lives with the page", () => {
  const r = new Refusals(() => {
    throw new Error("SecurityError");
  });
  r.set("n1", { code: "removed", items: [item("n1")] });
  assert.equal(r.get("n1", null)?.code, "removed");
});

test("a refusal stays unseen until opened, and a refused add is never pushed out", () => {
  const s = store();
  const add = (camera: string): Item => ({
    ...item(camera, "ivo"),
    body: { ...item(camera).body, kind: "add" },
  });
  const r = new Refusals(() => s);
  r.set("n1", { code: "outside_communes", items: [add("n1")] });
  for (let i = 2; i < 20; i++) r.set(`n${i}`, { code: "too_far", items: [item(`n${i}`)] });
  const again = new Refusals(() => s);
  assert.deepEqual(again.adds("ivo").map(([c]) => c), ["n1"]);
  assert.deepEqual(again.adds("ana"), []);
  assert.equal(again.unseen("ivo"), "n19");
  assert.equal(again.see("n19"), true);
  assert.equal(again.see("n19"), false);
  assert.equal(new Refusals(() => s).unseen("ivo"), "n18");
});

// Two tabs of one browser: two lists over one storage, each loaded before the other wrote.
const refusedAdd = (camera: string): Item => ({
  ...item(camera),
  body: { ...item(camera).body, kind: "add" } as Item["body"],
});
const two = () => {
  const s = store();
  const tab = () => new Refusals(() => s);
  return { a: tab(), b: tab(), tab };
};

test("erased in one tab: the other reading it does not bring it back", () => {
  const { a, b, tab } = two();
  a.set("1", { code: "outside_communes", items: [refusedAdd("1")] });
  assert.ok(b.get("1", null));
  a.delete("1");
  assert.equal(b.see("1"), false);
  assert.equal(b.get("1", null), null);
  assert.equal(tab().get("1", null), null);
});

test("taken up in one tab: what the other writes next leaves it gone", () => {
  const s = store();
  const first = new Refusals(() => s);
  first.set("1", { code: "outside_communes", items: [refusedAdd("1")] });
  first.set("2", { code: "outside_communes", items: [refusedAdd("2")] });
  const a = new Refusals(() => s);
  const b = new Refusals(() => s);
  a.delete("1");
  b.see("2");
  b.set("3", { code: "outside_region", items: [refusedAdd("3")] });
  assert.deepEqual(
    new Refusals(() => s).adds(null).map(([camera]) => camera),
    ["3", "2"],
  );
});

test("received in one tab while the other sleeps: neither one's write loses the other's", () => {
  const { a, b, tab } = two();
  a.set("1", { code: "outside_communes", items: [refusedAdd("1")] });
  b.set("2", { code: "outside_region", items: [refusedAdd("2")] });
  assert.deepEqual(
    tab()
      .adds(null)
      .map(([camera]) => camera),
    ["2", "1"],
  );
  assert.ok(a.get("2", null));
});
