// « hors ligne » (board G-Horsligne-tel): a full page under the bar (`?horsligne`, « ⋯ » on a phone,
// the map's credits on a wide screen). Its one block for now is « mode léger » (auto, oui, non: ../../lite.ts),
// which changes the map behind the page at once. Test hooks: data-go="horsligne.*".
import { t } from "../../i18n.ts";
import { chooseLite, type LiteChoice, liteChoice } from "../../lite.ts";
import { mount as dcMount, View } from "../dc.ts";
import type { Params } from "../router.ts";
import type { Ctx, Mounted } from "../views.ts";
import "./horsligne.css";
import template from "./horsligne.html?raw";

const CHOICES: readonly LiteChoice[] = ["auto", "oui", "non"];

type Props = { ctx: Ctx };
type State = { lite: LiteChoice };

class HorsLigne extends View<Props, State> {
  state: State = { lite: liteChoice() };

  renderVals() {
    return {
      t: {
        title: t("go.horsligne.title"),
        close: t("go.shell.close"),
        lite: t("go.horsligne.lite"),
        liteText: t("go.horsligne.lite_text"),
        liteLabel: t("go.horsligne.lite_label"),
      },
      close: () => void this.props.ctx.close(),
      lite: CHOICES.map((choice) => ({
        text: t(`go.horsligne.lite.${choice}`),
        on: String(this.state.lite === choice),
        cls: this.state.lite === choice ? "on" : "",
        pick: () => {
          chooseLite(choice);
          this.setState({ lite: choice });
        },
      })),
    };
  }
}

export function mount(host: HTMLElement, _params: Params, ctx: Ctx): Mounted {
  ctx.host.label(t("go.horsligne.title"));
  const title = document.title;
  document.title = `${t("go.horsligne.title")} · ${t("app.name")}`;
  const m = dcMount(host, HorsLigne, { ctx }, template);
  host.querySelector<HTMLElement>("[data-go='horsligne.title']")?.focus({ preventScroll: true });
  return {
    unmount() {
      document.title = title;
      m.unmount();
    },
  };
}
