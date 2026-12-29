// A camera's name, the one window that writes it (board « Noms »): from the pencil of a new camera
// and of one on the map. The name displayed is in the field, selected: typed over, emptied
// (« effacer »), or drawn again (« ↻ un autre »); « garder » keeps what the field says. A name is
// checked here as the API checks it (go/game/names.ts checkName); what the API says of it comes
// back through `submit` and is said in the dialog. A name the team has to look at has been taken:
// the field gives way to what happens to it, and « compris ». One dialog over the page: focus
// trapped and given back, Escape closes. Test hooks: data-go="noms.*".
import { t } from "../../i18n.ts";
import { KINDS, type Kind } from "../../icons.ts";
import { type Mounted, mount, View } from "../dc.ts";
import { checkName, normalised } from "../game/names.ts";
import { RULES } from "../game/rules.ts";
import template from "./noms.html?raw";
import { type Waiting, whyName } from "./refus.ts";
import "./noms.css";

/** A camera's kind as a sticker's (« inconnue » for what the stickers do not draw). */
export const kindOf = (k: unknown): Kind =>
  (KINDS as readonly string[]).includes(String(k)) ? (String(k) as Kind) : "unknown";

export type NamesOptions = {
  /** The name displayed: what the field starts with. */
  name: string;
  /** The n-th name drawn for this camera (« ↻ un autre »). */
  drawn(n: number): string;
  /** `null`: done, the dialog goes; words: why the name does not pass, the field kept; else what
   * waits for the team, in the field's place. */
  submit(name: string): Promise<string | Waiting | null>;
  /** The dialog is gone (kept or not). */
  closed(): void;
};

type State = { text: string; n: number; said: string; busy: boolean; waits: Waiting | null };

export class NamesView extends View<{ o: NamesOptions; dlg: Dialog }, State> {
  /** « compris » has had the focus, once. */
  private told = false;

  constructor(props: { o: NamesOptions; dlg: Dialog }) {
    super(props);
    this.state = { text: props.o.name, n: 0, said: "", busy: false, waits: null };
  }

  /** The next one drawn, never the one already in the field. */
  private another(): void {
    const { o } = this.props;
    let n = this.state.n + 1;
    if (o.drawn(n) === normalised(this.state.text)) n += 1;
    this.setState({ n });
    this.put(o.drawn(n));
  }

  /** The field given another text by a button: written in it too, which the drawing leaves as it is
   * while one types (dc.ts setValue). */
  private put(text: string): void {
    this.props.dlg.write(text);
    this.setState({ text, said: "" });
  }

  async send(name: string): Promise<void> {
    if (this.state.busy) return;
    this.setState({ busy: true, said: "" });
    const said = await this.props.o.submit(name);
    if (said === null) this.props.dlg.close();
    else if (typeof said === "string") this.setState({ busy: false, said });
    else {
      // Nothing left to type: the field left first, a phone's keyboard going with it.
      this.props.dlg.leaveField();
      this.setState({ busy: false, waits: said });
    }
  }

  componentDidUpdate(): void {
    if (!this.state.waits || this.told) return;
    this.told = true;
    this.props.dlg.toOk();
  }

  renderVals() {
    const { dlg } = this.props;
    const s = this.state;
    const check = checkName(s.text);
    const len = [...normalised(s.text)].length;
    const stop = (f: () => void) => (e: Event) => {
      e.preventDefault();
      f();
    };
    const submit = () => {
      if (!check.ok || s.busy) return;
      void this.send(check.name);
    };
    return {
      typing: s.waits === null,
      waits: s.waits,
      title: s.waits?.title ?? t("go.ajouter.name.rename_title"),
      dialog: s.waits?.title ?? t("go.ajouter.name.rename_label"),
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
      another: stop(() => this.another()),
      clear: stop(() => {
        this.put("");
        dlg.toField();
      }),
      close: stop(() => dlg.close()),
      input: (e: { value: string }) => this.setState({ text: e.value, said: "" }),
      enter: (e: { key: string; preventDefault(): void }) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        submit();
      },
      submit: stop(submit),
      t: {
        ok: t("go.ajouter.name.sent.ok"),
        close: t("go.ajouter.name.close"),
        label: t("go.ajouter.name.field"),
        clear: t("go.ajouter.name.clear"),
        rule: t("go.ajouter.name.rule", { min: RULES.names.min_signs, max: RULES.names.max_signs }),
        keep: t("go.ajouter.name.keep"),
        another: t("go.ajouter.name.another"),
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

  private o: NamesOptions;

  constructor(o: NamesOptions) {
    this.o = o;
    this.host.className = "go go-noms";
    this.host.dataset.go = "noms";
    // Inside the shell's root: the kit's buttons (.bk) are scoped there.
    (document.getElementById("go") ?? document.body).append(this.host);
    this.view = mount(this.host, NamesView, { o, dlg: this as Dialog }, template);
    // On the window, as the editors' own: before the shell's, which closes the panel.
    window.addEventListener("keydown", this.key, true);
    this.toField();
    this.field()?.select();
  }

  private field(): HTMLInputElement | null {
    return this.host.querySelector<HTMLInputElement>("[data-go='noms.input']");
  }

  write(text: string): void {
    const field = this.field();
    if (field) field.value = text;
  }

  toField(): void {
    this.field()?.focus();
  }

  leaveField(): void {
    this.field()?.blur();
  }

  /** Its description read with it: what a screen reader hears of the name that waits. */
  toOk(): void {
    this.host.querySelector<HTMLElement>("[data-go='noms.ok']")?.focus();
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
