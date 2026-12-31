// « garder hors ligne · 4 Mo » at the foot of a commune's panel (board G-Commune): what it weighs is
// known before anything is downloaded; while it comes, how much is in and « arrêter »; once in this
// device, « retirer ». Not shown where the browser cannot keep anything, nor without network for a
// commune that is not kept. Drawn in a slot of the panel's template, again when what is kept changes.
import { t } from "../../i18n.ts";
import { isPhone } from "../../layout.ts";
import {
  canInstall,
  keep,
  kept,
  offline,
  onKept,
  onNet,
  remove,
  stopKeeping,
  type Wanted,
} from "../../offline/index.ts";

const tenth = (n: number): string => n.toLocaleString("fr", { maximumFractionDigits: 1 });
/** « 4 Mo », « 0,6 Mo ». */
export function size(bytes: number): string {
  const mb = bytes / 1e6;
  return t("go.horsligne.size", { n: tenth(mb < 1 ? Math.max(0.1, mb) : Math.round(mb)) });
}
export const here = (): string => t(isPhone() ? "go.horsligne.here" : "go.horsligne.here_device");
/** « 2 sur 4 Mo ». */
export const progress = (read: number, of: number): string =>
  t("go.horsligne.keeping", { n: tenth(Math.min(read, of) / 1e6), of: size(of) });

function draw(slot: HTMLElement, w: Wanted): void {
  const { kept: all, job, failed } = kept();
  const own = all.find((k) => k.plan.insee === w.insee);
  const mine = job?.insee === w.insee;
  const why = failed?.insee === w.insee ? failed.why : null;
  slot.hidden = !own && !mine && !why && (!canInstall() || offline());
  if (slot.hidden) {
    slot.replaceChildren();
    return;
  }
  // The same button through its states: a finger, the keyboard and a screen reader keep it.
  let button = slot.querySelector("button");
  let said = slot.querySelector<HTMLElement>("p");
  if (!button || !said) {
    said = document.createElement("p");
    said.setAttribute("role", "status");
    button = document.createElement("button");
    button.type = "button";
    button.className = "bk";
    button.dataset.go = "commune.keep-button";
    button.append("");
    slot.replaceChildren(said, button);
  }
  const words = why ? t(`go.horsligne.failed.${why}`) : "";
  const line = own && !mine ? `${here()} · ${size(own.done.bytes)}` : words;
  if (said.textContent !== line) said.textContent = line;
  const state = mine ? "keeping" : own ? "kept" : "none";
  slot.dataset.state = state;
  // The same text node, its words alone changed: Safari drops a mouse's click when the text it was
  // pressed on is gone at the release, and these words change with each piece read.
  (button.firstChild as Text).data = mine
    ? `${progress(job.read, job.of)} · ${t("go.horsligne.stop")}`
    : own
      ? t("go.horsligne.remove")
      : `${t("go.horsligne.keep")} · ${size(w.bytes)}`;
  button.style.setProperty("--read", mine ? `${Math.floor((job.read / job.of) * 100)}%` : "0%");
  button.setAttribute("aria-disabled", String(state === "none" && job !== null));
  button.onclick = () => {
    if (mine) stopKeeping();
    else if (own) void remove(w.insee);
    else if (!job) void keep(w);
  };
}

let last: Wanted | null = null;
/** The commune whose panel was opened last: the « hors ligne » page offers it first. */
export const seen = (): Wanted | null => last;

const wanted = new WeakMap<HTMLElement, Wanted>();
/** The slot shows `w`; call again when the panel is drawn again. */
export function keepIn(slot: HTMLElement, w: Wanted): void {
  last = w;
  const known = wanted.has(slot);
  wanted.set(slot, w);
  const again = () => {
    if (!slot.isConnected) {
      for (const off of offs) off();
      return;
    }
    draw(slot, wanted.get(slot) ?? w);
  };
  const offs = known ? [] : [onKept(again), onNet(again)];
  draw(slot, w);
}
