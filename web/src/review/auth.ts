// Who is in /revue (the suivi) and the password asked again: the privileged entry (POST
// /api/review/session: a reviewer's or an administrator's password; the map's sessions,
// OpenStreetMap's or /api/session's, never open /revue), who it is (GET /api/review/me: the
// pseudonym, the role the tabs follow, whether the password was given again lately), and the
// dialog « Confirmez avec votre mot de passe » that a destructive gesture opens when the API
// answers 403 reauth (POST /api/review/reauth, valid 10 minutes): the action is then tried once
// more.
// A native modal <dialog>: the rest of the page is inert while it is open, Escape cancels,
// the focus goes back where it was.
import { t } from "../i18n";
import { ApiError, call } from "../participate/api";
import { el } from "./rows";
import { say } from "./say";

export type Role = "reviewer" | "admin";
export type Who = { pseudonym: string; role: Role; reauth: boolean };

/** GET /api/review/me; throws the API's refusal (401 privileged: not signed in here). */
export const fetchWho = () => call<Who>("GET", "/api/review/me");

/** What the privileged entry gave: in, refused (one answer for every refusal, after the
 * server's delay), too many tries, offline, or anything else. */
export type SignInResult = "ok" | "credentials" | "rate" | "offline" | "error";

/** POST /api/review/session: the session cookie, marked privileged for a few hours. */
export async function signIn(pseudonym: string, password: string): Promise<SignInResult> {
  try {
    await call("POST", "/api/review/session", { pseudonym, password });
    return "ok";
  } catch (e) {
    if (e instanceof ApiError)
      return e.status === 401 ? "credentials" : e.status === 429 ? "rate" : "error";
    return "offline";
  }
}

/** The password not given again: the action did not run. */
export class Cancelled extends Error {
  constructor() {
    super("cancelled");
  }
}

let dialog: {
  box: HTMLDialogElement;
  form: HTMLFormElement;
  what: HTMLParagraphElement;
  input: HTMLInputElement;
  error: HTMLParagraphElement;
  submit: HTMLButtonElement;
} | null = null;

function build(): NonNullable<typeof dialog> {
  const box = el("dialog", "", "su-dlg");
  box.id = "review-reauth";
  box.dataset.go = "suivi.reauth";
  box.setAttribute("aria-labelledby", "review-reauth-title");
  box.setAttribute("aria-describedby", "review-reauth-what review-reauth-hint");
  const form = el("form", "", "fm9");
  const h2 = el("h2", t("go.suivi.reauth.title"));
  h2.id = "review-reauth-title";
  const what = el("p");
  what.id = "review-reauth-what";
  const hint = el("p", t("go.suivi.reauth.hint"));
  hint.id = "review-reauth-hint";
  const label = el("label");
  const input = el("input");
  input.id = "review-reauth-password";
  input.type = "password";
  input.autocomplete = "current-password";
  input.required = true;
  label.append(el("span", t("go.suivi.reauth.password")), input);
  const error = el("p", "", "er9");
  error.setAttribute("role", "alert");
  error.hidden = true;
  const actions = el("div", "", "acs");
  const submit = el("button", t("go.suivi.reauth.submit"), "b9 pri");
  submit.type = "submit";
  const cancel = el("button", t("go.suivi.reauth.cancel"), "b9 q");
  cancel.type = "button";
  cancel.value = "cancel";
  cancel.addEventListener("click", () => box.close("cancel"));
  actions.append(submit, cancel);
  form.append(h2, what, hint, label, error, actions);
  box.append(form);
  document.body.append(box);
  return { box, form, what, input, error, submit };
}

/** « Confirmez avec votre mot de passe », `of` the gesture that asks it (the page may show another
 * line since): true once the API took it (204), false when
 * cancelled (Annuler, Escape). A wrong password is said in the dialog, which stays. */
export function askPassword(of = ""): Promise<boolean> {
  dialog ??= build();
  const { box, form, what, input, error, submit } = dialog;
  const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  what.textContent = of && t("go.suivi.reauth.what", { what: of });
  what.hidden = !of;
  input.value = "";
  error.hidden = true;
  box.returnValue = "";
  return new Promise((resolve) => {
    let busy = false;
    const onSubmit = async (e: SubmitEvent) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      submit.setAttribute("aria-disabled", "true");
      form.setAttribute("aria-busy", "true");
      let why: string | null = null;
      try {
        await call("POST", "/api/review/reauth", { password: input.value });
      } catch (err) {
        why =
          err instanceof ApiError
            ? err.status === 401 && err.code === "credentials"
              ? "go.suivi.reauth.wrong"
              : err.status === 401
                ? "go.suivi.signin.ended"
                : "account.form.failed"
            : "account.form.offline";
      } finally {
        busy = false;
        submit.removeAttribute("aria-disabled");
        form.removeAttribute("aria-busy");
      }
      if (why) {
        error.textContent = t(why);
        error.hidden = false;
        input.value = "";
        input.focus();
        return;
      }
      box.close("ok");
    };
    const onClose = () => {
      form.removeEventListener("submit", onSubmit);
      box.removeEventListener("close", onClose);
      const ok = box.returnValue === "ok";
      if (ok) say(t("go.suivi.reauth.done"));
      // The focus back on what opened it (the action's button), if still in the page.
      if (back?.isConnected) back.focus({ preventScroll: true });
      resolve(ok);
    };
    form.addEventListener("submit", onSubmit);
    box.addEventListener("close", onClose);
    box.showModal();
    input.focus();
  });
}

/** Run `act` (`of`: its words); on 403 reauth, the password asked, then `act` once more. Throws Cancelled
 * when the password is not given, and any other refusal as it came. */
export async function withReauth<T>(act: () => Promise<T>, of = ""): Promise<T> {
  try {
    return await act();
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 403 && e.code === "reauth")) throw e;
  }
  if (!(await askPassword(of))) throw new Cancelled();
  return act();
}
