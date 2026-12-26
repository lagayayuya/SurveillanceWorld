// The shield without a coat of arms (go/blason.ts): the place's initial (board G-Icones), and
// the image address kept only when the image loads (go/data.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { initial } from "../src/go/blason.ts";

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
