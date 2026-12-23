// A camera's name (board « Noms », parts a and b): at the creation the name drawn (« garder »,
// « ↻ un autre », « écrire le mien → »), and after a published change « renommer » (the name
// struck, a field, its counter, the rules' sentence). One dialog over the page: focus trapped
// and given back, Escape closes. A hand-written name is checked here as the API checks it
// (go/game/names.ts checkName); what the API says of it comes back through `submit` and is
// said in the dialog. Test hooks: data-go="noms.*".
import { t } from "../../i18n.ts";
import { KINDS, type Kind } from "../../icons.ts";
import { type Mounted, mount, View } from "../dc.ts";
import { checkName, normalised } from "../game/names.ts";
import { RULES } from "../game/rules.ts";
import { stickerSvg } from "../stickers.ts";
import template from "./noms.html?raw";
import { whyName } from "./refus.ts";
import "./noms.css";

/** A camera's kind as a sticker's (« inconnue » for what the stickers do not draw). */
export const kindOf = (k: unknown): Kind =>
  (KINDS as readonly string[]).includes(String(k)) ? (String(k) as Kind) : "unknown";

/** What the dialog hands back: the n-th draw kept, or a name written. */
export type NameChoice = { draw: number } | { text: string };

export type NamesOptions = {
  mode: "draw" | "rename";
  kind: Kind;
  /** The street the camera stands in, under the drawn name (its commune once known: `update`). */
  where(): string;
  /** The name drawn the n-th time (draw), and the n it starts at. */
  drawn?: (n: number) => string;
  start?: number;
  /** The name now, struck above the field (rename). */
  prior?: string;
  /** `null`: done, the dialog goes; else what the API said, in words, kept open. */
  submit(choice: NameChoice): Promise<string | null>;
  /** The dialog is gone (kept or not). */
  closed(): void;
};

type State = {
  view: "draw" | "write";
  n: number;
  text: string;
  said: string;
  busy: boolean;
};

class NamesView extends View<{ o: NamesOptions; dlg: Dialog }, State> {
  constructor(props: { o: NamesOptions; dlg: Dialog }) {
    super(props);
    this.state = {
      view: props.o.mode === "rename" ? "write" : "draw",
      n: props.o.start ?? 0,
      text: "",
      said: "",
      busy: false,
    };
  }

  /** The written name's check: the rule it does not follow is said as it is typed. */
  checked() {
    return checkName(this.state.text);
  }

  async send(choice: NameChoice): Promise<void> {
    if (this.state.busy) return;
    this.setState({ busy: true, said: "" });
    const said = await this.props.o.submit(choice);
    if (said === null) this.props.dlg.close();
    else this.setState({ busy: false, said });
  }

  renderVals() {
    const { o, dlg } = this.props;
    const s = this.state;
    const rename = o.mode === "rename";
    const check = this.checked();
    const len = [...normalised(s.text)].length;
    const stop = (f: () => void) => (e: Event) => {
      e.preventDefault();
      f();
    };
    const submit = () => {
      if (!check.ok || s.busy) return;
      void this.send({ text: check.name });
    };
    return {
      onDraw: s.view === "draw",
      onWrite: s.view === "write",
      kind: o.kind,
      name: o.drawn?.(s.n) ?? "",
      where: o.where(),
      prior: rename ? (o.prior ?? "") : "",
      text: s.text,
      count: t("go.ajouter.name.count", { n: len, max: RULES.names.max_signs }),
      // Too short while it is being typed is no fault yet.
      invalid: s.text !== "" && !check.ok && check.reason !== "too_short",
      why:
        normalised(s.text) === ""
          ? ""
          : check.reason
            ? whyName(check.reason)
            : check.maybePerson
              ? t("go.ajouter.name.why.person")
              : "",
      off: !check.ok || s.busy,
      busy: s.busy,
      said: s.said,
      keep: stop(() => void this.send({ draw: s.n })),
      another: stop(() => this.setState({ n: s.n + 1, said: "" })),
      write: stop(() => this.setState({ view: "write", said: "" })),
      close: stop(() => (rename ? dlg.close() : this.setState({ view: "draw", said: "" }))),
      input: (e: { value: string }) => this.setState({ text: e.value, said: "" }),
      enter: (e: { key: string; preventDefault(): void }) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        submit();
      },
      submit: stop(submit),
      t: {
        drawLabel: t("go.ajouter.name.draw_label"),
        keep: t("go.ajouter.name.keep"),
        another: t("go.ajouter.name.another"),
        write: t("go.ajouter.name.write"),
        writeLabel: t(rename ? "go.ajouter.name.rename_label" : "go.ajouter.name.field"),
        title: rename ? t("go.ajouter.name.rename_title") : "",
        close: t("go.ajouter.name.close"),
        label: t("go.ajouter.name.field"),
        rule: t("go.ajouter.name.rule", { min: RULES.names.min_signs, max: RULES.names.max_signs }),
        submit: t(rename ? "go.ajouter.name.rename" : "go.ajouter.name.keep"),
      },
    };
  }
}

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled])";

/** The dialog open: its host over the page, the focus kept inside it. */
export class Dialog {
  private host = document.createElement("div");
  private view: Mounted<NamesView>;
  private opener = document.activeElement as HTMLElement | null;
  private gone = false;

  constructor(private o: NamesOptions) {
    this.host.className = "go go-noms";
    this.host.dataset.go = "noms";
    // Inside the shell's root: the kit's buttons (.bk) are scoped there.
    (document.getElementById("go") ?? document.body).append(this.host);
    this.view = mount(this.host, NamesView, { o, dlg: this as Dialog }, template, {
      afterRender: (root) => this.rendered(root),
    });
    // On the window, as the editors' own: before the shell's, which closes the panel.
    window.addEventListener("keydown", this.key, true);
  }

  update(): void {
    if (!this.gone) this.view.update();
  }

  private focused = "";

  /** The stickers drawn, and the focus on the view's first control once it changes. */
  private rendered(root: Element): void {
    for (const slot of root.querySelectorAll<HTMLElement>("[data-sticker]")) {
      const kind = slot.dataset.sticker ?? "";
      if (!kind || slot.dataset.drawn === kind) continue;
      slot.replaceChildren(stickerSvg(kind as Kind, { size: Number(slot.dataset.size) || 104 }));
      slot.dataset.drawn = kind;
    }
    const v = root.querySelector<HTMLElement>("[data-go='noms.dialog']")?.dataset.view ?? "";
    if (v === this.focused) return;
    this.focused = v;
    const first =
      root.querySelector<HTMLElement>("[data-go='noms.input']") ??
      root.querySelector<HTMLElement>("[data-go='noms.keep']");
    first?.focus();
  }

  /** Tab stays inside the dialog; Escape closes it. */
  private key = (e: KeyboardEvent): void => {
    if (this.gone) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.close();
      return;
    }
    if (e.key !== "Tab") return;
    const list = [...this.host.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (n) => n.getAttribute("aria-disabled") !== "true",
    );
    if (!list.length) return;
    const at = list.indexOf(document.activeElement as HTMLElement);
    const next = e.shiftKey
      ? list[at <= 0 ? list.length - 1 : at - 1]
      : list[at < 0 || at === list.length - 1 ? 0 : at + 1];
    e.preventDefault();
    next.focus();
  };

  close(): void {
    if (this.gone) return;
    this.gone = true;
    window.removeEventListener("keydown", this.key, true);
    this.view.unmount();
    this.host.remove();
    this.opener?.focus?.();
    this.o.closed();
  }
}

/** Open the dialog; the caller keeps what it returns to close it. */
export const openNames = (o: NamesOptions): Dialog => new Dialog(o);
