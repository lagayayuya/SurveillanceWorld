// Why a name does not pass, and why the API refused an add: the words, shared by the names' dialog
// (noms.ts, renommer.ts), « + ajouter » and the camera's sheet.
import { t } from "../../i18n.ts";
import type { NameCheck } from "../game/names.ts";
import { RULES } from "../game/rules.ts";

const { min_signs: min, max_signs: max } = RULES.names;

/** The rule a name does not follow, in a few words (rules/names.yaml's closed reasons). */
export const whyName = (reason: NonNullable<NameCheck["reason"]>): string =>
  t(`go.ajouter.name.why.${reason}`, { min, max });

const REASONS = ["link", "number", "characters", "too_short", "too_long"] as const;
/** The API's `name_<reason>` in the same words; null: not about the name. */
export function whyNameCode(code: string): string | null {
  const reason = REASONS.find((r) => code === `name_${r}`);
  return reason ? whyName(reason) : null;
}

/** An add the API refused. */
export function whyAddRefused(code: string): string {
  const name = whyNameCode(code);
  if (name) return t("go.ajouter.send.refused_name", { why: name });
  if (code === "outside_communes") return t("go.ajouter.send.refused_sea");
  return t(
    code === "outside_region" ? "go.ajouter.send.refused_outside" : "go.ajouter.send.refused",
  );
}
