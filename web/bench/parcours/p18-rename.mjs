// 18. A camera renamed. An insult is refused as it is typed. After a person: the field gives way
// to what happens to the name, the camera keeps its own, the team finds it to check, another
// visitor never reads it. The same from « + ajouter », where nothing has been sent yet.
import { add } from "./p07-add.mjs";
import { go } from "./toolbox.mjs";

export const fault = {
  what: "the name swallowed: the API answers « held » and keeps nothing",
  async apply(context, role) {
    if (role !== "me") return;
    await context.route("**/api/contributions", (route) => {
      const body = route.request().postDataJSON();
      if (body.kind !== "name") return route.continue();
      return route.fulfill({ json: { uuid: body.uuid, status: "held" } });
    });
  },
};

const INSULT = "Gros Connard";
const PERSON = "La Martine";
const AT_THE_ADD = "Chez Martine";

const focused = (me) => me.page.evaluate(() => document.activeElement?.dataset.go ?? "");
const windowSays = (me) => me.page.locator(go("noms.dialog")).getAttribute("aria-label");

export default async function (j) {
  const { first, second } = j.place.p18;
  const who = j.place.accounts(j.format).p18;
  const me = await j.person({ who });
  await me.open(`#19/${first[1]}/${first[0]}`);
  await me.mapReady();
  const mine = await add(me, "her camera");

  j.step("rename it after a person");
  await me.press(go("fiche.rename"));
  await me.see(go("noms.dialog"));
  // An insult, as a whole word: said while it is typed, and nothing leaves for the team.
  let named = 0;
  me.page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/contributions")) named += 1;
  });
  await me.type(go("noms.input"), INSULT);
  j.ok(
    await me.reads(go("noms.why"), /^ce mot n’est pas possible ici$/),
    "a refused word is said as it is typed",
    await me.text(go("noms.why")),
  );
  await me.page.keyboard.press("Enter");
  await me.page.waitForTimeout(500);
  j.ok(
    named === 0 && (await me.page.locator(go("noms.sent")).count()) === 0,
    "and does not leave",
    String(named),
  );
  await me.shot("mot-refuse");
  await me.press(go("noms.clear"));
  await me.type(go("noms.input"), PERSON);
  await me.press(go("noms.keep"));
  await me.see(go("noms.sent"));
  j.ok(
    (await windowSays(me)) === "nom envoyé" &&
      (await me.page.locator(go("noms.input")).count()) === 0,
    "the field gives way to « nom envoyé »",
    await windowSays(me),
  );
  const kept = `${PERSON}.*L’équipe le regarde avant qu’il s’affiche\\. D’ici là, la caméra garde son nom\\s: ${mine.name}\\.`;
  j.ok(
    await me.reads(go("noms.sent"), new RegExp(kept)),
    "it says the name, who looks at it, and the name the camera keeps",
    await me.text(go("noms.sent")),
  );
  j.ok((await focused(me)) === "noms.ok", "« compris » has the focus", await focused(me));
  await me.healthy("the name sent");
  await me.shot("nom-envoye");
  await me.press(go("noms.ok"));
  j.ok(
    await me.until(() => !document.querySelector("[data-go='noms.dialog']")),
    "« compris » closes the window",
  );
  j.ok(
    await me.until(() => document.activeElement?.dataset.go === "fiche.rename"),
    "the pencil takes the focus back",
    await focused(me),
  );
  j.ok(
    await me.reads(go("fiche.held"), new RegExp(`${PERSON}.*en attente de l’équipe`)),
    "the sheet says to her that the name waits",
    await me.text(go("fiche.held")),
  );
  j.ok((await me.text(go("fiche.name"))) === mine.name, "and keeps the camera's name", mine.name);
  await me.healthy("waiting on the sheet");

  j.step("what another visitor reads");
  const other = await j.person({ role: "other" });
  await other.openCamera(mine.id, mine.at, 19);
  j.ok(
    await other.reads(go("fiche.name"), new RegExp(mine.name)),
    "another visitor reads the camera's own name",
    await other.text(go("fiche.name")),
  );
  j.ok(
    !(await other.page.locator("body").textContent()).includes(PERSON),
    "and the person's nowhere",
  );

  j.step("the team's suivi");
  const team = await j.person({ role: "team" });
  await team.signInTeam(j.place.accounts(j.format).reviewer);
  const row = team.page.locator("[data-row][data-type='name']").filter({ hasText: PERSON }).first();
  j.ok(await team.shows(row, 30_000), "the suivi lists it, to check");
  j.ok(
    /nom à vérifier/i.test(await row.textContent()),
    "as « nom à vérifier »",
    await row.textContent(),
  );
  await team.shot("suivi");

  j.step("the same from « + ajouter »: nothing sent yet");
  await me.open(`#19/${second[1]}/${second[0]}`);
  await me.mapReady();
  await me.until(() => {
    const b = document.querySelector("#fab-add");
    return b && !b.hidden && b.getAttribute("aria-disabled") !== "true";
  });
  await me.press("#fab-add");
  await me.see(go("ajouter.place"));
  await me.see(`${go("modifier.pin")} ${go("modifier.pin-tip")}`);
  await me.atRest();
  await me.press(go("modifier.map-ok"));
  await me.see(go("ajouter.lines"));
  const drawn = await me.text(go("ajouter.name"));
  await me.press(go("ajouter.rename"));
  await me.see(go("noms.dialog"));
  await me.type(go("noms.input"), AT_THE_ADD);
  await me.press(go("noms.keep"));
  await me.see(go("noms.sent"));
  j.ok(
    (await windowSays(me)) === "nom à vérifier" &&
      (await me.reads(go("noms.sent"), /Il sera envoyé avec la caméra\./)),
    "a new camera: « nom à vérifier », not said sent",
    `${await windowSays(me)} — ${await me.text(go("noms.sent"))}`,
  );
  await me.healthy("the name of a camera not sent");
  await me.press(go("noms.ok"));
  j.ok(
    await me.until(() => document.activeElement?.dataset.go === "ajouter.rename"),
    "« compris »: back to the add, the focus on the pencil",
    await focused(me),
  );
  await me.press(go("ajouter.send"));
  j.ok(
    await me.until(() =>
      new URLSearchParams(window.__go?.search() ?? location.search).get("cam")?.startsWith("c"),
    ),
    "sent: the new camera's sheet",
    me.page.url(),
  );
  j.ok(
    await me.reads(go("fiche.held"), new RegExp(`${AT_THE_ADD}.*en attente de l’équipe`)),
    "its name waits for the team",
    await me.text(go("fiche.held")),
  );
  j.ok(
    await me.reads(go("fiche.name"), new RegExp(drawn.split(" ")[0])),
    "and it bears a drawn name meanwhile",
    `${await me.text(go("fiche.name"))} / ${drawn}`,
  );
  await me.healthy("added under a drawn name");
  await me.shot("ajout");
}
