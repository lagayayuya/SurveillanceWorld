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
  const r = new Refusals(store);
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
