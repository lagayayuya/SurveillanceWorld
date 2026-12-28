// Who is in /revue (the suivi) and the password asked again: the privileged entry (POST
// /api/review/session: a reviewer's or an administrator's password; the map's sessions,
// OpenStreetMap's or /api/session's, never open /revue), who it is (GET /api/review/me: the
// pseudonym, the role the tabs follow, whether the password was given again lately), and the
// dialog that a gesture opens when the API answers 403 reauth (POST /api/review/reauth). A grave
// gesture asks each time (`for`, the gesture the API named): the dialog says the gesture and what
// it does, and the password proves that one, once. The settings and the keys ask « Confirmez avec
// votre mot de passe », valid 10 minutes. The action is then sent again. An account with an access key (passkey.ts) enters by its password then its key, and
// confirms with the key, in the same dialog; without one, nothing of it shows.
// A native modal <dialog>: the rest of the page is inert while it is open, Escape cancels,
// the focus goes back where it was.
import { t } from "../i18n";
import { ApiError, call } from "../participate/api";
import { canUseKeys, Held, KeyError, type KeyOptions, stopAsking, useKey } from "./passkey";
import { el } from "./rows";
import { say } from "./say";

export type Role = "reviewer" | "admin";
export type Who = { pseudonym: string; role: Role; reauth: boolean };

/** GET /api/review/me; throws the API's refusal (401 privileged: not signed in here). */
export const fetchWho = () => call<Who>("GET", "/api/review/me");

/** What the privileged entry gave: in, the account's key to give now, refused (one answer for every refusal, after the
 * server's delay), too many tries, offline, or anything else. */
export type SignInResult =
  | "ok"
  | { key: KeyOptions }
  | "credentials"
  | "rate"
  | "offline"
  | "error";

/** POST /api/review/session: the session cookie, marked privileged for a few hours. */
export async function signIn(pseudonym: string, password: string): Promise<SignInResult> {
  try {
    const next = await call<{ key: KeyOptions } | null>("POST", "/api/review/session", {
      pseudonym,
      password,
    });
    return next?.key ? { key: next.key } : "ok";
  } catch (e) {
    if (e instanceof ApiError)
      return e.status === 401 ? "credentials" : e.status === 429 ? "rate" : "error";
    return "offline";
  }
}

/** The entry's second step: the key. `silent`: the device gave nothing, the same question may
 * be asked again; `refused`, `late` and `served` (an answer the network lost): from the password
 * again. */
export type KeyResult = "ok" | "silent" | "refused" | "late" | "served" | "offline" | "error";
export async function signInKey(options: KeyOptions): Promise<KeyResult> {
  try {
    const credential = await useKey(options);
    await call("POST", "/api/review/session/key", { credential });
    return "ok";
  } catch (e) {
    if (e instanceof KeyError) return e.why === "silent" ? "silent" : "error";
    if (e instanceof ApiError)
      return e.status !== 401
        ? "error"
        : e.code === "challenge"
          ? "late"
          : e.code === "served"
            ? "served"
            : "refused";
    return "offline";
  }
}

/** The password, or the key, not given again: the action did not run. */
export class Cancelled extends Error {
  /** What to say of it. */
  readonly word: string;
  constructor(key = false) {
    super("cancelled");
    this.word = t(key ? "go.suivi.cancelled_key" : "go.suivi.cancelled");
  }
}

let dialog: {
  box: HTMLDialogElement;
  form: HTMLFormElement;
  what: HTMLParagraphElement;
  h2: HTMLHeadingElement;
  hint: HTMLParagraphElement;
  label: HTMLLabelElement;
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
  const head = el("header");
  const h2 = el("h2");
  h2.id = "review-reauth-title";
  const close = el("button", "✕", "xx");
  close.type = "button";
  close.setAttribute("aria-label", t("go.suivi.reauth.close"));
  close.addEventListener("click", () => box.close("cancel"));
  head.append(h2, close);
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
  actions.append(submit);
  form.append(head, what, hint, label, error, actions);
  box.append(form);
  document.body.append(box);
  return { box, form, h2, what, hint, label, input, error, submit };
}

/** What the dialog asks: the key's options, or null for the password (an account without a key,
 * an API before the keys). */
async function keyAsked(): Promise<KeyOptions | null> {
  try {
    return (await call<{ key: KeyOptions | null }>("POST", "/api/review/reauth/options", {})).key;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** Why a try did not confirm, in a sentence. */
function whyNot(e: unknown): string {
  if (e instanceof KeyError)
    return t(e.why === "silent" ? "go.suivi.key.silent" : "go.suivi.key.failed");
  if (!(e instanceof ApiError)) return t("account.form.offline");
  if (e.code === "credentials") return t("go.suivi.reauth.wrong");
  if (e.code === "key") return t("go.suivi.key.refused");
  if (e.code === "challenge") return t("go.suivi.key.late");
  if (e.code === "served") return t("go.suivi.key.served");
  return t(e.status === 401 ? "go.suivi.signin.ended" : "account.form.failed");
}

/** What the dialog says: the gesture, what it does, and its button's word. */
export type Asked = { title: string; what?: string; verb?: string };

/** The password, or the key (`key`: its first question), asked for `of` — the page may show another
 * line since. `gesture`: for this one alone, that the dialog says whole; else for 10 minutes. What
 * the API gave for it (a proof, or nothing), or null when cancelled (✕, Escape). A wrong password,
 * a key that did not answer are said in the dialog, which stays, the gesture with it. */
export function askAgain(
  key: KeyOptions | null,
  of: Asked,
  gesture: string | null = null,
): Promise<{ proof?: string } | null> {
  dialog ??= build();
  const { box, form, h2, what, hint, label, input, error, submit } = dialog;
  const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const able = !key || canUseKeys();
  what.textContent = gesture ? (of.what ?? "") : t("go.suivi.reauth.what", { what: of.title });
  what.hidden = !what.textContent;
  h2.textContent = gesture
    ? of.title
    : t(key ? "go.suivi.reauth.title_key" : "go.suivi.reauth.title");
  hint.hidden = !!gesture;
  hint.textContent = t(key ? "go.suivi.reauth.hint_key" : "go.suivi.reauth.hint");
  submit.textContent = key
    ? t("go.suivi.reauth.key")
    : ((gesture && of.verb) ?? t("go.suivi.reauth.submit"));
  submit.hidden = !able;
  label.hidden = !!key;
  input.required = !key;
  input.value = "";
  error.hidden = able;
  error.textContent = able ? "" : t("go.suivi.key.unable");
  box.returnValue = "";
  return new Promise((resolve) => {
    let busy = false;
    let given: { proof?: string } | null = null;
    const only = gesture ? { for: gesture } : {};
    type Given = { proof?: string } | null;
    // The question is held until the device has answered it: the button then asks the device
    // at once, in its own click, which Safari wants (passkey.ts Held).
    const held = new Held(key);
    const send = async () => {
      if (!key)
        return call<Given>("POST", "/api/review/reauth", { password: input.value, ...only });
      const options = held.get() ?? held.set(await keyAsked());
      if (!options) return null;
      const credential = await useKey(options);
      held.set(null);
      return call<Given>("POST", "/api/review/reauth/key", { credential, ...only });
    };
    const onSubmit = async (e?: SubmitEvent) => {
      e?.preventDefault();
      if (busy) return;
      busy = true;
      submit.setAttribute("aria-disabled", "true");
      form.setAttribute("aria-busy", "true");
      error.hidden = true;
      let why: string | null = null;
      try {
        given = (await send()) ?? {};
      } catch (err) {
        why = whyNot(err);
      } finally {
        busy = false;
        submit.removeAttribute("aria-disabled");
        form.removeAttribute("aria-busy");
      }
      if (!box.open) return;
      if (why) {
        error.textContent = why;
        error.hidden = false;
        input.value = "";
        (key ? submit : input).focus();
        return;
      }
      box.close("ok");
    };
    const onClose = () => {
      form.removeEventListener("submit", onSubmit);
      box.removeEventListener("close", onClose);
      stopAsking();
      const ok = box.returnValue === "ok";
      if (ok && !gesture) say(t(key ? "go.suivi.reauth.done_key" : "go.suivi.reauth.done"));
      // The focus back on what opened it (the action's button), if still in the page.
      if (back?.isConnected) back.focus({ preventScroll: true });
      resolve(ok ? given : null);
    };
    form.addEventListener("submit", onSubmit);
    box.addEventListener("close", onClose);
    box.showModal();
    if (!key) input.focus();
    else if (able) {
      submit.focus();
      // A grave gesture is read first: the device is asked by the button.
      if (!gesture) void onSubmit();
    }
  });
}

/** The header that carries a gesture's proof. */
export const proofOf = (proof?: string): Record<string, string> =>
  proof ? { "X-Proof": proof } : {};

/** Run `act` (`of`: its words); on 403 reauth, the password or the key asked, then `act` once more,
 * with the proof it gave if it is for this gesture alone. Throws Cancelled when it is not given,
 * and any other refusal as it came. */
export async function withReauth<T>(act: (proof?: string) => Promise<T>, of: Asked): Promise<T> {
  let proof: string | undefined;
  for (let asked = false; ; asked = true) {
    let gesture: string | null;
    try {
      return await act(proof);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 403 && e.code === "reauth")) throw e;
      // Asked again for the same gesture only if it changed since (another line came in).
      gesture = e.gesture;
      if (asked && !gesture) throw e;
    }
    const key = await keyAsked();
    const given = await askAgain(key, of, gesture);
    if (!given) throw new Cancelled(!!key);
    proof = given.proof;
  }
}
