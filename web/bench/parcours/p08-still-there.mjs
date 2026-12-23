// 8. « Toujours là ? »: yes on a camera, no on another. What the sheet says then, the history, and
// the request for removal the team sees in the suivi.
import { go } from "./toolbox.mjs";

export const fault = {
  what: "« non » swallowed: the API answers « pending » and records nothing",
  async apply(context, role) {
    if (role !== "me") return;
    await context.route("**/api/contributions", (route) => {
      const body = route.request().postDataJSON();
      if (body.answer !== "not_found") return route.continue();
      return route.fulfill({ json: { uuid: body.uuid, status: "pending" } });
    });
  },
};

/** The history tab's rows, as read. */
async function history(person) {
  await person.press(go("fiche.tab-history"));
  await person.see(go("fiche.history"));
  return person.page.locator(go("fiche.history-row"));
}

const has = async (rows, pattern) =>
  rows
    .filter({ hasText: pattern })
    .first()
    .waitFor({ timeout: 20_000 })
    .then(
      () => true,
      () => false,
    );

export default async function (j) {
  const { yes, no } = j.place.p8;
  const accounts = j.place.accounts(j.format);
  const me = await j.person({ who: accounts.p8 });

  j.step("yes on the first");
  await me.openCamera(yes.id, yes.at);
  await me.see(go("fiche.still-yes"));
  await me.healthy("asked");
  await me.press(go("fiche.still-yes"));
  j.ok(
    await me.reads(go("fiche.still-said"), /merci, c’est noté/),
    "« oui »: the sheet thanks her",
    await me.text(go("fiche.still-said")),
  );
  await me.healthy("thanked");
  await me.shot("oui");
  j.ok(await has(await history(me), /l’a vue/), "the history says it was seen");
  await me.healthy("on the history");

  await me.back("from the sheet", () => window.__map !== undefined);
  j.step("no on the second");
  await me.openCamera(no.id, no.at);
  await me.see(go("fiche.still-no"));
  await me.press(go("fiche.still-no"));
  j.ok(
    await me.reads(go("fiche.still-said"), /disparition demandée, en attente de confirmation/),
    "« non »: the sheet says the removal is asked and waits",
    await me.text(go("fiche.still-said")),
  );
  await me.healthy("asked for removal");
  await me.shot("non");
  j.ok(await me.drawnAt(no.id, 20_000), "the camera stays on the map while the team decides");

  j.step("what another visitor sees");
  const other = await j.person({ role: "other" });
  await other.openCamera(yes.id, yes.at);
  j.ok(await has(await history(other), /l’a vue/), "another visitor reads « l'a vue »");
  await other.openCamera(no.id, no.at);
  j.ok((await other.text(go("fiche.gone"))) === null, "the second is not gone for anyone");

  j.step("the team's suivi");
  const team = await j.person({ role: "team" });
  await team.signInTeam(accounts.reviewer);
  const request = `${go("suivi.watch.item")}[data-type='removal'][data-camera='${no.id}']`;
  j.ok(await team.shows(request, 30_000), "the suivi lists the request to remove the second");
  j.ok(
    (await team.page.locator(`${go("suivi.watch.item")}[data-camera='${yes.id}']`).count()) === 0,
    "and nothing about the first",
  );
  await team.healthy("on the suivi");
  await team.shot("suivi");
}
