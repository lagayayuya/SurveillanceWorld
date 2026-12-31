// 21. A camera corrected without an account: its height answered, the tab closed before it is sent
// (the draft is still there), sent, then published by the account made for it. Another visitor
// reads it. Nothing is asked meanwhile that the API would refuse.
import { refusals, throughOsm } from "./p20-add-visitor.mjs";
import { go } from "./toolbox.mjs";

export const fault = {
  what: "the drafts of a tab closed are lost",
  async apply(context, role) {
    if (role !== "me") return;
    await context.addInitScript(() => indexedDB.deleteDatabase("participation-drafts"));
  },
};

const line = (info) => `${go("fiche.line")}[data-line='${info}']`;
/** A choice's words, whatever their capitals and signs. */
const words = (s) => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
const pencil = (info) => `${line(info)} ${go("fiche.edit")}`;

export default async function (j) {
  const { camera } = j.place.p21;
  const me = await j.person();
  if (!(await me.fakeOsm())) {
    j.skipped = "this site has no fake OpenStreetMap (OSM_FAUX)";
    return;
  }
  let refused = refusals(me);
  await me.openCamera(camera.id, camera.at);
  j.step("answer the height");
  await me.press(pencil("height"));
  const highest = me.page.locator(
    `${go("modifier.choice")}[data-field='mount']:not([data-answer='unknown'])`,
  );
  await me.see(highest.last());
  const said = (await highest.last().textContent()).trim();
  await me.press(highest.last());
  j.ok(await me.reads(line("height"), words(said)), "the sheet says it", said);
  await me.healthy("a line answered");

  j.step("the tab closed before « envoyer »");
  // Kept as it is answered: the base has it a moment after the screen.
  await me.page.waitForTimeout(500);
  await me.page.close();
  me.page = await me.context.newPage();
  j.ok(refused.length === 0, "nothing asked that the API refuses", refused.join(", "));
  refused = refusals(me);
  await me.openCamera(camera.id, camera.at);
  j.need(
    (await me.shows(go("modifier.send"), 30_000)) && (await me.reads(line("height"), words(said))),
    "opened again, the answer is still there to send",
    await me.text(line("height")),
  );
  await me.press(go("modifier.send"));
  j.need(
    await me.reads(go("connexion.title"), /publier votre correction/i),
    "sent, the window that publishes it opens",
    await me.text(go("connexion.title")),
  );
  await me.healthy("the window that publishes");
  await me.shot("publier");
  j.ok(refused.length === 0, "nothing asked that the API refuses", refused.join(", "));

  j.step("« plus tard », and an account made in another browser");
  await me.press(go("connexion.without"));
  j.ok(
    await me.reads(go("fiche.waiting"), /publier votre correction.*en attendant/i),
    "the sheet says that the correction stays here meanwhile",
    await me.text(go("fiche.waiting")),
  );
  const elsewhere = await j.person({ role: "elsewhere" });
  await elsewhere.open(j.place.p1.link ?? "");
  await elsewhere.mapReady();
  await elsewhere.signInOsm(`Visite Ailleurs ${j.format}`);
  j.need(await elsewhere.shows(go("connexion.pseudonym")), "another browser makes an account");
  j.ok(
    (await elsewhere.page.locator(go("connexion.camera")).count()) === 0,
    "with nothing to publish: it is not there that the correction waits",
  );
  await elsewhere.type(go("connexion.pseudonym"), `pa21${j.format[0]}-ailleurs`);
  await elsewhere.press(go("connexion.go"));
  await elsewhere.gone(go("connexion.pseudonym"));
  const unsent = await elsewhere.api(`api/camera?camera=${camera.id}`);
  j.ok(unsent.body?.lines?.height?.class !== "upper", "and the correction is published by nobody");

  j.step("taken up again");
  await me.press(go("fiche.waiting-publish"));
  await throughOsm(me, `Visite Corrige ${j.format}`);
  j.need(await me.shows(go("connexion.camera")), "a new account sees what it publishes");
  j.ok(
    await me.reads(go("connexion.go"), /publier/i),
    "« publier »",
    await me.text(go("connexion.go")),
  );
  await me.type(go("connexion.pseudonym"), `pa21${j.format[0]}-neuf`);
  await me.press(go("connexion.go"));
  j.ok(await me.address("cam", camera.id), "back on the camera", me.page.url());
  j.need(await me.lit(go("fiche.sent-total"), 30_000), "published, with its points");
  await me.healthy("published");
  const other = await j.person({ role: "other" });
  const { body } = await other.api(`api/camera?camera=${camera.id}`);
  j.ok(
    body?.lines?.height?.class === "upper",
    "another visitor reads the correction",
    JSON.stringify(body?.lines?.height),
  );
}
