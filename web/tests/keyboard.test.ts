// Is the page to be put back in its place (src/keyboard.ts adrift)? iOS may leave it shifted once
// the keyboard has gone; it is never moved under someone typing.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register("./index-flag-hooks.mjs", import.meta.url);
const { adrift } = await import("../src/keyboard.ts");

/** In its place, no field, no keyboard. */
const at = { top: 0, offsetTop: 0, scale: 1, field: false, cover: 0 };

test("in its place: left alone", () => {
  assert.equal(adrift(at), false);
  assert.equal(adrift({ ...at, top: -0.4, offsetTop: 0.5 }), false);
});

test("the keyboard gone and the page still shifted: put back", () => {
  // Pushed down, black over the top bar (the capture of 29/12), by one reading or the other.
  assert.equal(adrift({ ...at, top: 330 }), true);
  assert.equal(adrift({ ...at, offsetTop: -330 }), true);
  // Left scrolled up: the document's, or the visual viewport's alone (`scrollY` still 0).
  assert.equal(adrift({ ...at, top: -330 }), true);
  assert.equal(adrift({ ...at, offsetTop: 24 }), true);
});

test("a keyboard open under a field: nothing moves, wherever the page stands", () => {
  const typing = { ...at, field: true, cover: 330 };
  assert.equal(adrift({ ...typing, offsetTop: 200 }), false);
  assert.equal(adrift({ ...typing, top: -200 }), false);
  assert.equal(adrift({ ...typing, top: 200 }), false);
});

test("a field focused, no keyboard measured: one scrolled up to show it is left alone", () => {
  // iOS scrolled by the keyboard's whole height covers nothing: still someone typing.
  assert.equal(adrift({ ...at, field: true, offsetTop: 330 }), false);
  assert.equal(adrift({ ...at, field: true, top: -330 }), false);
  // Pushed down is no typing's doing: a field the page chose itself, its keyboard never up.
  assert.equal(adrift({ ...at, field: true, top: 330 }), true);
});

test("a page she has zoomed is where she put it", () => {
  assert.equal(adrift({ ...at, scale: 2, offsetTop: 100 }), false);
});
