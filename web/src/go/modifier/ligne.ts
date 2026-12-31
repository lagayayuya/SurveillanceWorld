// « Modifier »: a line of the camera's sheet opened in place (G-Modifier `li.opn` and its `.ged`):
// its choices unfolded under it, « je ne sais pas » first, then the rules' values, each a button
// with aria-pressed; the shape's with their stickers, the tilt's drawn (G-Modif-inclinaison),
// « Multi-boules »' number of domes under the shape; who films two by two, then the operator's
// name and the names it finds (G-Modif-proprio .ex9). The answers go to the draft through the
// editor (modifier.ts). Test hooks: data-go="modifier.*".
import { t } from "../../i18n.ts";
import {
  type Listed,
  listedAs,
  type Operators,
  proposedProblem,
  searchOperators,
  tidy,
} from "../../participate/questions.ts";
import { View } from "../dc.ts";
import type { Info } from "../game/rules.ts";
import { stickerSvg } from "../stickers.ts";
import { type Draft, type Field, type Part, partOf } from "./draft.ts";
import "./ligne.css";

/** The names shown under the operator's field at once. */
const NAMES_MAX = 8;
/** A shape answer -> the sticker it shows. */
const STICKER: Record<string, string> = {
  unknown: "unknown",
  dome: "dome",
  bullet: "fixed",
  ptz: "ptz",
  multidome: "multidome",
  multi: "panorama",
  lapi: "alpr",
};
/** How a field's choices stand (ligne.css .ops): G-Ajouter-infos's shapes three by three, the owner's
 * classes two by two (G-Modif-proprio), the tilts drawn (G-Modif-inclinaison). */
const GRID: Partial<Record<Field, string>> = {
  shape: "ops st",
  count: "ops thr",
  operator: "ops two",
  tilt: "ops tl",
};
/** A tilt class -> the angle its picture draws (G-Modif-inclinaison's 0°, 20°, 45°). */
const TILT_DEG: Record<string, number> = { horizon: 0, slight: 22, steep: 45 };

/** What the line asks of the editor. */
export type LineHost = {
  draft: Draft;
  pick(part: Part, answer: string): void;
  pickName(name: { name: string; class: "public" | "business" }): void;
  /** What is typed: a listed name whole, or none. */
  typeName(name: Listed | null): void;
  propose(name: string): void;
  /** The listed names (null: not received; `failed`: why). */
  operators(): { list: Operators | null; failed: "offline" | "error" | null };
};

type Props = { info: Info; host: LineHost };
type State = { query: string };

export class LineView extends View<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { query: "" };
    props.host.draft.keepTyped();
  }

  label(f: Field, a: string): string {
    if (a === "unknown") return t("go.modifier.dunno");
    switch (f) {
      case "shape":
        return t(
          `go.fiche.kind.${(this.props.host.draft.q.shape_kinds as Record<string, string>)[a] ?? a}`,
        );
      case "count":
        return a;
      case "mount":
        return t(`go.modifier.height.${a}`);
      case "tilt":
        return t(`go.fiche.tilt.${a}`);
      default:
        return t(`go.modifier.owner.${a}`);
    }
  }

  renderVals() {
    const { info, host } = this.props;
    const d = host.draft;
    const line = t(`go.fiche.line.${info}`);
    const groups = d.fields(info).map((f) => {
      const part = partOf(f);
      return {
        field: f,
        cls: GRID[f] ?? "ops",
        caption: f === "count" ? t("go.modifier.count") : "",
        aria: f === "count" ? t("go.modifier.count") : line,
        choices: d.choices(f).map((a) => {
          const on = d.pressed(part, a);
          return {
            answer: a,
            on,
            cls: on ? "on" : "",
            label: this.label(f, a),
            sticker: f === "shape" ? STICKER[a] : "",
            tilt: f === "tilt" && a !== "unknown" ? `rotate(${TILT_DEG[a] ?? 0} 6 9)` : "",
            pick: () => host.pick(part, a),
          };
        }),
      };
    });
    // No name after « particulier »: no private individual's name in the database.
    const op = info === "owner" && !d.pressed("operator", "household") ? this.operatorVals() : null;
    return {
      info,
      label: line,
      groups,
      op,
      t: {
        operator: t("go.modifier.operator.label"),
        operatorAria: t("go.modifier.operator.aria"),
        results: t("go.modifier.operator.results"),
      },
    };
  }

  /** A listed name typed whole is hers without a press: the screen shows it, the send says it
   * (2026-12-23). Again once the list has come. */
  look(): void {
    const { host } = this.props;
    const { list } = host.operators();
    const typed = tidy(this.state.query);
    if (list) host.typeName((typed && listedAs(list, typed)) || null);
  }

  /** The names found (those around while nothing is typed), then a name not listed: its
   * « proposer », after « publique » or « commerce ou entreprise » only, refused here as the
   * API would refuse it; said reviewed before it shows. */
  operatorVals() {
    const { host } = this.props;
    const op = host.draft.changes.operator;
    const { list, failed } = host.operators();
    const ops = list ?? { near: [], all: [] };
    const query = this.state.query;
    const names = searchOperators(ops, query, NAMES_MAX).map((n) => ({
      name: n.name,
      on: op?.name === n.name,
      pick: () => host.pickName(n),
    }));
    const notes: { cls: string; text: string }[] = [];
    const note = (key: string, cls = "nt9") => notes.push({ cls, text: t(key) });
    const typed = tidy(query);
    if (!list && failed) note(`go.modifier.operator.${failed}`);
    else if (typed && !names.length) note("go.modifier.operator.none");
    let propose: { on: boolean; off: boolean; label: string; pick: () => void } | null = null;
    if (typed && !listedAs(ops, typed)) {
      const cls = op?.answer;
      if (cls !== "public" && cls !== "business") note("go.modifier.operator.propose_class");
      else {
        const problem = proposedProblem(typed);
        propose = {
          on: op?.proposed === typed,
          off: problem !== null,
          label: t("go.modifier.operator.propose", { name: typed }),
          pick: () => host.propose(typed),
        };
        if (problem) note(`go.modifier.operator.invalid.${problem}`);
      }
    }
    if (op?.proposed || (typed && !listedAs(ops, typed))) note("go.modifier.operator.review");
    return {
      query,
      input: (e: { value: string }) => {
        this.setState({ query: e.value });
        this.look();
      },
      some: names.length > 0,
      names,
      propose,
      notes,
    };
  }
}

/** An opened line shown whole in its sheet; where it does not fit, its row gives way to its choices
 * when they do, else they to it, or to its buttons (`last`: a line answered on the map). Again when
 * it grows (the operators' names, a message) or when the sheet shows less than it did (a phone's
 * comes down in 0.3 s), if it still fits: taller than the sheet, it stays where she has scrolled it.
 * A question its answer brings (the number of domes, the operator) is shown whole itself, the row
 * above gone if need be. The returned function stops it. */
export function keepInView(slot: HTMLElement, last = false): () => void {
  const li = slot.closest("li");
  const row = li?.firstElementChild;
  const sheet = slot.closest<HTMLElement>("[data-go='shell.panel-body']");
  const questions = () =>
    slot.querySelectorAll<HTMLElement>(
      "[data-go='modifier.choices'], [data-go='modifier.operator']",
    );
  const first = questions().length;
  let opened = false;
  let asked: HTMLElement | null = null;
  const show = () => {
    const all = questions();
    const next = all.length > first ? all[all.length - 1] : null;
    const fits = !li || !sheet || li.offsetHeight <= sheet.clientHeight;
    const again = opened && !last && !fits && (next === null || next === asked);
    opened = true;
    asked = next;
    if (again) return;
    // Its caption with it: over its choices, or around its field.
    const said = next?.closest("label") ?? next?.previousElementSibling;
    const alone = !sheet || slot.offsetHeight <= sheet.clientHeight;
    const buttons = last ? slot.querySelector(".aimb") : null;
    for (const el of [...(last || alone ? [row, slot, buttons] : [slot, row]), next, said])
      el?.scrollIntoView({ block: "nearest" });
  };
  const ro = new ResizeObserver(show);
  ro.observe(slot);
  if (sheet) ro.observe(sheet);
  show();
  return () => ro.disconnect();
}

/** The keyboard on the line's answer, or on its first choice. */
export function focusLine(slot: HTMLElement): void {
  const choice = (pressed: string) =>
    slot.querySelector<HTMLElement>(`[data-go='modifier.choice']${pressed}`);
  (choice("[aria-pressed='true']") ?? choice(""))?.focus({ preventScroll: true });
}

/** The shapes' stickers, once per kind (dc keeps the slot's children). */
export function drawStickers(root: Element): void {
  for (const slot of root.querySelectorAll<HTMLElement>(".go-modifier [data-sticker]")) {
    const kind = slot.dataset.sticker ?? "";
    if (!kind || slot.dataset.drawn === kind) continue;
    slot.replaceChildren(
      stickerSvg(kind as Parameters<typeof stickerSvg>[0], {
        size: Number(slot.dataset.size) || 36,
      }),
    );
    slot.dataset.drawn = kind;
  }
}
