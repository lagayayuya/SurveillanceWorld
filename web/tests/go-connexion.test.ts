// The way back from OpenStreetMap (src/go/connexion/land.ts): where each return lands, and
// the line it says; « ↻ un autre » numbering as the API does (src/go/connexion/connexion.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { another, landingOf, leaves, noticeOf } from "../src/go/connexion/landing.ts";

const back = (outcome: string | null, password = false, why: string | null = null) =>
  ({ outcome, why, password }) as Parameters<typeof landingOf>[0];

test("no return lands nowhere", () => {
  assert.deepEqual(landingOf(back(null), "visitor", false), { to: "nothing" });
});

test("a first sign-in: the pseudonym signed out, the account if a session exists", () => {
  assert.deepEqual(landingOf(back("signup"), "visitor", false), { to: "pseudonym" });
  assert.deepEqual(landingOf(back("signup"), "signed", false), { to: "account", notice: null });
});

test("signed in on the way to a camera: its sheet, nothing else", () => {
  assert.deepEqual(landingOf(back("signed"), "signed", true), { to: "nothing" });
});

test("a line that repeats what the page shows goes away by itself, a refusal stays", () => {
  const said = (o: string) => noticeOf(o as Parameters<typeof noticeOf>[0], true, null);
  assert.deepEqual(["signed", "linked"].map(said).map(leaves), [true, true]);
  assert.deepEqual(["link_taken", "failed", "write_on"].map(said).map(leaves), [
    false,
    false,
    false,
  ]);
  assert.ok(leaves({ key: "account.signup.done", params: { name: "ivo" }, warn: false, why: null }));
});

test("signed in: the account and its line; signed out: the window and its line", () => {
  const l = landingOf(back("signed"), "signed", false);
  assert.deepEqual(l, {
    to: "account",
    notice: { key: "account.osm.outcome.signed", warn: false, why: null },
  });
  const d = landingOf(back("failed", false, "reseau"), "visitor", false);
  assert.deepEqual(d, {
    to: "signin",
    password: false,
    notice: { key: "account.osm.signin_failed", warn: true, why: "reseau" },
  });
});

test("through on OpenStreetMap without a session: never « Connexion réussie »", () => {
  const said = (session: "unknown" | "visitor") =>
    ["signed", "linked", "write_on"].map((o) => {
      const l = landingOf(back(o), session, false);
      return l.to === "signin" && [l.notice?.key, l.notice?.warn];
    });
  const kept = ["account.osm.not_kept", true];
  const failed = ["account.osm.signin_failed", true];
  assert.deepEqual(said("visitor"), [kept, kept, kept]);
  assert.deepEqual(said("unknown"), [failed, failed, failed]);
});

test("the password form: the window signed out, the account signed in", () => {
  assert.deepEqual(landingOf(back(null, true), "visitor", false), {
    to: "signin",
    notice: null,
    password: true,
  });
  assert.deepEqual(landingOf(back(null, true), "signed", false), { to: "account", notice: null });
});

test("what did not go through warns, with its reason; the rest does not keep one", () => {
  assert.equal(noticeOf("denied", false, null).warn, true);
  assert.equal(noticeOf("signups_closed", false, null).key, "account.signup.closed");
  assert.deepEqual(noticeOf("linked", true, "reseau"), {
    key: "account.osm.outcome.linked",
    warn: false,
    why: null,
  });
  assert.equal(noticeOf("failed", true, null).key, "account.osm.outcome.failed");
});

test("« ↻ un autre »: the next number, the old one replaced, 32 characters at most", () => {
  assert.equal(another("ivo_osm", 2), "ivo_osm_2");
  assert.equal(another("ivo_osm_2", 3), "ivo_osm_3");
  assert.equal(another("a".repeat(32), 2).length, 32);
});
