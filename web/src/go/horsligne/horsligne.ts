// « hors ligne » (board G-Horsligne-tel): a full page under the bar (`?horsligne`, « ⋯ » on a phone,
// the map's credits on a wide screen, « 2 en attente → » without network). What this device keeps, each
// commune with « retirer »; a commune searched and kept (offline/keep.ts; not without network); what
// was contributed and waits for the network; « mode léger » (auto, oui, non: ../../lite.ts), which
// changes the map behind the page at once. Test hooks: data-go="horsligne.*".
import { t } from "../../i18n.ts";
import { chooseLite, type LiteChoice, liteChoice } from "../../lite.ts";
import {
  canInstall,
  keep,
  kept,
  offline,
  onKept,
  onNet,
  remove,
  type Shelf,
  stopKeeping,
  type Wanted,
} from "../../offline/index.ts";
import { cameraOf, type Item } from "../../participate/queue.ts";
import { shield } from "../blason.ts";
import { areaFrame, areasOf } from "../commune/frames.ts";
import { BLASON_OUTER, BLASON_SHIELD } from "../commune/model.ts";
import { blason, type GoTables, place, tables } from "../data.ts";
import { type DcEvent, mount as dcMount, View } from "../dc.ts";
import { cameraName } from "../game/names.ts";
import { sendPoints } from "../game/points.ts";
import type { LegacyCtx } from "../legacy/hooks.ts";
import { piecesOf } from "../modifier/worth.ts";
import type { SearchResult } from "../recherche/recherche.ts";
import type { Params } from "../router.ts";
import { stickerSvg } from "../stickers.ts";
import type { Ctx, Mounted } from "../views.ts";
import { here, progress, size } from "./garder.ts";
import "./horsligne.css";
import template from "./horsligne.html?raw";

const CHOICES: readonly LiteChoice[] = ["auto", "oui", "non"];
const FEW = 4;
const WAIT_MS = 200;
const DAY = new Intl.DateTimeFormat("fr", { day: "numeric", month: "short" });

/** Safari clears a site not visited for seven days, but for one on the home screen: said on an
 * iPhone alone (its other browsers are Safari's own engine and rule). */
const forgets = (): boolean =>
  /iPhone|iPod/.test(navigator.userAgent) &&
  !(navigator as { standalone?: boolean }).standalone &&
  !window.matchMedia("(display-mode: standalone)").matches;

type Waiting = { kind: string; name: string; place: string; points: string };
type Props = { ctx: Ctx; camera?: LegacyCtx["legacy"]["camera"] };
type State = {
  lite: LiteChoice;
  shelf: Shelf;
  offline: boolean;
  q: string;
  /** « failed »: the search did not answer. */
  found: Wanted[] | "failed" | null;
  /** Coats of arms read, by commune. */
  arms: Record<string, string | null>;
  waiting: Waiting[];
};

class HorsLigne extends View<Props, State> {
  state: State = {
    lite: liteChoice(),
    shelf: kept(),
    offline: offline(),
    q: "",
    found: null,
    arms: {},
    waiting: [],
  };
  private tables: GoTables | null = null;
  private timer = 0;
  private asked = 0;
  private deps: Record<string, string> = {};

  start(): () => void {
    const shelf = () => {
      this.setState({ shelf: kept() });
      for (const { plan } of kept().kept) void this.arm(plan.insee);
    };
    const net = () => {
      this.setState({ offline: offline() });
      this.wait();
    };
    const offs = [onKept(shelf), onNet(net)];
    // This page's own address: the queue comes with the map behind it.
    const queued = () => {
      const queue = this.props.camera?.queue();
      if (queue) offs.push(queue.onItems(() => this.wait()));
      this.wait();
    };
    if (this.props.camera?.queue()) queued();
    else this.props.ctx.map.once("load", queued);
    shelf();
    void tables().then((file) => {
      this.tables = file;
      this.wait();
    });
    return () => {
      window.clearTimeout(this.timer);
      this.props.ctx.map.off("load", queued);
      for (const off of offs) off();
    };
  }

  private async arm(insee: string): Promise<void> {
    if (insee in this.state.arms) return;
    this.state.arms[insee] = null;
    const src = await blason(insee);
    this.setState({ arms: { ...this.state.arms, [insee]: src } });
  }

  // --- what waits ---------------------------------------------------------------------------

  /** One row a camera, whatever was said of it. */
  private wait(): void {
    const { camera, ctx } = this.props;
    const queue = camera?.queue();
    const by = new Map<string, Item[]>();
    for (const i of queue?.items ?? []) {
      const id = cameraOf(i);
      if (id) by.set(id, [...(by.get(id) ?? []), i]);
    }
    const kinds = (ctx.meta.participation?.questions?.shape_kinds ?? {}) as Record<string, string>;
    const waiting = [...by].map(([id, items]): Waiting => {
      const add = items.find((i) => i.body.kind === "add");
      const pieces = piecesOf(
        items.map((i) => i.body),
        kinds,
      );
      const kind = pieces.find((p) => p.kind)?.kind ?? "unknown";
      const { lon, lat, name, name_draw } = add?.body ?? {};
      const at: [number, number] | null =
        lon === undefined || lat === undefined ? null : [lon, lat];
      const commune = at && camera?.communeAt(at);
      const worth =
        add && commune && this.tables
          ? sendPoints(
              {
                kind: "unknown",
                owner: "unknown",
                known: {},
                commune,
                counted: false,
                isNew: true,
              },
              pieces,
              this.tables,
            ).total
          : null;
      return {
        kind,
        name: name ?? cameraName(id, kind, name_draw).text,
        place: add?.place ?? (at && camera?.street(at)) ?? "",
        points: worth ? `+${worth}` : "",
      };
    });
    this.setState({ waiting });
  }

  // --- the search ---------------------------------------------------------------------------

  private type(q: string): void {
    this.setState({ q, ...(q.trim().length < 2 ? { found: null } : {}) });
    window.clearTimeout(this.timer);
    const ask = ++this.asked;
    if (q.trim().length < 2) return;
    this.timer = window.setTimeout(async () => {
      const found = await this.find(q.trim()).catch(() => "failed" as const);
      if (ask !== this.asked) return;
      this.setState({ found });
      if (found !== "failed") for (const { insee } of found) void this.arm(insee);
    }, WAIT_MS);
  }

  /** The communes of that name with their weight and their frame (their places files). */
  private async find(q: string): Promise<Wanted[]> {
    const path = `/api/search?q=${encodeURIComponent(q)}&limit=${FEW}`;
    const { communes } = await this.props.ctx.call<SearchResult>("GET", path);
    const rows = await Promise.all(
      communes.rows.slice(0, FEW).map(async ({ insee, dep, name }): Promise<Wanted | null> => {
        const [file] = await Promise.all([place(dep), areasOf(dep)]);
        const own = file?.communes[insee];
        this.deps[dep] = file?.departement?.name ?? dep;
        const frame = areaFrame(insee);
        if (!own?.kept_kb || !frame) return null;
        return { insee, dep, name: own.name ?? name, frame, bytes: own.kept_kb * 1000 };
      }),
    );
    return rows.filter((r) => r !== null);
  }

  // --- drawn --------------------------------------------------------------------------------

  private row(insee: string, name: string) {
    const s = shield(this.state.arms[insee] ?? null, name);
    return { name, ...s, shield: BLASON_SHIELD, frame: `${BLASON_OUTER}${BLASON_SHIELD}` };
  }

  renderVals() {
    const { shelf, q, waiting, offline } = this.state;
    const silent = this.state.found === "failed";
    const found = this.state.found === "failed" ? null : this.state.found;
    const { job, failed } = shelf;
    const own = new Set(shelf.kept.map((k) => k.plan.insee));
    const bytes = shelf.kept.reduce((n, k) => n + k.done.bytes, 0);
    const rows = shelf.kept
      .filter((k) => k.plan.insee !== job?.insee)
      .map(({ plan, done }) => ({
        ...this.row(plan.insee, plan.name),
        line: `${size(done.bytes)} · ${t("go.horsligne.since", { day: DAY.format(new Date(`${done.day}T12:00`)) })}`,
        word: t("go.horsligne.remove"),
        label: t("go.horsligne.remove_label", { name: plan.name }),
        hook: "horsligne.remove",
        act: (): void => void remove(plan.insee),
      }));
    if (job)
      rows.push({
        ...this.row(job.insee, job.name),
        line: progress(job.read, job.of),
        word: t("go.horsligne.stop"),
        label: t("go.horsligne.stop_label", { name: job.name }),
        hook: "horsligne.stop",
        act: () => stopKeeping(),
      });
    const searching = canInstall() && !offline;
    const none = searching && found && !found.length ? t("go.horsligne.none") : "";
    const mute = searching && silent ? t("go.search.failed") : "";
    return {
      t: {
        title: t("go.horsligne.title"),
        close: t("go.shell.close"),
        here: here(),
        search: t("go.horsligne.search"),
        hint: t("go.horsligne.search_hint"),
        waiting: t("go.horsligne.waiting"),
        mine: t("go.horsligne.mine"),
        lite: t("go.horsligne.lite"),
        liteText: t("go.horsligne.lite_text"),
        liteLabel: t("go.horsligne.lite_label"),
      },
      close: () => void this.props.ctx.close(),
      keeps: canInstall() || rows.length > 0,
      total: bytes ? size(bytes) : "",
      rows,
      searching,
      q,
      type: (e: DcEvent) => this.type(e.value),
      busy: String(job !== null),
      found: (found ?? [])
        .filter((w) => !own.has(w.insee) && w.insee !== job?.insee)
        .map((w, _, all) => ({
          ...this.row(w.insee, w.name),
          // Two of the same name are told apart by their département.
          line: [all.filter((o) => o.name === w.name).length > 1 && this.deps[w.dep], size(w.bytes)]
            .filter(Boolean)
            .join(" · "),
          word: t("go.horsligne.keep_short"),
          label: t("go.horsligne.keep_label", { name: w.name }),
          act: () => void keep(w),
        })),
      said: failed ? `${failed.name} : ${t(`go.horsligne.failed.${failed.why}`)}` : none || mute,
      waits: waiting.length ? String(waiting.length) : "",
      waiting,
      // The counter's window, which the bar takes the place of without network.
      mine: this.props.camera?.mine ?? null,
      safari: rows.length && forgets() ? t("go.horsligne.safari") : "",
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

function drawStickers(root: Element): void {
  for (const slot of root.querySelectorAll<HTMLElement>("[data-sticker]")) {
    const kind = slot.dataset.sticker ?? "";
    if (slot.dataset.drawn === kind) continue;
    slot.replaceChildren(stickerSvg(kind as Parameters<typeof stickerSvg>[0], { size: 36 }));
    slot.dataset.drawn = kind;
  }
}

export function mount(host: HTMLElement, _params: Params, ctx: Ctx): Mounted {
  ctx.host.label(t("go.horsligne.title"));
  const title = document.title;
  document.title = `${t("go.horsligne.title")} · ${t("app.name")}`;
  const camera = (ctx as LegacyCtx).legacy?.camera;
  const props: Props = { ctx, camera };
  const m = dcMount(host, HorsLigne, props, template, { afterRender: drawStickers });
  const stop = m.view.start();
  host.querySelector<HTMLElement>("[data-go='horsligne.title']")?.focus({ preventScroll: true });
  return {
    unmount() {
      stop();
      document.title = title;
      m.unmount();
    },
  };
}
