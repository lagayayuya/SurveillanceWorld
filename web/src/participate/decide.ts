// A button that asks once more before it acts, on itself (no native dialog): « Retirer » a
// contribution (the camera sheet, « Vos contributions »).
import { t } from "../i18n";

const ARMED_MS = 6000;

/** A button asking once more before `act` ("… : confirmer"), back to itself after 6 s. */
export function twoStep(
  key: string,
  confirmKey: string,
  cls: string,
  act: () => Promise<void>,
): HTMLButtonElement {
  const b = document.createElement("button");
  b.className = cls;
  b.textContent = t(key);
  let armed = 0;
  b.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (!armed) {
      b.textContent = t(confirmKey);
      b.classList.add("armed");
      armed = window.setTimeout(() => {
        armed = 0;
        b.textContent = t(key);
        b.classList.remove("armed");
      }, ARMED_MS);
      return;
    }
    clearTimeout(armed);
    armed = 0;
    b.disabled = true;
    await act();
  });
  return b;
}
