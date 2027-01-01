// 7. Two cameras added: the first keeps the name it is drawn, the second is given one; the first
// is then undone. It is gone from the map, from the points and from the account; the second stays.
import { go, metres } from "./toolbox.mjs";

export const fault = {
  what: "« annuler » answered « undone » by nobody: the API takes nothing back",
  async apply(context, role) {
    if (role !== "me") return;
    await context.route("**/api/contributions/undo", (route) => {
      const { uuid } = route.request().postDataJSON();
      return route.fulfill({ json: { uuid, status: "undone", undone: [uuid] } });
    });
    await context.route("**/api/contributions/withdraw", (route) => {
      const { uuid } = route.request().postDataJSON();
      return route.fulfill({ json: { uuid, status: "withdrawn" } });
    });
  },
};

const WRITTEN = "Hibou Discret";
const number = (text) => Number((text ?? "").match(/\+\s*(\d+)/)?.[1] ?? Number.NaN);
const tip = `${go("modifier.pin")} ${go("modifier.pin-tip")}`;

const account = async (person) => {
  const { body } = await person.api("api/me/dashboard?limit=100");
  return {
    points: body.points.total + body.points.pending,
    cameras: JSON.stringify(body.inventory),
  };
};

/** « + ajouter » where the map stands, one thing seen, sent, its name `written` or kept. */
export async function add(me, what, written = null) {
  const j = me.j;
  j.step(`${what}: « + ajouter »`);
  await me.until(() => {
    const b = document.querySelector("#fab-add");
    return b && !b.hidden && b.getAttribute("aria-disabled") !== "true";
  });
  await me.press("#fab-add");
  await me.see(go("ajouter.place"));
  await me.see(tip);
  await me.atRest();
  const box = await me.page.locator(tip).first().boundingBox();
  const at = await me.groundAt({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await me.press(go("modifier.map-ok"));
  await me.see(go("ajouter.lines"));
  j.step(`${what}: its shape`);
  await me.press(`${go("ajouter.line")}[data-line='shape'] ${go("ajouter.edit")}`);
  await me.press(`${go("modifier.choice")}[data-field='shape'][data-answer='bullet']`);
  await me.healthy(`${what}: what is seen`);
  j.step(`${what}: name it and send`);
  if (written) {
    await me.press(go("ajouter.rename"));
    await me.see(go("noms.dialog"));
    await me.healthy(`${what}: the name`);
    await me.type(go("noms.input"), written);
    await me.press(go("noms.keep"));
  }
  const name = written ?? (await me.text(go("ajouter.name")));
  await me.press(go("ajouter.send"));
  j.need(await me.lit(go("fiche.sent-total"), 30_000), `${what}: said, with its points`);
  const points = number(await me.text(go("fiche.sent-total")));
  j.ok(
    await me.until(() =>
      new URLSearchParams(window.__go?.search() ?? location.search).get("cam")?.startsWith("c"),
    ),
    `${what}: the new camera's sheet opens`,
    me.page.url(),
  );
  const id = me.query("cam");
  j.ok(
    await me.reads(go("fiche.name"), new RegExp(name)),
    `${what}: it bears the name ${written ? "written" : "kept"}, « ${name} »`,
    await me.text(go("fiche.name")),
  );
  await me.healthy(`${what}: added`);
  await me.shot(what.replace(/\W+/g, "-"));
  return { id, name, at, points };
}

export default async function (j) {
  const { first, second } = j.place.p7;
  const me = await j.person({ who: j.place.accounts(j.format).p7 });
  const before = await account(me);

  await me.open(`#19/${first[1]}/${first[0]}`);
  await me.mapReady();
  const one = await add(me, "the first");
  // Closed by its cross, then the map slid to the next place.
  await me.press(`${go("shell.panel")} button.x`);
  await me.bring(second);
  const two = await add(me, "the second", WRITTEN);
  j.ok(one.id !== two.id && metres(one.at, two.at) > 20, "two cameras, at two places");
  const both = await account(me);
  j.ok(
    both.points - before.points === one.points + two.points,
    "the account got the points of both",
    `${both.points - before.points} / ${one.points} + ${two.points}`,
  );

  j.step("undo the first");
  await me.press(`${go("shell.panel")} button.x`);
  await me.bring(one.at);
  await me.tapCamera(one.id);
  await me.see(go("fiche.pending-undo"));
  j.ok(
    await me.until(() => !document.querySelector("[data-go='fiche.sent']"), null, 1000),
    "the first's sheet open, the map no longer says the second was added",
  );
  await me.press(go("fiche.pending-undo"));
  j.ok(
    await me.until(
      (id) => {
        const m = window.__map;
        const layers = ["cameras", "camera-selected", "cameras~live", "camera-selected~live"];
        return !m
          .queryRenderedFeatures({ layers: layers.filter((l) => m.getLayer(l)) })
          .some((f) => f.properties.id === id);
      },
      one.id,
      30_000,
    ),
    "it is gone from the map",
  );
  await me.healthy("undone");
  await me.shot("annulee");
  const after = await account(me);
  j.ok(
    after.points - before.points === two.points,
    "its points are gone from the account, the second's stay",
    `${after.points - before.points} / ${two.points}`,
  );
  j.ok(
    !after.cameras.includes(one.id) && after.cameras.includes(two.id),
    "the account's inventory has the second only",
    after.cameras.slice(0, 200),
  );

  j.step("her account page");
  await me.open("?compte");
  await me.see(go("compte.inventory"));
  const listed = async () =>
    (await me.page.locator(go("compte.camera")).allTextContents()).join(" | ");
  j.ok(await me.reads(go("compte.inventory"), new RegExp(two.name)), "the page lists the second");
  j.ok(!(await listed()).includes(one.name), "and not the first", await listed());
  await me.healthy("on her account");
  await me.back(
    "from the account",
    () =>
      !new URLSearchParams(window.__go?.search() ?? location.search).has("compte") &&
      window.__map !== undefined,
  );

  j.step("another visitor looks");
  const other = await j.person({ role: "other" });
  await other.open(`#19/${two.at[1]}/${two.at[0]}`);
  await other.mapReady();
  j.ok(await other.drawnAt(two.id, 30_000), "another visitor sees the second");
  await other.open(`#19/${one.at[1]}/${one.at[0]}`);
  await other.mapReady();
  const near = Object.entries(await other.cameras()).filter(([, c]) => metres(c.at, one.at) < 3);
  j.ok(near.length === 0, "and nothing where the first was", JSON.stringify(near));
  await other.healthy("as another visitor");

  // The whole of France only: the region's north was once refused as « outside » (2026-12-23).
  const { north } = j.place.p7;
  if (!north) return;
  await me.open(`#19/${north[1]}/${north[0]}`);
  await me.mapReady();
  const calais = await add(me, "in Calais");
  const { body } = await me.api(`api/camera?camera=${calais.id}`);
  const recorded = body?.lines?.position?.value;
  j.ok(
    recorded && metres(recorded, calais.at) < 1,
    "the API has the Calais camera where she put it",
    JSON.stringify(recorded),
  );
}
