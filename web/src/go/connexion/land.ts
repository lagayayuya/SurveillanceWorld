// The way back from OpenStreetMap (`?osm=`, `?osm_why=`) and to the password form
// (`?compte=motdepasse`), read once as the page starts (account/osm.ts takeReturn: the
// parameters leave the address at once), before the router shows anything. One reader: this
// module, which main.ts calls where the old account sheet did. It says which screen the page
// lands on (`land`), and keeps what that screen shows until it takes it: the line to say
// (« Connexion réussie avec OpenStreetMap. », a refusal), a first sign-in's pending pseudonym
// (GET /api/osm/signup, asked at once, beside GET /api/me), the password form. A first
// sign-in left for a legal page and back finds its pseudonym screen again. No DOM here.

import { readSignup, type SignupRead, takeReturn } from "../../account/osm";
import { settled } from "../../account/session";
import { readParam } from "../../url";
import { type Landing, landingOf, type Notice } from "./landing.ts";

export type { Landing, Notice } from "./landing.ts";

let back: ReturnType<typeof takeReturn> | null = null;
let toCamera = false;
let signup: Promise<SignupRead> | null = null;
let notice: Notice | null = null;
let password = false;
/** A first sign-in under way: its pseudonym screen comes back until it ends. */
let pseudonym: { read: Promise<SignupRead>; typed: string | null; public: boolean } | null = null;

/** Read the return as the page starts (main.ts, before anything is shown): its parameters
 * leave the address; a first sign-in's signup is asked at once. */
export function takeLanding(): void {
  back = takeReturn();
  toCamera = back.outcome === "signed" && readParam("cam") !== null;
  signup = back.outcome === "signup" ? readSignup() : null;
}

/** The page was opened by a return (or the password form's address): the screen to open at
 * once, before the session is known — the sign-in window, saying « Chargement de votre
 * compte » until it is. False for none, or a sign-in on the way to a camera (its sheet opens
 * from `?cam=`). */
export const landingNow = (): boolean =>
  back !== null && (back.outcome !== null || back.password) && !toCamera;

let landed: Promise<Landing> | null = null;
let reading = false;
/** A return landed on the account, main.ts on its way there: the account's screen takes its
 * line (takeNotice), nobody else sends it there again. */
let toAccount = false;

/** Once the session is known: where the return lands (the line and the pseudonym kept for
 * the screen that shows them). The same answer to every caller (main.ts routes it, the
 * sign-in window waits for it); null when the page was not opened by a return. */
export function land(): Promise<Landing> | null {
  if (landed || !back) return landed;
  const b = back;
  back = null;
  reading = true;
  landed = settled().then((s) => {
    reading = false;
    const l = landingOf(b, s.state, toCamera);
    if (l.to === "account" || l.to === "signin") notice = l.notice;
    toAccount = l.to === "account";
    if (l.to === "signin") password = l.password;
    if (l.to === "pseudonym")
      pseudonym = { read: signup ?? readSignup(), typed: null, public: false };
    signup = null;
    return l;
  });
  return landed;
}

/** The return still being read (the sign-in window says « Chargement de votre compte »), or
 * null once it is. */
export const landing = (): Promise<Landing> | null => (reading ? landed : null);

/** A line for the next screen to say (the account made: « Compte créé : bienvenue, … »). */
export function sayNext(n: Notice): void {
  notice = n;
}

/** The line to say where the person landed, taken once. */
export function takeNotice(): Notice | null {
  const n = notice;
  notice = null;
  toAccount = false;
  return n;
}

/** A return landed on the account and main.ts is opening it (the sign-in window then does
 * not send the person there a second time: a second opening would close the first). */
export const landingOnAccount = (): boolean => toAccount;

/** The password form was asked (`?compte=motdepasse`), taken once. */
export function takePassword(): boolean {
  const p = password;
  password = false;
  return p;
}

/** A first sign-in under way (its signup's answer, what was typed and chosen), or null. */
export const pendingPseudonym = () => pseudonym;

/** The first sign-in is over (the account made, or the signup gone): its screen no more. */
export function endPseudonym(): void {
  pseudonym = null;
}
