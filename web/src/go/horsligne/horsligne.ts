// « hors ligne » (board G-Horsligne-tel): a full page under the bar (`?horsligne`, « ⋯ » on a phone,
// the map's credits on a wide screen, « 2 en attente → » without network). « garder »: the commune she
// was looking at, or another by its name (offline/keep.ts; not without network). What this device
// keeps, each commune with « ouvrir » and « retirer »; on an iPhone, in a tab, why the home screen
// (icon.ts: the page's address then carries what is kept). What was contributed and waits for the
// network. On a wide screen, which has no « ⋯ », « mode léger » (auto, oui, non: ../../lite.ts).
// Test hooks: data-go="horsligne.*".
import { t } from "../../i18n.ts";
import { isPhone, PHONE_QUERY } from "../../layout.ts";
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
import { BLASON_OUTER, BLASON_SHIELD, depOf } from "../commune/model.ts";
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
import { here, progress, seen, size } from "./garder.ts";
import { asked, dealtWith, fromIcon, listed } from "./icon.ts";
import "./horsligne.css";
import template from "./horsligne.html?raw";

const CHOICES: readonly LiteChoice[] = ["auto", "oui", "non"];
const FEW = 4;
const WAIT_MS = 200;
/** From this zoom on, the map looks at a commune. */
const NEAR = 10;
const DAY = new Intl.DateTimeFormat("fr", { day: "numeric", month: "short" });

/** Safari clears a site not visited for seven days, but for one on the home screen: said on an
 * iPhone alone (its other browsers are Safari's own engine and rule). */
const forgets = (): boolean => /iPhone|iPod/.test(navigator.userAgent) && !fromIcon();

type Waiting = { kind: string; name: string; place: string; points: string };
type Props = { ctx: Ctx; camera?: LegacyCtx["legacy"]["camera"]; garder: string[] };
type State = {
  phone: boolean;
  lite: LiteChoice;
  shelf: Shelf;
  offline: boolean;
  q: string;
  /** « failed »: the search did not answer. */
  found: Wanted[] | "failed" | null;
  /** The commune she was looking at. */
  looking: Wanted | null;
  /** Those the address asks for (icon.ts), what is kept of them put aside as it is drawn. */
  asked: Wanted[];
  /** Coats of arms read, by commune. */
  arms: Record<string, string | null>;
  waiting: Waiting[];
};

class HorsLigne extends View<Props, State> {
  state: State = {
    phone: isPhone(),
    lite: liteChoice(),
    shelf: kept(),
    offline: offline(),
    q: "",
    found: null,
    looking: null,
    asked: [],
    arms: {},
    waiting: [],
  };
  private tables: GoTables | null = null;
  /** Opened from the icon: what it asks for is kept without another tap. */
  private readonly icon = fromIcon();
  private timer = 0;
  private asks = 0;
  private stopped = false;
  private deps: Record<string, string> = {};

  start(): () => void {
    const shelf = () => {
      this.setState({ shelf: kept() });
      for (const { plan } of kept().kept) void this.arm(plan.insee);
      this.carry();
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
    const phone = window.matchMedia(PHONE_QUERY);
    const onPhone = () => this.setState({ phone: isPhone() });
    phone.addEventListener("change", onPhone);
    offs.push(() => phone.removeEventListener("change", onPhone));
    shelf();
    void this.look();
    // This page's own address: the communes' outlines come with the map behind it.
    const idle = () => void this.look();
    this.props.ctx.map.once("idle", idle);
    offs.push(() => this.props.ctx.map.off("idle", idle));
    void this.fetchAsked();
    void tables().then((file) => {
      this.tables = file;
      this.wait();
    });
    return () => {
      this.stopped = true;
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

  // --- what is offered ----------------------------------------------------------------------

  /** A commune as it is kept, from its département's places file; null: not known there. */
  private async wanted(insee: string, name?: string): Promise<Wanted | null> {
    const dep = depOf(insee);
    const [file] = await Promise.all([place(dep), areasOf(dep)]);
    const own = file?.communes[insee];
    this.deps[dep] = file?.departement?.name ?? dep;
    const frame = areaFrame(insee);
    const called = own?.name ?? name;
    if (!own?.kept_kb || !frame || !called) return null;
    return { insee, dep, name: called, frame, bytes: own.kept_kb * 1000 };
  }

  /** The commune the map was looking at: the last panel's while it is in view, or the one in the
   * middle. */
  private async look(): Promise<void> {
    const { map } = this.props.ctx;
    if (this.state.looking || map.getZoom() < NEAR) return;
    const last = seen();
    const at = map.getCenter();
    const [w, s, e, n] = last?.frame ?? [0, 0, 0, 0];
    const inView = last && map.getBounds().contains([(w + e) / 2, (s + n) / 2]);
    const code = inView ? null : this.props.camera?.communeAt([at.lng, at.lat]);
    const looking = inView ? last : code ? await this.wanted(code).catch(() => null) : null;
    if (!looking) return;
    this.setState({ looking });
    void this.arm(looking.insee);
  }

  /** What the address asks for: offered in a tab, kept one after the other from the icon. */
  private async fetchAsked(): Promise<void> {
    const codes = this.props.garder;
    if (!codes.length || offline()) return;
    const all = await Promise.all(codes.map((c) => this.wanted(c).catch(() => null)));
    const found = all.filter((w) => w !== null);
    this.setState({ asked: found });
    for (const { insee } of found) void this.arm(insee);
    if (!this.icon || !canInstall()) return;
    for (const w of found) {
      if (this.stopped) return;
      if (!kept().kept.some((k) => k.plan.insee === w.insee)) await keep(w);
      if (kept().failed || !kept().kept.some((k) => k.plan.insee === w.insee)) return;
    }
    dealtWith(codes);
  }

  /** On an iPhone, in a tab: the address says what is kept, for the icon made from it. */
  private carry(): void {
    if (!forgets()) return;
    const codes = listed(kept().kept.map((k) => k.plan.insee));
    if (codes === listed(asked(new URLSearchParams(location.search).get("garder")))) return;
    this.props.ctx.note({ garder: codes || null });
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
    const ask = ++this.asks;
    if (q.trim().length < 2) return;
    this.timer = window.setTimeout(async () => {
      const found = await this.find(q.trim()).catch(() => "failed" as const);
      if (ask !== this.asks) return;
      this.setState({ found });
      if (found !== "failed") for (const { insee } of found) void this.arm(insee);
    }, WAIT_MS);
  }

  /** The communes of that name with their weight and their frame (their places files). */
  private async find(q: string): Promise<Wanted[]> {
    const path = `/api/search?q=${encodeURIComponent(q)}&limit=${FEW}`;
    const { communes } = await this.props.ctx.call<SearchResult>("GET", path);
    const rows = await Promise.all(
      communes.rows.slice(0, FEW).map(({ insee, name }) => this.wanted(insee, name)),
    );
    return rows.filter((r) => r !== null);
  }

  // --- drawn --------------------------------------------------------------------------------

  private row(insee: string, name: string) {
    const s = shield(this.state.arms[insee] ?? null, name);
    return { name, ...s, shield: BLASON_SHIELD, frame: `${BLASON_OUTER}${BLASON_SHIELD}` };
  }

  renderVals() {
    const { shelf, q, waiting, offline, phone, looking } = this.state;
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
        label: t(phone ? "go.horsligne.remove_label" : "go.horsligne.remove_label_device", {
          name: plan.name,
        }),
        hook: "horsligne.remove",
        openLabel: t("go.horsligne.open_label", { name: plan.name }),
        open: ((): void => void this.props.ctx.go({ insee: plan.insee })) as (() => void) | null,
        act: (): void => void remove(plan.insee),
      }));
    if (job)
      rows.push({
        ...this.row(job.insee, job.name),
        line: progress(job.read, job.of),
        word: t("go.horsligne.stop"),
        label: t("go.horsligne.stop_label", { name: job.name }),
        hook: "horsligne.stop",
        openLabel: "",
        open: null,
        act: () => {
          // From the icon: what is stopped is not begun again at its next opening.
          if (this.icon && this.props.garder.length) dealtWith(this.props.garder);
          this.stopped = true;
          stopKeeping();
        },
      });
    const searching = canInstall() && !offline;
    const free = (w: Wanted) => !own.has(w.insee) && w.insee !== job?.insee;
    const said = (w: Wanted, ...line: (string | false | undefined)[]) => ({
      ...this.row(w.insee, w.name),
      line: [...line, size(w.bytes)].filter(Boolean).join(" · "),
      word: t("go.horsligne.keep_short"),
      label: t("go.horsligne.keep_label", { name: w.name }),
      cls: "gk",
      act: () => void keep(w),
    });
    const first = looking && free(looking) ? looking : null;
    const offered = [
      ...(first ? [{ ...said(first, t("go.horsligne.looking")), cls: "gk p" }] : []),
      ...this.state.asked.filter((w) => free(w) && w.insee !== first?.insee).map((w) => said(w)),
    ];
    const none = searching && found && !found.length ? t("go.horsligne.none") : "";
    const mute = searching && silent ? t("go.search.failed") : "";
    return {
      t: {
        title: t("go.horsligne.title"),
        close: t("go.shell.close"),
        here: here(),
        lead: t("go.horsligne.lead"),
        keep: t("go.horsligne.keep_short"),
        open: t("go.horsligne.open"),
        iphone: t("go.horsligne.iphone"),
        iphoneHow: t("go.horsligne.iphone_how"),
        search: t("go.horsligne.search"),
        hint: t(
          offered.length || rows.length ? "go.horsligne.search_other" : "go.horsligne.search_hint",
        ),
        waiting: t("go.horsligne.waiting"),
        mine: t("go.horsligne.mine"),
        lite: t("go.horsligne.lite"),
        liteText: t("go.horsligne.lite_text"),
        liteLabel: t("go.horsligne.lite_label"),
      },
      close: () => void this.props.ctx.close(),
      keeps: canInstall() || rows.length > 0,
      holds: rows.length > 0,
      wide: !phone,
      offered,
      total: bytes ? size(bytes) : "",
      rows,
      searching,
      q,
      type: (e: DcEvent) => this.type(e.value),
      busy: String(job !== null),
      found: (found ?? [])
        .filter(free)
        // Two of the same name are told apart by their département.
        .map((w, _, all) =>
          said(w, all.filter((o) => o.name === w.name).length > 1 && this.deps[w.dep]),
        ),
      said: failed ? `${failed.name} : ${t(`go.horsligne.failed.${failed.why}`)}` : none || mute,
      waits: waiting.length ? String(waiting.length) : "",
      waiting,
      // The counter's window, which the bar takes the place of without network.
      mine: this.props.camera?.mine ?? null,
      iphone: shelf.kept.length > 0 && forgets(),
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
    slot.replaceChildren(stickerSvg(kind as Parameters<typeof stickerSvg>[0], { size: 40 }));
    slot.dataset.drawn = kind;
  }
}

/** While the page is shown on an iPhone, in a tab, the icon made from it opens as an app: before
 * iOS 26 only this says so, and no other page asks for it. */
function asApp(): () => void {
  if (!forgets()) return () => {};
  const meta = document.createElement("meta");
  meta.name = "apple-mobile-web-app-capable";
  meta.content = "yes";
  document.head.append(meta);
  return () => meta.remove();
}

export function mount(host: HTMLElement, params: Params, ctx: Ctx): Mounted {
  ctx.host.label(t("go.horsligne.title"));
  const title = document.title;
  document.title = `${t("go.horsligne.title")} · ${t("app.name")}`;
  const camera = (ctx as LegacyCtx).legacy?.camera;
  const props: Props = { ctx, camera, garder: asked(params.garder ?? null) };
  const m = dcMount(host, HorsLigne, props, template, { afterRender: drawStickers });
  const stop = m.view.start();
  const tab = asApp();
  host.querySelector<HTMLElement>("[data-go='horsligne.title']")?.focus({ preventScroll: true });
  return {
    unmount() {
      stop();
      tab();
      document.title = title;
      m.unmount();
    },
  };
}
