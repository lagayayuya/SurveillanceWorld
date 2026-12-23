// 6. A camera moved: the mouse takes it up and puts it down, then clicks the place; the finger
// slides the map under it. Reloaded, it stands there to 0.5 m; another visitor sees it there and
// nothing at its old place.
import { go, metres } from "./toolbox.mjs";

export const fault = {
  what: "the move swallowed: the API answers « published » and records nothing",
  async apply(context, role) {
    if (role !== "me") return;
    await context.route("**/api/contributions", (route) => {
      const body = route.request().postDataJSON();
      const game = { points: 9, lines: { position: 9 }, pending: true };
      return route.fulfill({ json: { uuid: body.uuid, status: "published", game } });
    });
  },
};

const tip = `${go("modifier.pin")} ${go("modifier.pin-tip")}`;

/** The ground under the camera held: where the screen says it will stand. */
async function ground(person) {
  await person.atRest();
  const box = await person.page.locator(tip).first().boundingBox();
  return person.groundAt({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
}

export default async function (j) {
  const { camera, points } = j.place.p6;
  const who = j.place.accounts(j.format).p6;
  // Moving is earned: the account is given the points it takes, straight in the database.
  j.env.harness?.givePoints(who, points);
  const me = await j.person({ who });

  j.step("open the camera and take up its position");
  await me.openCamera(camera.id, camera.at, 19);
  const { body: sheet } = await me.api(`api/camera?camera=${camera.id}`);
  const old = sheet.lines.position.value;
  const pencil = `${go("fiche.line")}[data-line='position'] ${go("fiche.edit")}`;
  // On a test site nothing gives the points but the database, by hand. Asked of the API: the
  // sheet shows the pencil until its answer says this account may not move yet.
  if (!j.env.harness && sheet.rights?.move?.allowed === false) {
    j.skipped = `${who} has not the points to move a camera`;
    return;
  }
  await me.press(pencil);
  await me.see(tip);
  await me.atRest();
  const start = await ground(me);
  j.ok(metres(start, old) < 1.5, "it is taken up where it stands", `${metres(start, old)} m`);
  await me.healthy("moving");
  // Read now, said at the end: the rest of the journey is judged whatever it says.
  const quiet = await me.quiet();

  if (me.phone) {
    j.step("slide the map under it with a finger");
    const middle = await me.freeMiddle();
    // The camera stays: the ground slides under it, so it goes where the finger comes from.
    const from = { x: middle.x + 40, y: middle.y - 30 };
    await me.drag(from, { x: from.x - 90, y: from.y + 40 });
    await me.atRest();
  } else {
    j.step("take it up with the mouse and put it down");
    const grip = await me.page.locator(go("modifier.lift")).boundingBox();
    const hand = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
    await me.drag(hand, { x: hand.x + 90, y: hand.y - 30 });
    const put = await ground(me);
    j.ok(metres(put, start) > 3, "carried by the mouse, it goes with it", `${metres(put, start)}`);
    j.step("then click the place");
    const spot = await me.screenOf(old);
    const click = { x: spot.x + 70, y: spot.y + 50 };
    const there = await me.groundAt(click);
    await me.tapAt(click);
    await me.until(
      (sel) => !document.querySelector(sel)?.getAnimations({ subtree: true }).length,
      go("modifier.pin"),
      5000,
    );
    j.ok(
      metres(await ground(me), there) < 0.6,
      "a click puts it at the place clicked",
      `${metres(await ground(me), there)} m`,
    );
  }
  const aimed = await ground(me);
  j.ok(metres(aimed, old) > 3, "it has moved", `${metres(aimed, old).toFixed(1)} m`);
  await me.shot("pose");

  j.step("keep the place and send");
  await me.press(go("modifier.map-ok"));
  await me.see(go("modifier.send"));
  // The « +n » of the send lasts a few seconds: noted as it is put, where it comes to rest (its
  // right edge at its `left`, by translateX(-100%)), with the button it stands by.
  await me.page.evaluate(() => {
    new MutationObserver((_, observer) => {
      const pill = document.querySelector("[data-go='fiche.sent-pill']");
      if (!pill) return;
      observer.disconnect();
      const button = [...document.querySelectorAll("[data-go^='shell.']")]
        .find((b) => ["shell.account", "shell.menu"].includes(b.dataset.go) && b.offsetWidth)
        .getBoundingClientRect();
      window.__pill = {
        left: pill.offsetLeft - pill.offsetWidth,
        right: pill.offsetLeft,
        top: pill.offsetTop,
        button: [Math.round(button.right), Math.round(button.bottom)],
        width: innerWidth,
      };
    }).observe(document.body, { childList: true });
  });
  await me.press(go("modifier.send"));
  j.need(await me.lit(go("fiche.sent-total"), 30_000), "the send is said, with its points");
  const pill = await me.page.evaluate(() => window.__pill ?? null);
  j.ok(
    pill !== null &&
      pill.left >= 0 &&
      pill.right <= pill.width &&
      Math.abs(pill.right - pill.button[0]) <= 10 &&
      Math.abs(pill.top - pill.button[1]) <= 20,
    "the « +n » comes by the account's button (« ⋯ » on a phone), on the screen",
    JSON.stringify(pill),
  );
  await me.healthy("after sending");
  const recorded = (await me.api(`api/camera?camera=${camera.id}`)).body.lines.position.value;
  j.ok(
    metres(recorded, aimed) <= 0.5,
    "the API has it where she put it, to 0.5 m",
    `${metres(recorded, aimed).toFixed(2)} m`,
  );

  j.step("reload");
  await me.page.reload();
  await me.mapReady();
  await me.see(go("fiche.name"));
  const there = (at) => at !== null && metres(at, aimed) <= 0.5;
  const after = await me.drawnWhen(camera.id, there);
  j.ok(
    after && metres(after, aimed) <= 0.5,
    "reloaded, it stands at the same place to 0.5 m",
    after ? `${metres(after, aimed).toFixed(2)} m` : "not drawn",
  );
  await me.healthy("reloaded");
  await me.shot("recharge");
  await me.back("from the sheet", () => window.__map !== undefined);

  j.step("another visitor looks");
  const other = await j.person({ role: "other" });
  await other.open(`#19/${old[1]}/${old[0]}`);
  await other.mapReady();
  const seen = await other.drawnWhen(camera.id, there);
  j.ok(
    seen && metres(seen, aimed) <= 0.5,
    "another visitor sees it at its new place",
    seen ? `${metres(seen, aimed).toFixed(2)} m` : "not drawn",
  );
  const left = Object.entries(await other.cameras()).filter(([, c]) => metres(c.at, old) < 1.5);
  j.ok(left.length === 0, "nothing is left at its old place", JSON.stringify(left));
  await other.healthy("as another visitor");
  await other.shot("autre-visiteur");
  j.ok(quiet, "while she chooses the place and touches nothing, the map stops redrawing");
}
