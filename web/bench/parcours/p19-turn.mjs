// 19. The map turned under the hand, then a camera added on it: pinched twenty times it does not
// turn, two fingers (or the mouse's right button) turn it, the camera stands where the screen showed
// it, looks where it was aimed, and once touched and moved, the map half a turn round, stands where
// it was put. The compass brings the north back up.
import { go, metres } from "./toolbox.mjs";

export const fault = {
  what: "the map kept north up: a point aimed at on the turned one would be another",
  async apply(context, role) {
    if (role !== "me") return;
    await context.addInitScript(() => {
      const still = () => {
        const m = window.__map;
        if (!m) return requestAnimationFrame(still);
        m.dragRotate.disable();
        m.touchZoomRotate.disableRotation();
      };
      still();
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

/** Degrees from north from `a` to `b`. */
const heading = (a, b) => {
  const east = (b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180);
  return ((Math.atan2(east, b[1] - a[1]) * 180) / Math.PI + 360) % 360;
};
const apart = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

/** Numbers that look random and are the same at each run. */
function shaky(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** Twenty pinches in a row, in and out, each along its own line, as a hand does them: the fingers
 * tremble, and the line they draw leans by up to `lean` degrees. */
async function pinches(me, lean) {
  const any = shaky(7);
  const turned = [];
  for (let n = 0; n < 20; n++) {
    const { x, y } = await me.freeMiddle();
    const along = (any() * 80 - 100) * (Math.PI / 180);
    const by = (any() * 2 - 1) * lean * (Math.PI / 180);
    // Half the gap: from fingers nearly closed to a whole hand open.
    const [near, far] = [45 + any() * 60, 125 + any() * 40];
    const [from, to] = n % 2 ? [far, near] : [near, far];
    const path = (side) =>
      Array.from({ length: 25 }, (_, k) => {
        const [r, a] = [from + ((to - from) * k) / 24, along + (by * k) / 24];
        const [dx, dy] = [any() * 3 - 1.5, any() * 3 - 1.5];
        return { x: x + side * r * Math.cos(a) + dx, y: y + side * r * Math.sin(a) + dy };
      });
    await me.fingers([path(1), path(-1)], true);
    await me.atRest();
    turned.push((await me.turned()).bearing);
  }
  return turned;
}

export default (j) => play(j, 40, 180);

/** The camera added with the map turned to `first`, touched and moved with it turned to `second`. */
export async function play(j, first, second) {
  const { spot, points } = j.place.p19;
  const who = j.place.accounts(j.format).p19;
  j.env.harness?.givePoints(who, points);
  const me = await j.person({ who });
  await me.open(`#18.5/${spot[1]}/${spot[0]}`);
  await me.mapReady();
  j.ok(!(await me.turned()).compass, "the north up, no compass");

  if (me.phone) {
    j.step("pinch twenty times");
    const turned = await pinches(me, 24);
    const off = turned.filter((b) => Math.abs(b) > 0.01);
    j.ok(
      off.length === 0,
      "twenty pinches do not turn the map",
      off.map((b) => b.toFixed(1)).join(),
    );
    await me.page.goto("about:blank");
    await me.open(`#18.5/${spot[1]}/${spot[0]}`);
    await me.mapReady();
  }

  j.step("turn the map");
  const angle = await me.turnTo(first);
  const now = await me.turned();
  j.need(
    apart(angle, first) < 6 && now.compass,
    "turned by hand, its compass is there",
    `${angle}`,
  );
  j.ok(now.pitch === 0, "it stays flat");
  await me.healthy("the map turned");
  await me.shot("tournee");

  j.step("« + ajouter » on the turned map");
  await me.until(() => {
    const b = document.querySelector("#fab-add");
    return b && !b.hidden && b.getAttribute("aria-disabled") !== "true";
  });
  await me.press("#fab-add");
  await me.see(go("ajouter.place"));
  await me.see(tip);
  const middle = await me.freeMiddle();
  if (me.phone) await me.drag(middle, { x: middle.x - 50, y: middle.y + 40 });
  else {
    const spotted = { x: middle.x + 60, y: middle.y - 50 };
    await me.tapAt(spotted);
    await me.until(
      (s) => !document.querySelector(s)?.getAnimations({ subtree: true }).length,
      go("modifier.pin"),
      5000,
    );
  }
  const put = await ground(me);
  j.ok(apart((await me.turned()).bearing, angle) < 1, "adding keeps the angle");
  await me.shot("ajouter");
  await me.press(go("modifier.map-ok"));
  await me.see(go("ajouter.lines"));
  await me.press(`${go("ajouter.line")}[data-line='shape'] ${go("ajouter.edit")}`);
  await me.press(`${go("modifier.choice")}[data-field='shape'][data-answer='bullet']`);

  j.step("aim it");
  await me.press(`${go("ajouter.line")}[data-line='direction'] ${go("ajouter.edit")}`);
  await me.see(go("modifier.target"));
  await me.atRest();
  const free = await me.freeMiddle();
  if (me.phone) await me.drag(free, { x: free.x - 70, y: free.y + 50 });
  else await me.tapAt({ x: free.x - 90, y: free.y + 70 });
  await me.atRest();
  const target = await me.page.locator(go("modifier.target")).boundingBox();
  const aimed = await me.groundAt({
    x: target.x + target.width / 2,
    y: target.y + target.height / 2,
  });
  const deg = heading(put, aimed);
  await me.shot("viser");
  await me.press(go("modifier.map-ok"));
  await me.press(go("ajouter.send"));
  j.need(
    await me.until(() =>
      new URLSearchParams(window.__go?.search() ?? location.search).get("cam")?.startsWith("c"),
    ),
    "its sheet opens",
    me.page.url(),
  );
  const id = me.query("cam");
  const kept = async () => (await me.api(`api/camera?camera=${id}`)).body;
  /** Its lines once `there` holds: what is sent arrives one after the other, after the screen. */
  const once = async (there) => {
    let read = await kept();
    for (let n = 0; n < 60 && !there(read.lines); n++) {
      await me.page.waitForTimeout(250);
      read = await kept();
    }
    return read;
  };
  const added = await once((lines) => lines.direction.value?.length);
  const { position, direction } = added.lines;
  j.ok(
    metres(position.value, put) <= 0.5,
    "it is recorded where the screen showed it, to 0.5 m",
    `${metres(position.value, put).toFixed(2)} m`,
  );
  j.ok(
    direction.value?.length === 1 && apart(direction.value[0], deg) <= 1,
    "and looks where it was aimed, to a degree",
    `${direction.value} for ${deg.toFixed(1)}`,
  );
  await me.healthy("added on the turned map");

  j.step("turn it again, then touch the camera");
  await me.press(`${go("shell.panel")} button.x`);
  const half = await me.turnTo(second);
  await me.tapCamera(id);
  await me.atRest();
  j.ok(apart((await me.turned()).bearing, half) < 1, "a camera touched keeps the angle");
  await me.shot("touchee");
  if (added.rights?.move?.allowed !== false) {
    j.step("move it");
    await me.press(`${go("fiche.line")}[data-line='position'] ${go("fiche.edit")}`);
    await me.see(tip);
    const start = await ground(me);
    j.ok(metres(start, put) < 1.5, "taken up where it stands", `${metres(start, put)} m`);
    const m = await me.freeMiddle();
    if (me.phone) await me.drag(m, { x: m.x - 60, y: m.y + 30 });
    else await me.tapAt({ x: m.x + 80, y: m.y + 40 });
    const there = await ground(me);
    j.ok(metres(there, put) > 3, "it has moved");
    await me.press(go("modifier.map-ok"));
    await me.press(go("modifier.send"));
    // One's own camera, just added: no point for that, nothing says « +n ».
    await me.until((s) => !document.querySelector(s), go("modifier.send"), 30_000);
    const moved = await once((lines) => metres(lines.position.value, position.value) > 1);
    const after = moved.lines.position.value;
    j.ok(
      metres(after, there) <= 0.5,
      "moved, the map turned otherwise, it is recorded where the screen showed it",
      `${metres(after, there).toFixed(2)} m`,
    );
  }

  j.step("the compass");
  await me.press(`${go("shell.panel")} button.x`);
  await me.press(go("shell.north"));
  j.ok(await me.until(() => window.__map.getBearing() === 0), "pressed, the north comes back up");
  j.ok(!(await me.turned()).compass, "and the compass goes");
  j.ok(
    !/bearing|\/\d+(\.\d+)?\/-?\d+(\.\d+)?\/-?\d+(\.\d+)?\//.test(me.page.url()),
    "nothing of it in the address",
    me.page.url(),
  );
  await me.healthy("the north up again");
}
