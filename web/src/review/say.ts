// What /revue says (the register's reports, registre.ts, and the password dialog, auth.ts):
// a status read aloud (`say`), an error read aloud and shown (`fail`, never a silently greyed
// button). The suivi says its own (go/suivi/suivi.ts, its status line).
import { t } from "../i18n";
import { ApiError, isNetworkError } from "../participate/api";
import { Cancelled } from "./auth";

const live = () => document.getElementById("review-live") as HTMLElement;
const alert = () => document.getElementById("review-alert") as HTMLElement;

/** Read `text` aloud (role status); the same text again is read again. */
export function say(text: string): void {
  const box = live();
  box.textContent = "";
  window.setTimeout(() => {
    box.textContent = text;
  }, 50);
}

/** An API error in a sentence (the administrator's refusals of lot 2 too); the password
 * not given again, said as such. */
export function errorText(e: unknown): string {
  if (e instanceof Cancelled) return t("review.error.cancelled");
  if (e instanceof ApiError) {
    const known = [
      "rate",
      "not_a_change",
      "withdrawn",
      "element_gone",
      "operator_choice",
      "operator_name",
      "not_undoable",
      "unknown_camera",
      "self",
      "last_admin",
      "needs_password",
      "placeholder",
      "test_account",
      "confirmation",
      "unknown_account",
      "camera_id",
      "not_hidden",
      "admin",
      "no_live_client",
      "decided",
      "unknown_report",
      "value",
    ];
    if (known.includes(e.code)) return t(`review.error.${e.code}`);
    return t("review.error.server", { status: String(e.status) });
  }
  if (isNetworkError(e)) return t("review.error.offline");
  return t("review.error.server", { status: String(e) });
}

/** Say an error (role alert) and show it in `where` (a line of the view), if given. */
export function fail(text: string, where?: HTMLElement | null): void {
  const box = alert();
  box.textContent = "";
  window.setTimeout(() => {
    box.textContent = text;
  }, 50);
  if (where) {
    where.textContent = text;
    where.hidden = false;
  }
}
