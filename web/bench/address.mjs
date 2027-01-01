// What an address of the site asks for, whichever way it is written: a place, a camera and a page
// of text have a path of their own (src/go/paths.ts); the benches read the parameters behind it. In
// the page, `window.__go.search()` says the same.
import { inside } from "../src/go/paths.ts";

export const asked = (url) => new URLSearchParams(inside(new URL(url, "http://here/")).search);
