// « Partager », at the left of ✕ on a camera, a commune, a département (boards 2.1 to 2.3, 2.13 to
// 2.15): the phone's own menu, elsewhere the link copied and « lien copié ». The link is the one
// address of what is open (paths.ts reference): no filter, no tab, no place of the map.
import { t } from "../i18n";
import { isPhone } from "../layout";

const ICON =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 15V3.500M8 7.500l4-4 4 4M7.500 10.500H4.500v10h15v-10h-3"/></svg>';
/** « lien copié » is read, then goes. */
const SAID = 2500;

/** The text put in the clipboard, where the browser has no clipboard to give (http, an old one) by
 * a field selected and copied. */
async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement("textarea");
    field.value = text;
    field.readOnly = true;
    field.className = "sh31f";
    document.body.append(field);
    field.select();
    const done = document.execCommand("copy");
    field.remove();
    return done;
  }
}

/** What it says once done, and the button. `link`: the address of what is open, asked at the tap. */
export function shareButton(link: () => string): HTMLElement[] {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "sh31";
  button.dataset.go = "shell.share";
  button.setAttribute("aria-label", t("go.share"));
  button.innerHTML = ICON;
  const said = document.createElement("span");
  said.className = "sh31s";
  said.setAttribute("role", "status");
  said.dataset.go = "shell.shared";
  let timer = 0;
  button.addEventListener("click", async () => {
    const url = link();
    if (isPhone() && navigator.share) {
      try {
        await navigator.share({ url });
        return;
      } catch (e) {
        // The menu closed without a choice: nothing to say.
        if ((e as DOMException).name === "AbortError") return;
      }
    }
    if (!(await copy(url))) return;
    said.textContent = t("go.share.copied");
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      said.textContent = "";
    }, SAID);
  });
  return [said, button];
}
