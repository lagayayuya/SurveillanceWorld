// « renommer » from the camera's sheet (G-Noms b): the name's pencil, shown by the sheet only when
// the API's rights allow a rename (go/fiche/fiche.ts setNameEditor), opens the dialog (noms.ts:
// the name struck, a field, its counter, the rules' sentence). The send is a `name` contribution
// posted at once, not queued: the API's verdict (the rules' check, the rights, a name held for the
// team's look) has to come back to the dialog. The sheet reads the camera again once it is taken.
import { t } from "../../i18n.ts";
import { ApiError, isNetworkError } from "../../participate/api.ts";
import { onSite } from "../../participate/onsite.ts";
import { today } from "../../participate/queue.ts";
import { type FicheSheet, setNameEditor } from "../fiche/fiche.ts";
import { kindOf, type NameChoice, openNames } from "./noms.ts";
import { whyNameCode } from "./refus.ts";

/** The words for what the API answered: the rule a name it refuses does not follow,
 * the rights' refusals, a name held for a look, the network. */
export function verdict(e: unknown): string {
  if (isNetworkError(e)) return t("go.ajouter.name.verdict.offline");
  if (e instanceof ApiError) {
    const why = whyNameCode(e.code);
    if (why) return why;
    if (e.code === "rename_needs_change" || e.code === "tier_rename")
      return t("go.ajouter.name.verdict.rights");
  }
  return t("go.ajouter.name.verdict.error");
}

/** The answer of a send that went through: null (the name is in), else the words for a name the
 * team holds or has refused. */
export function taken(answer: { status?: string } | null): string | null {
  if (answer?.status === "held") return t("go.ajouter.name.verdict.held");
  if (answer?.status === "refused") return t("go.ajouter.name.verdict.refused");
  return null;
}

function rename(sheet: FicheSheet): void {
  const ctx = sheet.ctx;
  openNames({
    mode: "rename",
    kind: kindOf(sheet.kind()),
    where: () => sheet.street() ?? t("go.fiche.no_street"),
    prior: sheet.name(),
    submit: async (choice: NameChoice) => {
      // The name it has already: nothing to send.
      if (!("text" in choice) || choice.text === sheet.name()) return null;
      try {
        const answer = await ctx.call<{ status?: string } | null>("POST", "/api/contributions", {
          uuid: crypto.randomUUID(),
          kind: "name",
          camera: sheet.id,
          answer: choice.text,
          build_id: ctx.meta.build_id,
          day: today(),
          on_site: await onSite(sheet.at() ?? [0, 0], ctx.meta.participation),
        });
        const said = taken(answer);
        // Held too: the sheet says that it waits, and takes it back.
        void sheet.reload();
        return said;
      } catch (e) {
        return verdict(e);
      }
    },
    closed: () => {
      // The pencil (a tap does not always focus it: found, not remembered).
      document.querySelector<HTMLElement>("[data-go='fiche.rename']")?.focus();
    },
  });
}

/** main.ts: the sheet's name pencil opens the renaming. */
export function install(): void {
  setNameEditor(rename);
}
