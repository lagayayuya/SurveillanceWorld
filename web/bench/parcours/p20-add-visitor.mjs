// 20. A camera added without an account: the same screen as anyone's, its field and its points, and
// not one request the API would refuse. Sent, it waits on the device: « plus tard », the page
// closed and opened again, it is still there, dashed, and « publier » leads to OpenStreetMap. The
// account made there sees its camera before it publishes it; one that exists already has nothing to
// do. Both come back to the camera, its points with it, and another visitor sees it.
import { bar } from "./p22-bar.mjs";
import { go } from "./toolbox.mjs";

export const fault = {
  what: "the send swallowed: the API answers « published » and records nothing",
  async apply(context, role) {
    if (role !== "me") return;
    await context.route("**/api/contributions", (route) => {
      const { uuid, kind } = route.request().postDataJSON();
      const game = { points: 10, lines: { [kind]: 10 }, pending: false };
      return route.fulfill({ json: { uuid, status: "published", game } });
    });
  },
};

const number = (text) => Number((text ?? "").match(/\+\s*(\d+)/)?.[1] ?? Number.NaN);
/** What only an account may ask. */
const HERS = /\/api\/(contributions|preview|modify|operators|facades)\b/;

/** What a visitor's page asks of the API that it would refuse, from now on. */
export function refusals(person) {
  const seen = [];
  person.page.on("response", (r) => {
    const path = new URL(r.url()).pathname;
    // Who is signed in: the one question whose answer is « nobody ».
    if (path === "/api/me") return;
    if (r.status() === 401 || HERS.test(path)) seen.push(`${r.status()} ${path}`);
  });
  return seen;
}

/** « continuer avec OpenStreetMap ↗ » on the fake one, and back on the site. */
export async function throughOsm(me, name) {
  me.j.step(`through OpenStreetMap as ${name}`);
  await me.press(go("connexion.osm"));
  await me.see("#osm-name");
  await me.type("#osm-name", name);
  await me.press("#osm-allow");
  await me.page.waitForURL((u) => u.href.startsWith(me.app));
}

/** « + ajouter » where the map stands, its shape said, « envoyer »: the window that publishes it. */
async function add(me, what) {
  const { j } = me;
  j.step(`${what}: « + ajouter » without an account`);
  await me.until(() => {
    const b = document.querySelector("#fab-add");
    return b && !b.hidden && b.getAttribute("aria-disabled") !== "true";
  });
  await me.press("#fab-add");
  await me.see(go("ajouter.place"));
  await me.atRest();
  await me.press(go("modifier.map-ok"));
  await me.see(go("ajouter.lines"));
  await me.press(`${go("ajouter.line")}[data-line='shape'] ${go("ajouter.edit")}`);
  await me.press(`${go("modifier.choice")}[data-field='shape'][data-answer='bullet']`);
  j.ok(
    await me.reads(go("ajouter.foot-points"), /\+\s*\d/, 30_000),
    `${what}: the points it is worth are said before it leaves`,
    await me.text(go("ajouter.foot-points")),
  );
  const points = number(await me.text(go("ajouter.foot-points")));
  const name = await me.text(go("ajouter.name"));
  await me.healthy(`${what}: what is seen`);
  await me.press(go("ajouter.send"));
  j.need(
    await me.reads(go("connexion.title"), /publier votre caméra/i),
    `${what}: sent, the window that publishes it opens`,
    await me.text(go("connexion.title")),
  );
  const card = await me.text(go("connexion.camera"));
  j.ok(
    card?.includes(name) && number(card) === points,
    `${what}: with the camera, its name and its points`,
    `${card} / ${name} +${points}`,
  );
  await me.healthy(`${what}: the window that publishes`);
  return { id: me.query("cam"), name, points };
}

/** « à publier » over an open sheet: a line under the bar, whose three buttons stay the finger's,
 * down to the narrowest phone. */
async function barClear(me) {
  const { j } = me;
  const size = me.page.viewportSize();
  for (const width of [size.width, 320]) {
    await me.page.setViewportSize({ width, height: size.height });
    await me.atRest();
    const wrong = (await bar(me)).filter(Boolean);
    const line = await me.page.evaluate(() => {
      const r = document.querySelector("#queue-count").getBoundingClientRect();
      const under = document.querySelector("#fab-filters").getBoundingClientRect().bottom;
      return r.top >= under && r.width === innerWidth ? "" : [r.x, r.y, r.width, r.height].join();
    });
    j.ok(
      !wrong.length && !line,
      `at ${width} px « publier » covers none of the bar's buttons`,
      [...wrong, line].join(" "),
    );
  }
  await me.page.setViewportSize(size);
  await me.atRest();
}

/** Back on the camera, published: its points said, and another visitor sees it. */
async function published(me, camera, what) {
  const { j } = me;
  // Somebody who comes now: a page open since before learns of it later.
  const other = await j.person({ role: "other" });
  j.ok(await me.address("cam", camera.id), `${what}: back on the camera`, me.page.url());
  j.need(await me.lit(go("fiche.sent-total"), 30_000), `${what}: published, with its points`);
  const got = number(await me.text(go("fiche.sent-total")));
  j.ok(got === camera.points, `${what}: those announced`, `${got}/${camera.points}`);
  j.ok(
    await me.reads(go("fiche.name"), new RegExp(camera.name)),
    `${what}: under its name`,
    await me.text(go("fiche.name")),
  );
  j.ok((await me.page.locator(go("fiche.waiting")).count()) === 0, `${what}: nothing waits`);
  await me.healthy(`${what}: published`);
  const { status, body } = await other.api(`api/camera?camera=${camera.id}`);
  j.need(status === 200, `${what}: another visitor's API has it`, String(status));
  const [lon, lat] = body.lines.position.value;
  await other.open(`#19/${lat}/${lon}`);
  await other.mapReady();
  j.ok(await other.drawnAt(camera.id, 30_000), `${what}: another visitor sees it on the map`);
}

export default async function (j) {
  const { first, second } = j.place.p20;
  const osmName = `Visite Osmnom ${j.format}`;
  const pseudonym = `pa20${j.format[0]}-neuf`;
  const me = await j.person();
  if (!(await me.fakeOsm())) {
    j.skipped = "this site has no fake OpenStreetMap (OSM_FAUX)";
    return;
  }
  let refused = refusals(me);
  await me.open(`#19/${first[1]}/${first[0]}`);
  await me.mapReady();
  const one = await add(me, "a new account");
  await me.shot("publier");

  j.step("« plus tard »");
  await me.press(go("connexion.without"));
  j.ok(await me.address("compte", null), "« plus tard » closes the window");
  j.ok(
    await me.reads(go("fiche.waiting"), /publier votre caméra.*en attendant/i),
    "the camera's sheet says that it stays here meanwhile",
    await me.text(go("fiche.waiting")),
  );
  await me.healthy("« plus tard »");
  await me.shot("plus-tard");
  if (me.phone) await barClear(me);

  j.step("the network goes and comes back, the sheet open");
  await me.context.setOffline(true);
  j.ok(
    await me.until(
      (s) => !document.querySelector(s)?.getClientRects().length,
      go("fiche.waiting-publish"),
    ),
    "without network the sheet has no « publier »: nobody can sign in",
  );
  await me.context.setOffline(false);
  j.ok(await me.shows(go("fiche.waiting-publish"), 30_000), "it has it again once the network is");
  j.ok(refused.length === 0, "nothing asked that the API refuses", refused.join(", "));

  j.step("the page closed, opened again");
  await me.page.close();
  me.page = await me.context.newPage();
  refused = refusals(me);
  await me.open(`#19/${first[1]}/${first[0]}`);
  await me.mapReady();
  j.ok(
    await me.shows(`${go("modifier.waiting")}.nw9`, 30_000),
    "the camera is still on this device's map, dashed",
  );
  await me.press(go("modifier.waiting"));
  await me.press(go("fiche.waiting-publish"));
  j.ok(await me.shows(go("connexion.camera")), "« publier » opens the window again");
  j.ok(refused.length === 0, "nothing asked meanwhile that the API refuses", refused.join(", "));
  await throughOsm(me, osmName);
  j.need(await me.shows(go("connexion.pseudonym")), "a new account chooses its pseudonym");
  j.ok(
    await me.reads(go("connexion.camera"), new RegExp(one.name)),
    "its camera in sight",
    await me.text(go("connexion.camera")),
  );
  j.ok(
    (await me.text("#go-connexion-accept"))?.includes("conditions"),
    "the terms said by the button",
  );
  await me.healthy("on the welcome");
  await me.shot("bienvenue");
  const other = await j.person({ role: "other" });
  j.ok(
    (await other.api(`api/camera?camera=${one.id}`)).status === 404,
    "nothing is published before « publier ma caméra »",
  );
  await me.type(go("connexion.pseudonym"), pseudonym);
  await me.press(go("connexion.go"));
  await published(me, one, "a new account");
  await me.shot("publiee");

  const again = await j.person({ role: "me" });
  await again.open(`#19/${second[1]}/${second[0]}`);
  await again.mapReady();
  const two = await add(again, "an account that exists");
  await throughOsm(again, osmName);
  await published(again, two, "an account that exists");
  j.ok(
    (await again.api("api/me")).body?.pseudonym === pseudonym,
    "the account is the one made before",
  );
}
