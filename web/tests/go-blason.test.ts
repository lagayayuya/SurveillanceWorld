// The shield without a coat of arms (go/blason.ts): the place's initial (board G-Icones), and
// the image address kept only when the image loads (go/data.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { initial, shield } from "../src/go/blason.ts";

test("the initial is the proper name's first letter, its article left out, its accent kept", () => {
  for (const [name, letter] of [
    ["Vernon", "V"],
    ["Évreux", "É"],
    ["évreux", "É"],
    ["Le Neubourg", "N"],
    ["La Rochelle", "R"],
    ["Les Andelys", "A"],
    ["L'Isle-Adam", "I"],
    ["L’Haÿ-les-Roses", "H"],
    ["Laon", "L"],
    ["Lens", "L"],
    ["Lescar", "L"],
    ["Œting", "Œ"],
    ["Paris 4e", "P"],
  ])
    assert.equal(initial(name), letter, name);
});

test("no name, no letter: never a sign or a figure in the shield", () => {
  for (const name of ["", "…", "01004", null, undefined]) assert.equal(initial(name), "");
});

test("the initial stands from the first draw until the coat of arms' image has arrived", () => {
  // Asked (undefined) or known to have none (null): the letter; arrived: the image alone.
  for (const src of [undefined, null])
    assert.deepEqual(shield(src, "Le Neubourg"), { src, empty: true, letter: "N" });
  assert.deepEqual(shield("/c/27428.png", "Le Neubourg"), {
    src: "/c/27428.png",
    empty: false,
    letter: "",
  });
});
