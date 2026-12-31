// The communes an address asks to keep (src/go/horsligne/icon.ts): written by the « hors ligne »
// page for the home screen's icon, and read back from an address anyone can write.
import assert from "node:assert/strict";
import { test } from "node:test";
import { asked, handled, listed, MOST } from "../src/go/horsligne/icon.ts";

test("the codes of what is kept, and back", () => {
  assert.equal(listed(["69266", "2A004"]), "69266,2A004");
  assert.deepEqual(asked("69266,2A004"), ["69266", "2A004"]);
  assert.deepEqual(asked("69266%2C69256"), [], "read once decoded, as URLSearchParams gives it");
});

test("only codes of communes, each once, and no more than a few", () => {
  assert.deepEqual(asked(null), []);
  assert.deepEqual(asked(""), []);
  assert.deepEqual(asked("69266,69266, 69256"), ["69266", "69256"]);
  assert.deepEqual(asked("6926,692660,2C004,../69266,<b>,69a66,-6926"), []);
  const many = Array.from({ length: 500 }, (_, i) => String(10000 + i));
  assert.deepEqual(asked(many.join()), many.slice(0, MOST));
  assert.equal(listed(many).split(",").length, MOST);
  assert.deepEqual(asked(`${"x".repeat(100_000)},69266`), [], "nothing read far into a long one");
});

test("an icon opens the map once its list is dealt with, and the page for another list", () => {
  const at = (search: string, done: string | null, icon = true) =>
    handled(new URLSearchParams(search), done, icon);
  assert.equal(at("?horsligne&garder=69266,69256", "69266,69256"), true);
  assert.equal(at("?horsligne&garder=69266,69256", null), false);
  assert.equal(at("?horsligne&garder=69266,69256", "69266"), false);
  assert.equal(at("?horsligne", ""), false);
  assert.equal(at("?horsligne&garder=69266", "69266", false), false, "in a tab the page stays");
});
