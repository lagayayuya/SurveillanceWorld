// "Vos contributions": what is stored and what is not (DECISIONS.md 2026-09-29), what
// still waits on this phone, and the contributions the API holds for this account. Each
// one still pending (or waiting on the phone) can be withdrawn, in two steps.
// Punk's own words where it has them (i18n.ts tp: « acceptée »). Punk, the OSM
// synchronisation offered (16/10): under a contribution that went or may still go to OSM,
// what became of it there (« OSM : partira après relecture », « OSM : publiée · changeset
// n° N »…), read from GET /api/osm/sync's history (asked once per page, shared with
// « Compte »; account/syncline.ts), or from the send's own answer for one sent since.
import { readSync, type Sync } from "../account/osm";
import { stateParts } from "../account/syncline";
import { siteConfig } from "../config";
import { dayText } from "../go/fiche/model.ts";
import { tp as t } from "../i18n";
import { ApiError, mine } from "./api";
import { twoStep } from "./decide";
import "./mine.css";
import type { OnSiteRules } from "./onsite";
import type { Queue } from "./queue";

/** The window open: told each time the queue changes (a send left, one more waits). */
export type MineView = { changed(): void };

export function openMine(
  queue: Queue,
  /** `batch`: a sent piece of a « Modifier » send (its pieces go together). */
  withdraw: (uuid: string, batch?: string | null) => Promise<void>,
  onSite: OnSiteRules,
): MineView {
  document.getElementById("mine")?.remove();
  // Surveillance Go's dialog (the names' one, go/ajouter/noms.css): a veil over the map, a box
  // under the bar; its own, so the register's marking never gives it the old theme's tokens.
  const page = document.createElement("section");
  page.id = "mine";
  page.className = "go go-mine";
  page.dataset.ui = "go";
  page.setAttribute("role", "dialog");
  page.setAttribute("aria-label", t("part.mine.title"));
  const box = document.createElement("div");
  box.className = "mdlg";
  const head = document.createElement("div");
  head.className = "mh";
  const close = document.createElement("button");
  close.className = "x";
  close.type = "button";
  close.setAttribute("aria-label", t("part.mine.close"));
  close.textContent = "✕";
  const opener = document.activeElement;
  const dismiss = () => {
    window.removeEventListener("keydown", keys, true);
    page.remove();
    if (opener instanceof HTMLElement) opener.focus();
  };
  close.addEventListener("click", dismiss);
  // A modal: Escape closes it, Tab stays inside it. On the window, before the shell's own
  // Escape, which would close the sheet or the page under it.
  const keys = (e: KeyboardEvent) => {
    if (!page.isConnected) return window.removeEventListener("keydown", keys, true);
    if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      dismiss();
    } else if (e.key === "Tab") {
      const stops = [...page.querySelectorAll<HTMLElement>("button:not(:disabled)")];
      const [first, last] = [stops[0], stops[stops.length - 1]];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  window.addEventListener("keydown", keys, true);
  const h = document.createElement("h2");
  h.textContent = t("part.mine.title");
  head.append(h, close);
  const p = (key: string, params = {}) => {
    const e = document.createElement("p");
    e.textContent = t(key, params);
    return e;
  };
  box.append(
    head,
    p("part.mine.stored"),
    p("part.mine.not_stored", {
      m: onSite.on_site_m,
      age: onSite.on_site_max_age_s ?? "?",
      acc: onSite.on_site_max_accuracy_m ?? "?",
    }),
    p("part.mine.osm"),
  );
  const count = document.createElement("p");
  count.setAttribute("role", "status");
  const sayCount = () => {
    const n = queue.items.length;
    count.hidden = !n;
    count.textContent = n ? t("part.mine.queue", { n }) : "";
  };
  sayCount();
  box.append(count);
  /** The lines taken back here: they stay, saying so, though the queue lets them go. */
  const taken = new Set<string>();
  /** « annuler » on one line; the line says « annulée » once done. */
  const withdrawable = (
    li: HTMLElement,
    text: HTMLElement,
    uuid: string,
    line: string,
    batch?: string | null,
  ) => {
    const b = twoStep(
      "part.mine.withdraw",
      "part.mine.withdraw_confirm",
      "mine-withdraw",
      async () => {
        try {
          taken.add(uuid);
          await withdraw(uuid, batch);
          text.textContent = line.replace(/[^·]*$/, ` ${t("part.mine.status.withdrawn")}`);
          b.remove();
        } catch (e) {
          taken.delete(uuid);
          b.disabled = false;
          b.textContent = t("part.mine.withdraw");
          b.classList.remove("armed");
          // Too many requests in a minute (429) is not being offline.
          const busy = e instanceof ApiError && e.status === 429;
          text.textContent = `${line} · ${t(busy ? "part.mine.busy_withdraw" : "part.mine.offline_withdraw")}`;
        }
      },
    );
    b.dataset.withdraw = uuid;
    li.append(b);
  };
  const line = (li: HTMLElement, value: string) => {
    const text = document.createElement("span");
    text.textContent = value;
    li.append(text);
    return text;
  };
  // What waits on this phone: withdrawn here, never sent.
  const waiting = document.createElement("ul");
  waiting.className = "mine-list";
  for (const item of queue.items) {
    const li = document.createElement("li");
    li.dataset.uuid = item.uuid;
    const value = `${dayText(item.body.day)} · ${t(`part.mine.kind.${item.body.kind}`)} · ${t("part.mine.status.queued")}`;
    withdrawable(li, line(li, value), item.uuid, value);
    waiting.append(li);
  }
  let list: HTMLElement = document.createElement("ul");
  list.className = "mine-list";
  box.append(waiting, list);
  page.append(box);
  document.body.append(page);
  close.focus();
  const sync: Promise<Sync | null> = siteConfig().sync ? readSync() : Promise.resolve(null);
  /** « OSM : … » under a contribution, when it went or may still go there. */
  const osmLine = (s: Sync | null, uuid: string, status: string): HTMLElement | null => {
    if (!s?.offered) return null;
    const kept = queue.keptReason(uuid);
    const item =
      s.history.find((h) => h.uuid === uuid) ??
      // Sent since the history was read, the API said it will leave once accepted, or that
      // a rule keeps it here (« Multi-boules » without its number).
      ((queue.publishes(uuid) || kept) && status === "pending"
        ? {
            uuid,
            camera: "",
            label: null,
            kind: "",
            status,
            state: kept ? ("kept_rule" as const) : ("waiting" as const),
            changeset: null,
            reason: kept ?? null,
            month: null,
          }
        : null);
    if (!item) return null;
    const e = document.createElement("span");
    e.className = "mine-osm";
    const parts = stateParts(item, s.url);
    const [first, ...rest] = parts;
    e.append(t("sync.mine", { state: String(first) }), ...rest);
    return e;
  };
  let asked = 0;
  const replace = (by: HTMLElement) => {
    list.replaceWith(by);
    list = by;
  };
  /** What the API holds, asked again after a send. */
  const load = async (): Promise<void> => {
    const ask = ++asked;
    try {
      const [r, s] = await Promise.all([mine(), sync]);
      if (ask !== asked) return;
      if (!r.contributions.length) return replace(p("part.mine.empty"));
      const ul = document.createElement("ul");
      ul.className = "mine-list";
      for (const c of r.contributions) {
        const li = document.createElement("li");
        const what = answerText(c);
        // "Je ne sais pas" / "Je ne vois pas": statistics only, no decision awaited.
        const blank = c.answer === "unknown" || c.answer === "not_visible";
        const state = t(blank ? "part.mine.status.recorded" : `part.mine.status.${c.status}`);
        const value = `${dayText(c.day)} · ${t(`part.mine.kind.${c.kind}`)} · ${what} · ${state}`;
        const text = line(li, value);
        // In the text: withdrawn, it goes with it (nothing leaves any more).
        const osm = osmLine(s, c.uuid, c.status);
        if (osm) text.append(osm);
        if (c.status === "pending") withdrawable(li, text, c.uuid, value, c.batch);
        ul.append(li);
      }
      replace(ul);
    } catch {
      if (ask === asked) replace(p("part.mine.offline"));
    }
  };
  void load();
  return {
    changed() {
      if (!page.isConnected) return;
      sayCount();
      let left = false;
      for (const li of [...waiting.children] as HTMLElement[]) {
        const uuid = li.dataset.uuid ?? "";
        if (taken.has(uuid) || queue.items.some((i) => i.uuid === uuid)) continue;
        // The focus on a line that goes: kept in the window.
        if (li.contains(document.activeElement)) close.focus();
        li.remove();
        left = true;
      }
      if (left) void load();
    },
  };
}

/** What a contribution said, in a few words (also the review's "Réponse" column). */
export function answerText(c: {
  kind: string;
  answer: string | null;
  move_m?: number | null;
  direction?: number | null;
  operator_name?: string | null;
  /** A name not listed, under review: said, never shown (the lot of 2026-10-12). */
  operator_proposed?: boolean | string | null;
  /** « Multi-boules »' number of domes (null: none given). */
  dome_count?: number | null;
}): string {
  switch (c.kind) {
    case "verify":
      return t(`part.mine.answer.${c.answer}`);
    case "move":
      return t("part.mine.moved", { m: c.move_m ?? 0 });
    case "shape": {
      if (c.answer === "unknown") return t("part.complete.unknown").toLowerCase();
      const shape = t(`part.complete.shape.${c.answer}`).toLowerCase();
      return c.dome_count ? t("modify.shape.with_count", { shape, n: c.dome_count }) : shape;
    }
    case "direction":
      return c.answer === "not_visible"
        ? t("part.complete.direction.not_visible").toLowerCase()
        : t("part.mine.direction", { deg: c.direction ?? 0 });
    case "height":
    case "tilt":
      return c.answer === "unknown"
        ? t("part.complete.unknown").toLowerCase()
        : t(`chip.value.${c.kind}.${c.answer}`);
    case "operator": {
      const cls =
        c.answer === "unknown"
          ? t("part.complete.unknown").toLowerCase()
          : t(`part.complete.operator.${c.answer}`).toLowerCase();
      if (c.operator_name) return `${cls} (${c.operator_name})`;
      return c.operator_proposed ? `${cls} (${t("modify.operator.under_review")})` : cls;
    }
    default:
      return t(`part.mine.answer.${c.kind}`);
  }
}
