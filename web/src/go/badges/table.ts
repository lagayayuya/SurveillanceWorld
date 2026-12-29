// The badges' table (board G-Badges) at ?compte=badges: the seven families, their three levels
// with their thresholds (rules/game.yaml through go/game/rules.ts), the ones reached marked,
// and the signed-in person's progress in each (GET /api/me/dashboard's badges). Signed out,
// the address is the sign-in window's.

import { settled } from "../../account/session";
import { t } from "../../i18n";
import { endFirstLoad } from "../../loading";
import { noNet } from "../../offline/net.ts";
import { type Handler, mount as mountView, parseParts, View } from "../dc.ts";
import { RULES } from "../game/rules.ts";
import { int as n } from "../numbers.ts";
import type { Params } from "../router.ts";
import type { Ctx, Mounted } from "../views.ts";
import medalParts from "./medal.html?raw";
import "./medal.css";
import { FAMILIES, medal, roman } from "./medal.ts";
import template from "./table.html?raw";
import "../compte/bar.css";
import "./table.css";

type Family = { level: number; count: number; next: number | null };
type Answer = {
  pseudonym: string;
  points: { pending: number };
  badges: { families: Record<string, Family> };
};
type State = { d: Answer | null; waiting: boolean; error: string | null };
type Props = { ctx: Ctx };

/** A family's row: each level's medal (its own when reached, else the dashed outline), the
 * level reached marked `cur`; the progress to the next level, or the count alone at the top. */
export function familyRow(family: string, f: Family | undefined) {
  const rule = RULES.badges.find((b) => b.family === family);
  const thresholds = rule?.thresholds ?? [];
  const lv = f?.level ?? 0;
  const count = f?.count ?? 0;
  const goal = f ? f.next : (thresholds[0] ?? null);
  return {
    levels: thresholds.map((at, i) => ({
      ...medal(family, lv > i ? i + 1 : 0, 64),
      td: lv > i ? (lv === i + 1 ? "got cur" : "got") : "no",
      roman: roman(i + 1),
      at: n(at),
    })),
    bar: goal !== null,
    pct: goal ? Math.min(100, Math.round((count / Math.max(1, goal)) * 100)) : 100,
    value: goal === null ? n(count) : `${n(count)} / ${n(goal)}`,
  };
}

class Table extends View<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { d: null, waiting: true, error: null };
  }

  live = true;

  async load(): Promise<void> {
    this.setState({ waiting: true, error: null });
    try {
      const d = await this.props.ctx.call<Answer>("GET", "/api/me/dashboard?limit=1");
      if (this.live) this.setState({ d, waiting: false });
    } catch (e) {
      if (!this.live) return;
      if ((e as { status?: number }).status === 401) {
        void this.props.ctx.go({ compte: "connexion" }, { replace: true });
        return;
      }
      this.setState({
        waiting: false,
        error: t(noNet() ? "go.compte.offline" : "go.compte.error"),
      });
    }
  }

  leave(): void {
    void this.props.ctx.close({ compte: "" });
  }

  renderVals() {
    const { d, waiting, error } = this.state;
    return {
      t: {
        title: t("go.badges.table.title"),
        family: t("go.badges.table.family"),
        level1: t("go.badges.table.level", { level: "I" }),
        level2: t("go.badges.table.level", { level: "II" }),
        level3: t("go.badges.table.level", { level: "III" }),
        retry: t("go.compte.retry"),
        close: t("go.badges.table.close"),
      },
      busy: waiting,
      closeHref: this.props.ctx.href({ compte: "" }),
      close: ((e) => {
        e.preventDefault();
        this.leave();
      }) as Handler,
      who: d?.pseudonym ?? "",
      line: waiting && !d ? t("go.compte.loading") : null,
      // A badge counts what has its points for good: said when some of hers wait.
      counted: d?.points.pending ? t("go.badges.table.counted") : null,
      error,
      retry: () => void this.load(),
      rows: d
        ? FAMILIES.map((f) => ({
            name: t(`go.badges.family.${f}`),
            counter: t(`go.badges.counter.${f}`),
            ...familyRow(f, d.badges.families[f]),
          }))
        : null,
    };
  }

  componentWillUnmount(): void {
    this.live = false;
  }
}

const MENU_OPEN = "[data-go='shell.menu'][aria-expanded='true']";
const PARTS = parseParts(`${medalParts}\n${template}`);

export async function mount(host: HTMLElement, _params: Params, ctx: Ctx): Promise<Mounted> {
  ctx.host.label(t("go.badges.table.title"));
  const s = ctx.session().state === "unknown" ? (await settled()).state : ctx.session().state;
  if (!ctx.current()) return { unmount() {} };
  if (s === "visitor") {
    queueMicrotask(() => void ctx.go({ compte: "connexion" }, { replace: true }));
    return { unmount() {} };
  }
  endFirstLoad();
  const m = mountView(host, Table, { ctx }, template, { parts: PARTS });
  void m.view.load();
  requestAnimationFrame(() =>
    host.querySelector<HTMLElement>("#go-badges-title")?.focus({ preventScroll: true }),
  );
  // Escape goes where ✕ goes: the account, also when the table was opened from its address (the
  // shell's own Escape, on the document, closes to the map). Its open menu keeps its Escape.
  const key = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || document.querySelector(MENU_OPEN)) return;
    e.preventDefault();
    e.stopPropagation();
    m.view.leave();
  };
  window.addEventListener("keydown", key, true);
  return {
    unmount() {
      window.removeEventListener("keydown", key, true);
      m.unmount();
    },
  };
}
