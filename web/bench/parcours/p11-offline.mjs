// 11. The network lost in the middle of a send: the counter « en attente d'envoi » says what
// waits, the camera's sheet open included; the network back, each change left once and only once,
// the counter is empty and the points are right.
import { go } from "./toolbox.mjs";

export const fault = {
  what: "the retried send lost: once offline, the API answers « published » and records nothing",
  async apply(context, role) {
    if (role !== "me") return;
    await context.route("**/api/contributions", (route) => {
      const body = route.request().postDataJSON();
      const game = { points: 20, lines: { [body.kind]: 20 }, pending: true };
      return route.fulfill({ json: { uuid: body.uuid, status: "published", game } });
    });
  },
};

const number = (text) => Number((text ?? "").match(/\+\s*(\d+)/)?.[1] ?? Number.NaN);
const pencil = (info) => `${go("fiche.line")}[data-line='${info}'] ${go("fiche.edit")}`;
const choice = (field, answer) =>
  `${go("modifier.choice")}[data-field='${field}'][data-answer='${answer}']`;

const points = async (person) => {
  const { body } = await person.api("api/me/dashboard");
  return body.points.total + body.points.pending;
};

/** What the account has sent about `camera`, as its own export says it. */
const sent = async (person, camera) => {
  const { body } = await person.api("api/me/export");
  return body.contributions.filter((c) => JSON.stringify(c).includes(camera));
};

/** The counter in sight: there, faded in, and nothing over it. Without network it is the « hors
 * ligne » bar's, in place of the map's own (docs/interface/map.md 1.11): one of them, never both. */
const COUNTERS = `#queue-count, ${go("shell.waiting")}`;
const counterSeen = (person) =>
  person.until(
    (counters) => {
      const shown = [...document.querySelectorAll(counters)].filter(
        (e) => !e.hidden && e.getClientRects().length,
      );
      if (shown.length !== 1) return false;
      const r = shown[0].getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return top === shown[0] || shown[0].contains(top);
    },
    COUNTERS,
    20_000,
  );

export default async function (j) {
  const { camera } = j.place.p11;
  const me = await j.person({ who: j.place.accounts(j.format).p11 });
  const before = await points(me);
  const earlier = (await sent(me, camera.id)).length;
  const owned = (await me.api(`api/camera?camera=${camera.id}`)).body.lines.owner.value;
  // Another answer than what is there, so that reading it back says something.
  const [answer, read] = owned === "public" ? ["business", /privée/] : ["public", /publique/];

  j.step("two lines changed");
  await me.openCamera(camera.id, camera.at);
  await me.press(pencil("height"));
  await me.press(choice("mount", "first"));
  await me.press(pencil("owner"));
  await me.press(choice("operator", answer));
  // Worked out once the sheet and the game's tables are there (« calculés à l'envoi » before).
  await me.reads(go("modifier.points"), /\+\s*\d/);
  const announced = number(await me.text(go("modifier.points")));

  j.step("the network drops as the first leaves");
  let dropped = false;
  let cut;
  const gone = new Promise((done) => {
    cut = done;
  });
  await me.context.route("**/api/contributions", async (route) => {
    if (dropped) return route.fallback();
    dropped = true;
    // It reaches the server, whose answer is lost on the way back.
    await route.fetch();
    await me.context.setOffline(true);
    await route.abort("internetdisconnected");
    cut(true);
  });
  await me.press(go("modifier.send"));
  // The network is down before anything is read or brought back (a lost send never ends the
  // wait: the check below then says it).
  await Promise.race([gone, me.page.waitForTimeout(me.patience).catch(() => {})]);
  j.ok(
    await me.reads("#queue-count", /[1-9] en attente d'envoi|[1-9] en attente d’envoi/, 30_000),
    "the counter says what waits to be sent",
    await me.text("#queue-count"),
  );
  j.ok(dropped, "a send was on its way when the network dropped");
  j.ok(await me.shows(go("fiche.name"), 5000), "the camera's sheet stays open");
  j.ok(
    await counterSeen(me),
    "the counter is in sight, the sheet open",
    await me.page.evaluate(
      (counters) =>
        JSON.stringify(
          [...document.querySelectorAll(counters)].map((e) => [
            e.textContent,
            e.hidden,
            e.getBoundingClientRect(),
          ]),
        ),
      COUNTERS,
    ),
  );
  await me.healthy("offline");
  await me.shot("hors-ligne");

  j.step("the network comes back");
  await me.context.setOffline(false);
  j.ok(
    await me.until(() => {
      const e = document.querySelector("#queue-count");
      return !e || e.hidden;
    }),
    "the counter empties",
    await me.text("#queue-count"),
  );
  await me.healthy("back online");
  await me.shot("de-retour");
  const mine = (await sent(me, camera.id)).slice(earlier);
  const kinds = mine.map((c) => c.kind).sort();
  j.ok(
    kinds.join() === "height,operator",
    "each change left once and only once",
    JSON.stringify(kinds),
  );
  const got = (await points(me)) - before;
  j.ok(got === announced && got > 0, "the points are right", `${got} / ${announced}`);
  const { body } = await me.api(`api/camera?camera=${camera.id}`);
  j.ok(
    body.lines.owner.value !== owned,
    "the API has her answers",
    JSON.stringify(body.lines.owner),
  );
  await me.back("after the send", () => window.__map !== undefined);
  await me.healthy("after Back");

  j.step("another visitor reads it");
  const other = await j.person({ role: "other" });
  await other.openCamera(camera.id, camera.at);
  const owner = `${go("fiche.line")}[data-line='owner']`;
  j.ok(await other.reads(owner, read), "another visitor reads her answer", await other.text(owner));
  await other.healthy("as another visitor");
}
