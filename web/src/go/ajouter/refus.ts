// Why a name does not pass, and why the API refused an add: the words, shared by the names' dialog
// (noms.ts, renommer.ts), « + ajouter » and the camera's sheet.
import { t } from "../../i18n.ts";
import { maybePerson, type NameCheck } from "../game/names.ts";
import { RULES } from "../game/rules.ts";

const { min_signs: min, max_signs: max } = RULES.names;

/** The rule a name does not follow, in a few words (rules/names.yaml's closed reasons). */
export const whyName = (reason: NonNullable<NameCheck["reason"]>): string =>
  t(`go.ajouter.name.why.${reason}`, { min, max });

const REASONS = ["link", "number", "characters", "too_short", "too_long", "word"] as const;
/** The API's `name_<reason>` in the same words; null: not about the name. */
export function whyNameCode(code: string): string | null {
  const reason = REASONS.find((r) => code === `name_${r}`);
  return reason ? whyName(reason) : null;
}

/** A name the team has to look at before it shows: what the window says in the field's place. */
export type Waiting = { title: string; name: string; text: string };

/** The answer of a rename that went through: null (the name is in), the words for a name the team
 * has refused, or what waits, the camera keeping `now` until the team has looked. */
export function taken(
  answer: { status?: string } | null,
  name: string,
  now: string,
): string | Waiting | null {
  if (answer?.status === "refused") return t("go.ajouter.name.verdict.refused");
  if (answer?.status !== "held") return null;
  const text = t("go.ajouter.name.sent.text", { name: now });
  return { title: t("go.ajouter.name.sent.title"), name, text };
}

/** A new camera's name that may be a person's: nothing has been sent yet, it is with the camera
 * that the team gets it (the add is then published under its drawn name). */
export const waitingWithAdd = (name: string): Waiting | null =>
  maybePerson(name)
    ? { title: t("go.ajouter.name.wait.title"), name, text: t("go.ajouter.name.wait.text") }
    : null;

/** An add the API refused. */
export function whyAddRefused(code: string): string {
  const name = whyNameCode(code);
  if (name) return t("go.ajouter.send.refused_name", { why: name });
  if (code === "outside_communes") return t("go.ajouter.send.refused_sea");
  return t(
    code === "outside_region" ? "go.ajouter.send.refused_outside" : "go.ajouter.send.refused",
  );
}
