// 12. The team's page (/revue, an administrator): a change of one account undone (the map and its
// author's points follow), a request to remove a camera accepted, an account limited (its next
// send is refused, with the right sentence). The author is this journey's own account: no other
// journey's account is touched.
import { go } from "./toolbox.mjs";

export const fault = {
  what: "the limit swallowed: the team is told it is set and nothing is recorded",
  async apply(context, role) {
    if (role !== "team") return;
    await context.route("**/api/review/suivi/limit", (route) => {
      const { account, per_day } = route.request().postDataJSON();
      return route.fulfill({ json: { account, per_day } });
    });
  },
};

const pencil = (info) => `${go("fiche.line")}[data-line='${info}'] ${go("fiche.edit")}`;
const choice = (field, answer) =>
  `${go("modifier.choice")}[data-field='${field}'][data-answer='${answer}']`;

const points = async (person) => {
  const { body } = await person.api("api/me/dashboard");
  return body.points.total + body.points.pending;
};

/** « confirmer », and the password again when the page asks it. */
async function confirm(team) {
  await team.press(go("suivi.confirm.yes"));
  await team.until(
    () =>
      document.querySelector("#review-reauth[open]") !== null ||
      document.querySelector("[data-go='suivi.confirm']") === null,
  );
  if (await team.page.locator("#review-reauth[open]").count()) {
    await team.type("#review-reauth-password", "bench-password-not-a-secret");
    await team.press("#review-reauth button[type=submit]");
    await team.gone("#review-reauth[open]");
  }
}

export default async function (j) {
  const { change, remove, after } = j.place.p12;
  const names = j.place.accounts(j.format);
  const me = await j.person({ who: names.p12 });
  const before = (await me.api(`api/camera?camera=${change.id}`)).body.lines.shape;
  // A shape it does not have: a change, not a confirmation.
  const answer = before.value === "dome" ? "bullet" : "dome";
  const seen = await j.person({ role: "other" });
  await seen.openCamera(change.id, change.at);
  const drawnBefore = (await seen.cameras())[change.id]?.k;

  j.step("the author changes a shape");
  await me.openCamera(change.id, change.at);
  await me.press(pencil("shape"));
  // The account may have points already (a test site's): only the difference counts.
  const start = await points(me);
  await me.press(choice("shape", answer));
  await me.press(go("modifier.send"));
  j.need(await me.lit(go("fiche.sent-total"), 30_000), "the change is sent");
  const earned = (await points(me)) - start;
  j.need(earned > 0, "with points", String(earned));
  const changed = (await me.api(`api/camera?camera=${change.id}`)).body.lines.shape.value;
  j.need(changed !== before.value, "and the camera has its new shape", JSON.stringify(changed));

  j.step("and says another camera is gone");
  await me.openCamera(remove.id, remove.at);
  await me.press(go("fiche.still-no"));
  j.need(
    await me.reads(go("fiche.still-said"), /en attente/),
    "the removal is asked",
    await me.text(go("fiche.still-said")),
  );

  const all = await points(me);

  j.step("the team signs in");
  const team = await j.person({ role: "team" });
  await team.signInTeam(names.team);
  await team.healthy("on the team's page");

  j.step("undo the change");
  await team.press(`${go("suivi.tab")}[data-tab='journal']`);
  const line = team.page
    .locator(go("suivi.journal.row"))
    .filter({ hasText: names.p12 })
    .filter({ has: team.page.locator(`${go("suivi.journal.act")}[data-act$='undo']`) });
  j.need(await team.shows(line.first()), "the journal has her change, with « défaire »");
  await team.healthy("on the journal");
  await team.shot("journal");
  await team.press(line.first().locator(`${go("suivi.journal.act")}[data-act$='undo']`));
  await confirm(team);
  await team.until(
    async ([id, value]) =>
      (await (await fetch(`/api/camera?camera=${id}`)).json()).lines.shape.value === value,
    [change.id, before.value],
  );
  const now = (await me.api(`api/camera?camera=${change.id}`)).body.lines.shape;
  j.ok(now.value === before.value, "undone: the shape is what it was", JSON.stringify(now));
  const left1 = await points(me);
  j.ok(left1 === all - earned, "her points follow", `${left1}, was ${all}, the change ${earned}`);
  const other = await j.person({ role: "other" });
  await other.openCamera(change.id, change.at);
  const drawn = (await other.cameras())[change.id];
  j.ok(
    drawn && drawn.k === drawnBefore,
    "another visitor sees the camera as it was",
    `${drawn?.k}, was ${drawnBefore}`,
  );

  j.step("accept the removal");
  await team.press(`${go("suivi.tab")}[data-tab='watch']`);
  const asked = `${go("suivi.watch.item")}[data-type='removal'][data-camera='${remove.id}']`;
  j.need(await team.shows(asked), "the request is in « à regarder »");
  await team.shot("a-regarder");
  await team.press(`${asked} ${go("suivi.watch.act")}[data-act='remove']`);
  await confirm(team);
  j.ok(await team.shows(go("suivi.say")), "the team is told it is done");
  await team.gone(asked);
  await team.healthy("after the removal");
  const after404 = await j.person({ role: "other" });
  await after404.open(`#18/${remove.at[1]}/${remove.at[0]}`);
  await after404.mapReady();
  await after404.atRest();
  const left = await after404.drawnWhen(remove.id, (at) => at === null);
  j.ok(left === null, "the camera is gone for another visitor", JSON.stringify(left));

  j.step("limit the account");
  await team.press(`${go("suivi.tab")}[data-tab='accounts']`);
  // The search is asked a moment after the last key, and its answer clears a question asked
  // meanwhile: the answer first, then the row, as one reads the results before clicking.
  await Promise.all([
    team.page.waitForResponse((r) => r.url().includes(`accounts?scope=all&q=${names.p12}`), {
      timeout: team.patience,
    }),
    team.type(go("suivi.accounts.search"), names.p12),
  ]);
  const row = team.page.locator(go("suivi.accounts.row")).filter({ hasText: names.p12 });
  await team.press(row.first());
  await team.press(`${go("suivi.account.act")}[data-act='limit']`);
  await team.type(go("suivi.account.limit-input"), "1");
  await team.press(go("suivi.account.limit"));
  await confirm(team);
  j.ok(await team.shows(go("suivi.say")), "the team is told the limit is set");
  await team.healthy("on the accounts");
  await team.shot("limite");

  j.step("her next send");
  await me.openCamera(after.id, after.at);
  const shape = (await me.api(`api/camera?camera=${after.id}`)).body.lines.shape.value;
  await me.press(pencil("shape"));
  await me.press(choice("shape", "dome"));
  await me.press(go("modifier.send"));
  j.ok(
    await me.reads("#queue-count", /limite du jour/, 30_000),
    "refused, and she is told why: « limite du jour »",
    (await me.page.locator("#queue-count").count()) ? await me.text("#queue-count") : "no counter",
  );
  const kept = (await me.api(`api/camera?camera=${after.id}`)).body.lines.shape.value;
  j.ok(kept === shape, "nothing of it is recorded", JSON.stringify(kept));
  await me.healthy("limited");
  await me.shot("limite-du-jour");
  await me.back("from the sheet", () => window.__map !== undefined);
}
