// 5. A camera completed: its shape, its height, its direction, sent. The points shown are the
// points the account gets, the sheet's history has the lines, another visitor sees the shape.
import { go } from "./toolbox.mjs";

export const fault = {
  what: "the send swallowed: the API answers « published » and records nothing",
  async apply(context, role) {
    if (role !== "me") return;
    await context.route("**/api/contributions", (route) => {
      const body = route.request().postDataJSON();
      const game = { points: 35, lines: { [body.kind]: 35 }, pending: true };
      return route.fulfill({ json: { uuid: body.uuid, status: "published", game } });
    });
  },
};

const line = (info) => `${go("fiche.line")}[data-line='${info}']`;
const pencil = (info) => `${line(info)} ${go("fiche.edit")}`;
const choice = (field, answer) =>
  `${go("modifier.choice")}[data-field='${field}'][data-answer='${answer}']`;
const number = (text) => Number((text ?? "").match(/\+\s*(\d+)/)?.[1] ?? Number.NaN);

/** Everything the account has been given: counted and waiting to count. */
const points = async (person) => {
  const { body } = await person.api("api/me/dashboard");
  return body.points.total + body.points.pending;
};

export default async function (j) {
  const { camera } = j.place.p5;
  const me = await j.person({ who: j.place.accounts(j.format).p5 });
  const before = await points(me);

  j.step("open the camera");
  await me.openCamera(camera.id, camera.at);
  j.ok(
    (await me.reads(line("shape"), /non relevée/)) || (await me.reads(line("shape"), /inconnue/)),
    "the camera's shape is not known yet",
    await me.text(line("shape")),
  );
  await me.healthy("on the sheet");
  await me.shot("fiche");

  j.step("answer the shape");
  await me.press(pencil("shape"));
  await me.press(choice("shape", "bullet"));
  j.ok(await me.reads(line("shape"), /tube/), "the sheet says « tube »");

  j.step("answer the height");
  await me.press(pencil("height"));
  const heights = `${go("modifier.choice")}[data-field='mount']:not([data-answer='unknown'])`;
  await me.see(heights);
  const height = await me.page.locator(heights).first().textContent();
  await me.press(heights);
  j.ok(await me.reads(line("height"), new RegExp(height.trim())), "the sheet says the height");

  j.step("aim the direction");
  await me.press(pencil("direction"));
  await me.see(go("modifier.map-ok"));
  await me.atRest();
  const mark = await me.page.locator(go("modifier.map-camera")).first().boundingBox();
  // East of the camera: the mouse clicks there, the finger taps there.
  await me.tapAt({ x: mark.x + mark.width / 2 + 90, y: mark.y + mark.height / 2 });
  j.ok(
    await me.reads(go("modifier.bearing"), /\best\b/i, 15_000),
    "aimed to the east of the camera",
    await me.text(go("modifier.bearing")),
  );
  await me.healthy("while aiming");
  await me.shot("visee");
  await me.press(go("modifier.map-ok"));
  j.ok(await me.reads(line("direction"), /est\b/), "the sheet says « est »");

  j.step("send");
  // Worked out once the sheet and the game's tables are there (« calculés à l'envoi » before).
  await me.reads(go("modifier.points"), /\+\s*\d/, 30_000);
  const announced = number(await me.text(go("modifier.points")));
  j.ok(announced > 0, "the foot says the points the answers are worth", String(announced));
  await me.healthy("before sending");
  await me.press(go("modifier.send"));
  j.need(await me.lit(go("fiche.sent-total"), 30_000), "the points earned show on the map");
  const shown = number(await me.text(go("fiche.sent-total")));
  await me.shot("envoyee");
  await me.healthy("after sending");
  j.ok(shown === announced, "after sending, the points announced", `${shown}/${announced}`);
  const got = (await points(me)) - before;
  j.ok(got === shown, "the points shown are the points the account got", `${got}/${shown}`);
  const { body: recorded } = await me.api(`api/camera?camera=${camera.id}`);
  j.ok(
    recorded?.lines?.shape?.value === "fixed" &&
      recorded.lines.height.value !== null &&
      recorded.lines.direction.status !== "empty",
    "the API has the three answers",
    JSON.stringify(recorded?.lines),
  );

  j.step("the legend follows");
  j.ok(
    await me.until(
      () => {
        const t = document.querySelector("[data-go='fiche.legend']")?.textContent;
        return t !== undefined && !t.includes("non relevée") && !t.includes("…");
      },
      null,
      30_000,
    ),
    "the legend « ce qu'elle peut voir » follows the answers",
    await me.text(go("fiche.legend")),
  );

  j.step("the history");
  await me.press(go("fiche.tab-history"));
  const rows = me.page.locator(go("fiche.history-row"));
  for (const word of ["forme", "hauteur", "direction"]) {
    j.ok(
      await rows
        .filter({ hasText: word })
        .first()
        .waitFor({ timeout: 20_000 })
        .then(
          () => true,
          () => false,
        ),
      `the history has the « ${word} » line`,
      (await rows.allTextContents()).join(" | "),
    );
  }
  await me.healthy("on the history");

  await me.back(
    "from the camera's sheet",
    () =>
      !new URLSearchParams(window.__go?.search() ?? location.search).has("cam") &&
      window.__map !== undefined,
  );
  await me.healthy("after Back");

  j.step("another visitor looks");
  const other = await j.person({ role: "other" });
  await other.openCamera(camera.id, camera.at);
  j.ok(
    await other.reads(line("shape"), /tube/, 20_000),
    "another visitor's sheet says « tube »",
    await other.text(line("shape")),
  );
  j.ok(
    (await other.cameras())[camera.id]?.k === "fixed",
    "another visitor's map draws it as a tube",
    JSON.stringify((await other.cameras())[camera.id]),
  );
  await other.healthy("as another visitor");
  await other.shot("autre-visiteur");
}
