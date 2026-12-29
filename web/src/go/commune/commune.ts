// The commune's and the département's panels (G-Commune, C-Histo, G-Departement), in the shell's
// panel: the coat of arms inside the gauge of the six informations (its share « des infos
// relevées »), the name, « N caméras répertoriées », three figures, the tabs
// caméras (communes for a département) / historique; for a commune « à faire ici », « qui
// filme ? » and its operators, « les caméras » by shape; for a département its communes ranked;
// the map's legend box « rues filmées » (« derniers changements » on the history tab). The data:
// model.ts; the map: mapside.ts. Test hooks: data-go="area.*", "commune.*", "departement.*".
import { parentCommune, shortPlace } from "../../arrondissements.ts";
import { filtersOf } from "../../filters.ts";
import { communesDrawn, onHandover } from "../../handover.ts";
import { hitOnce } from "../../hit.ts";
import { t } from "../../i18n.ts";
import { SITE_INDEX } from "../../index-flag.ts";
import { isTouch } from "../../layout.ts";
import { shield } from "../blason.ts";
import { keeper } from "../compte/kept.ts";
import { placeSteps } from "../crumbs.ts";
import { blason, type PlaceCommune, type PlacesFile, place } from "../data.ts";
import { type DcEvent, mount as mountDc, View } from "../dc.ts";
import { INFOS } from "../fiche/model.ts";
import { leaveOutline } from "../filtres/behind.ts";
import { forgetOpened, legendUnderFilters, overSaid, streetLevels } from "../filtres/legende.ts";
import { ARC6_AREA, arcs, ICON6_AREA } from "../gauge.ts";
import { keepIn } from "../horsligne/garder.ts";
import { mountMissing } from "../pages/missing.ts";
import type { Params } from "../router.ts";
import type { Crumb, Lead } from "../shell.ts";
import { stickerSvg } from "../stickers.ts";
import type { Ctx, Mounted } from "../views.ts";
import { fillRegistre } from "./registre.ts";
import "./commune.css";
import { coloursOf, isBeyond, onBeyond, onFrance } from "../france.ts";
import { onStreetless, streetlessSaid } from "../streetless.ts";
import template from "./commune.html?raw";
import { areasOf } from "./frames.ts";
import { firstLoading, framing } from "./framing.ts";
import { onCamera, onHover } from "./hover.ts";
import legendTemplate from "./legend.html?raw";
import {
  addInside,
  clearMarks,
  drawnName,
  outline,
  showMarks,
  tileOf,
  whenTile,
} from "./mapside.ts";
import {
  type AreaTile,
  areaGauge,
  areaIcons,
  areaNote,
  areaRows,
  BLASON_OUTER,
  BLASON_SHIELD,
  boundsOf,
  classLabels,
  dec1,
  depOf,
  type HistoryEntry,
  historyBits,
  int,
  isDep,
  kindTiles,
  lit,
  liveRows,
  marks,
  type OwnerCounts,
  owners,
  ratio,
  readOps,
  STEPS,
  type Standing,
  shortDay,
  shortMonth,
  shownShare,
  standing,
  streetShare,
  unitsOf,
} from "./model.ts";

// --- the API's answers (docs/interface/participation.md, « Areas ») --------------------------

type Position = [number, number] | null;
type Row = {
  camera: string;
  name: string;
  kind: string;
  surveyed: { n: number; of: number };
  street: string | null;
  day: string | null;
  rarity: { step: string; multiplier_pct: number } | null;
  position?: Position;
};
type Todo = Omit<Row, "day" | "rarity"> & { task: "still_there" | "complete"; points: number };
export type AreaCameras = {
  total: number;
  counts: Record<string, number>;
  /** Its units' own counts: a city's arrondissements, a département's communes. */
  units?: Record<string, number>;
  /** Who films, the lines surveyed and the operators named, of the cameras counted (absent from
   * an older API: the build's are shown). */
  owners?: OwnerCounts;
  surveyed?: { n: number; of: number; lines?: Record<string, number> };
  operators?: [string, number][];
  kind: string | null;
  sort: string;
  matched: number;
  page: number;
  per_page: number;
  rows: Row[];
  todo: { total: number; rows: Todo[] };
};
export type AreaHistory = { history: HistoryEntry[]; next: string | null };

const SORTS = ["recent", "rare", "empty"] as const;
const DEP_SORTS = ["cameras", "per_1000"] as const;
/** The département's communes shown at first, then this many more at each « les n autres → ». */
const DEP_PAGE = 8;

type Blason = {
  src: string | null | undefined;
  empty: boolean;
  /** The initial in an empty shield (go/blason.ts). */
  letter: string;
  w: number;
  h: number;
  frame: string;
  shield: string;
};
const blasonVals = (
  src: string | null | undefined,
  w: number,
  h: number,
  name: unknown,
): Blason => ({
  ...shield(src, name),
  w,
  h,
  frame: `${BLASON_OUTER}${BLASON_SHIELD}`,
  shield: BLASON_SHIELD,
});

/** The head's gauge (../gauge.ts), its caption « 50 % des infos relevées » and its sentence for
 * a screen reader, which says the six shares (`count`: what says a count not there). */
function gaugeVals(cams: AreaCameras | null | undefined, count: () => string) {
  const g = areaGauge(cams);
  const percent = (share: number) => t("go.commune.share_value", { n: shownShare(share) });
  const share = g.share === null ? "" : percent(g.share);
  // An answer lost is said once, under the tabs, with « réessayer »: here the gauge stays empty,
  // and its sentence alone says that the share is unknown.
  const words = g.state === "counted" || g.state === "waiting" ? t("go.commune.surveyed") : "";
  const label = {
    counted: () =>
      t("go.commune.gauge_parts", {
        share,
        parts: INFOS.map((i, k) => `${t(`go.fiche.line.${i}`)} ${percent(g.parts[k])}`).join(", "),
      }),
    waiting: () => t("go.commune.loading"),
    unknown: () => t("go.commune.surveyed_unknown"),
    none: () => t("go.commune.gauge", { n: cams ? int(cams.total) : count() }),
  }[g.state];
  const fills = g.parts.map((part, k) => ({ part, cls: "on", line: INFOS[k] }));
  return {
    arc: arcs(ARC6_AREA, fills),
    icons: areaIcons().map((icon, k) => ({
      ...icon,
      x: ICON6_AREA[k][0],
      y: ICON6_AREA[k][1],
    })),
    gaugeLabel: label(),
    surveyed: { share: g.state === "waiting" ? "…" : share, words },
  };
}

type Props = { ctx: Ctx; code: string; dep: boolean; back: Shown | null };
type State = {
  tab: "main" | "history";
  places: PlacesFile | null | undefined;
  tile: AreaTile | null;
  /** The tile had its time to come. */
  tileLate: boolean;
  /** undefined while it is asked, null without one. */
  blason: string | null | undefined;
  cams: AreaCameras | null | undefined;
  /** « réessayer » pressed once: a new failure says it is one. */
  asked: boolean;
  extra: AreaCameras["rows"];
  kind: string | null;
  sort: (typeof SORTS)[number];
  history: HistoryEntry[] | null | undefined;
  historyNext: string | null;
  depSort: (typeof DEP_SORTS)[number];
  depShown: number;
  depBlasons: Record<string, string | null | undefined>;
  est: number;
};
/** What the panel shows, given back to it by Back (../compte/kept.ts): its lists as far as they were
 * opened, sorted and sifted so. */
type Shown = Omit<State, "tab" | "tileLate" | "asked" | "est">;

/** What a figure says when it is not there: « … » while its answer is on its way, « inconnu » when
 * nobody has it. A read that failed is said once, with « réessayer » (area.failed): fourteen
 * « non lu » in a row said neither which it was nor what to do (2026-12-22). */
const blank = (waits: boolean) => (waits ? "…" : t("go.commune.no_data"));

class AreaView extends View<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      tab: "main",
      places: undefined,
      tile: null,
      tileLate: false,
      blason: undefined,
      cams: undefined,
      asked: false,
      extra: [],
      kind: null,
      sort: "recent",
      history: undefined,
      historyNext: null,
      depSort: "cameras",
      depShown: DEP_PAGE,
      depBlasons: {},
      est: props.ctx.estimate(),
      ...props.back,
    };
  }

  shown(): Shown {
    const { tab: _t, tileLate: _l, asked: _a, est: _e, ...shown } = this.state;
    return shown;
  }

  /** The place's figures in its places file (a city's entry holds its arrondissements' sums). */
  own(): (PlaceCommune & { epci?: PlaceCommune["epci"] }) | null {
    const f = this.state.places;
    if (!f) return null;
    if (this.props.dep) return f.departement as unknown as PlaceCommune;
    return f.communes[this.props.code] ?? null;
  }

  /** The build's count of its cameras; null before its files are read. */
  private builtCount(): number | null {
    const { tile } = this.state;
    return this.own()?.cameras ?? (tile ? Number(tile.n ?? 0) : null);
  }

  /** Whether the build's figures (rank, streets, class) are those of the cameras counted now. */
  standing(): Standing {
    return standing(this.state.cams?.total, this.builtCount());
  }

  /** The cameras of an area counted now, or its public ones (what the map's colours are of): this
   * one's, or one of its units'; null when this panel has not read it. */
  countOf(area: string | null, publicOnly = false): number | null {
    const { cams } = this.state;
    if (!cams || area === null) return null;
    if (area === this.props.code) return publicOnly ? (cams.owners?.public ?? null) : cams.total;
    return publicOnly ? null : (cams.units?.[area] ?? null);
  }

  name(): string {
    const own = this.own();
    const known = own?.name ?? this.state.tile?.nm;
    // Not read yet: « … », not its code, which would stand a moment as its name.
    if (known === undefined && this.state.places === undefined) return "…";
    if (known !== undefined) return shortPlace(String(known));
    // Neither its figures nor the index (offline): the name of the area the map draws.
    const { ctx, code, dep } = this.props;
    const name = drawnName(ctx.map, code, dep);
    return name ? shortPlace(name) : t(`go.commune.unnamed_${dep ? "dep" : "commune"}`, { code });
  }

  /** An arrondissement's city's name, once the places file is read. */
  cityName(): string | null {
    const city = parentCommune(this.props.code);
    return city === this.props.code ? null : (this.state.places?.communes[city]?.name ?? null);
  }

  /** The département's rows: its communes, a city's arrondissements left out (their city stands
   * for them); a département that is one city (Paris), its arrondissements. */
  rows(): { list: [string, PlaceCommune][]; arrondissements: boolean } {
    if (!this.state.places) return { list: [], arrondissements: false };
    const { list, arrondissements } = areaRows(this.state.places);
    return { list: liveRows(list, this.state.cams?.units), arrondissements };
  }

  renderVals() {
    const { ctx, code, dep } = this.props;
    const s = this.state;
    const own = this.own();
    const units = this.rows();
    const unitWord = units.arrondissements ? "arrondissements" : "communes";
    const count = s.cams ? s.cams.total : (own?.cameras ?? null);
    const noFile = () => blank(s.places === undefined);
    const noCount = () => blank(s.places === undefined || s.cams === undefined);
    const is = this.standing();
    // Its only cameras came since the build: the streets they film wait for the next one. None
    // left: no street is filmed, whatever the build counted.
    const later = is === "new";
    const share = is === "none" && s.cams ? 0 : streetShare(s.tile);
    const hrefOf = (change: Record<string, string | null>) => ctx.href(change);
    const openCamera =
      (id: string, at: Position | undefined) => (e: { preventDefault(): void }) => {
        e.preventDefault();
        // The step left first: it keeps this panel's place, for Back.
        void ctx.go({ cam: id });
        if (at) ctx.map.jumpTo({ center: at, zoom: Math.max(ctx.map.getZoom(), 18) });
      };
    const figure = (v: string, words: string, sup = "", rest = "") => ({ v, sup, rest, words });
    // No camera, no rank: every commune without one shared the place after the last that has
    // (« 0 caméra », « 1er / 15 » where no commune has any), and keeps it in the build's figures
    // when its first cameras are added.
    const rank = (r: number | null | undefined, of: number | null | undefined) =>
      is !== "built"
        ? figure(t("go.commune.unranked"), "")
        : r && of
          ? figure(
              String(r),
              "",
              t(r === 1 ? "go.commune.rank_sup_first" : "go.commune.rank_sup"),
              ` / ${of}`,
            )
          : figure(noFile(), "");
    const each = ratio(count, own);
    const per1000 = figure(each === null ? noFile() : dec1(each), t("go.commune.per_1000"));
    let fig2: ReturnType<typeof figure>;
    let fig3: ReturnType<typeof figure>;
    if (dep) {
      const d = s.places?.departement;
      fig2 = { ...rank(d?.rank, d?.of), words: t("go.departement.rank_of") };
      const n = s.places ? units.list.length : null;
      fig3 = figure(n === null ? noFile() : int(n), t(`go.departement.${unitWord}`));
    } else {
      fig2 = figure(
        later
          ? t("go.commune.share_later")
          : share === null
            ? blank(!s.tile && !s.tileLate)
            : t("go.commune.share_value", { n: share }),
        t("go.commune.share"),
      );
      // An arrondissement ranks among its city's, a commune in its intercommunality.
      const e = own?.epci;
      fig3 = own?.city
        ? { ...rank(own.city.rank, own.city.of), words: t("go.departement.arrondissements") }
        : {
            ...rank(e?.rank, e?.of),
            words: e?.kind ? t(`go.commune.epci.${e.kind}`) : t("go.commune.epci.none"),
          };
    }
    // Nobody has the count: the words say so, without a figure before them.
    const waits = s.places === undefined || s.cams === undefined;
    const knows = count !== null || waits;
    const tabCount = dep
      ? s.places
        ? int(units.list.length)
        : noFile()
      : count === null
        ? noCount()
        : int(count);
    const ids = {
      tab1: `go-area-tab-1-${code}`,
      tab2: `go-area-tab-2-${code}`,
      body: `go-area-body-${code}`,
    };
    return {
      hook: dep ? "departement" : "commune",
      t: {
        listed: t(
          !knows
            ? "go.commune.listed_no_data"
            : count === 1
              ? "go.commune.listed_one"
              : "go.commune.listed",
        ),
        tabs: t(dep ? "go.departement.tabs" : "go.commune.tabs"),
        tabMain: t(dep ? `go.departement.${unitWord}` : "go.commune.tab_cameras"),
        tabHistory: t("go.commune.tab_history"),
        todo: t("go.commune.todo"),
        cameras: t("go.commune.todo_cameras"),
        who: t("go.commune.who"),
        operators: t("go.commune.operators"),
        noOperator: t("go.commune.no_operator"),
        allOperators: t("go.commune.all_operators"),
        theCameras: t("go.commune.the_cameras"),
        sortLabel: t("go.commune.sort_label"),
        mostSurveyed: t(`go.departement.most_${unitWord}`),
        allHistory: t("go.commune.history.all"),
        failed: t(s.asked ? "go.commune.failed_still" : "go.commune.failed"),
        retry: t("go.commune.retry"),
      },
      failed: this.failed(),
      retry: () => {
        this.setState({ asked: true });
        this.retry();
      },
      ids,
      tabId: s.tab === "main" ? ids.tab1 : ids.tab2,
      ...gaugeVals(s.cams, noCount),
      blason: blasonVals(s.blason, dep ? 57 : 65, dep ? 71 : 82, this.own()?.name ?? s.tile?.nm),
      count: count !== null ? int(count) : waits ? blank(true) : "",
      tabCounted: dep ? s.places !== null : knows,
      name: this.name(),
      fig1: per1000,
      figCls: later && !dep ? "wd" : "",
      fig2,
      fig3,
      onMain: s.tab === "main",
      onHistory: s.tab === "history",
      mainCls: s.tab === "main" ? "on" : "",
      historyCls: s.tab === "history" ? "on" : "",
      pickMain: () => this.pick("main"),
      pickHistory: () => this.pick("history"),
      mainTab: s.tab === "main" ? "0" : "-1",
      historyTab: s.tab === "history" ? "0" : "-1",
      tabKey: (e: DcEvent) => this.tabKey(e, ids),
      tabCount,
      showCommune: !dep && s.tab === "main",
      showCams: s.cams !== null,
      showDep: dep && s.tab === "main",
      showList: s.places !== null,
      showHistory: s.tab === "history",
      registre: SITE_INDEX && s.tab === "main",
      ...(dep ? this.depVals() : this.communeVals(openCamera, hrefOf)),
      ...this.historyVals(openCamera, hrefOf),
    };
  }

  communeVals(
    openCamera: (id: string, at: Position | undefined) => (e: { preventDefault(): void }) => void,
    hrefOf: (change: Record<string, string | null>) => string,
  ) {
    const s = this.state;
    const cams = s.cams;
    const noCams = () => blank(cams === undefined);
    const todoRows = cams?.todo.rows ?? [];
    const parts = owners(s.tile, cams?.owners);
    const counted = !!(cams?.owners || s.tile);
    const total = parts.reduce((a, p) => a + p.n, 0);
    const shown = parts.filter((p) => p.n > 0);
    // The build's five operators, their towns written out; of cameras all added since, the names
    // they were given (the filters know the build's cameras alone: no link).
    const is = this.standing();
    const ops = is === "new" ? (cams?.operators ?? []) : is === "none" ? [] : readOps(s.tile ?? {});
    const kinds = kindTiles(cams?.counts ?? {}, cams?.total ?? 0, s.kind);
    const rows = cams ? [...cams.rows, ...s.extra] : [];
    const matched = cams?.matched ?? 0;
    const kindWords = (k: string | null, n: number) =>
      k === null
        ? t(n === 1 ? "go.commune.list_one" : "go.commune.list_all")
        : t(n === 1 ? `go.commune.kind.${k}` : `go.commune.kinds.${k}`);
    return {
      todo: {
        total: cams ? int(cams.todo.total) : noCams(),
        some: todoRows.length > 0,
        none: todoRows.length === 0,
        empty: t(cams ? "go.commune.todo_none" : "go.commune.loading"),
        rows: todoRows.map((r) => ({
          kind: r.kind,
          kindWord: t(`go.commune.kind_cap.${r.kind}`),
          nb: r.task === "complete" ? `${r.surveyed.n} / ${r.surveyed.of}` : "",
          points: int(r.points),
          task: t(`go.commune.task.${r.task}`),
          href: hrefOf({ cam: r.camera }),
          open: openCamera(r.camera, r.position),
        })),
      },
      who: {
        label: counted
          ? t("go.commune.who_label", {
              list: shown.map((p) => t(`go.commune.who_aria.${p.key}`, { n: int(p.n) })).join(", "),
            })
          : blank(!s.tileLate),
        bar:
          total > 0
            ? shown.map((p) => ({
                cls: p.cls,
                flex: `flex:${p.n}`,
                title: `${t(`go.commune.owner.${p.key}`)} : ${int(p.n)}`,
              }))
            : [],
        parts: parts.map((p) => ({
          sq: `sq ${p.cls}`,
          words: t(`go.commune.owner.${p.key}`),
          n: counted ? int(p.n) : blank(!s.tileLate),
        })),
      },
      ops: {
        some: ops.length > 0,
        none: ops.length === 0,
        // The tiles keep the five main operators: the filters' operator search finds the others.
        more: is === "built" && ops.length >= 5,
        moreHref: hrefOf({ filtres: "" }),
        pickMore: (e: { preventDefault(): void }) => {
          e.preventDefault();
          void this.props.ctx.go({ filtres: "" });
        },
        rows: ops.map(([name, n]) => ({
          name,
          plain: is === "new" ? name : null,
          n: int(n),
          href: is === "new" ? null : hrefOf({ filtres: "", op: name }),
          pick:
            is === "new"
              ? null
              : (e: { preventDefault(): void }) => {
                  e.preventDefault();
                  this.pickOperator(name);
                },
        })),
      },
      kinds: kinds.map((k) => ({
        kind: k.kind,
        n: cams ? int(k.n) : noCams(),
        on: k.on,
        cls: [k.kind === null ? "all" : "", k.on ? "on" : ""].filter(Boolean).join(" "),
        words: k.kind === null ? t("go.commune.kind.all") : t(`go.commune.kind.${k.kind}`),
        pick: () => this.setKind(k.kind),
      })),
      sorts: SORTS.map((v) => ({ value: v, words: t(`go.commune.sort.${v}`), on: s.sort === v })),
      pickSort: (e: { value: string }) => this.setSort(e.value as State["sort"]),
      list: {
        title: cams ? `${int(matched)} ${kindWords(s.kind, matched)}` : noCams(),
        some: rows.length > 0,
        none: rows.length === 0,
        empty: t(cams ? "go.commune.list_none" : "go.commune.loading"),
        rows: rows.map((r) => ({
          kind: r.kind,
          name: r.name,
          label: t("go.commune.camera_label", {
            name: r.name,
            rarity: r.rarity ? t(`go.commune.rarity.${r.rarity.step}`) : blank(false),
          }),
          dots: STEPS.map((_, i) => (i < lit(r.rarity?.step) ? "on" : "")),
          href: hrefOf({ cam: r.camera }),
          open: openCamera(r.camera, r.position),
        })),
        more: rows.length < matched,
        moreWords: t("go.commune.others", { n: int(matched - rows.length) }),
        next: (e: { preventDefault(): void }) => {
          e.preventDefault();
          void this.more();
        },
      },
    };
  }

  depVals() {
    const s = this.state;
    const key = s.depSort === "cameras" ? "cameras" : "per_1000";
    const list = this.rows().list.sort(
      ([a, x], [b, y]) => (y[key] ?? -1) - (x[key] ?? -1) || a.localeCompare(b),
    );
    const top = list.slice(0, s.depShown);
    const max = Math.max(1, ...top.map(([, c]) => c[key] ?? 0));
    for (const [insee] of top) void this.depBlason(insee);
    return {
      depSorts: DEP_SORTS.map((v) => ({
        value: v,
        words: t(`go.departement.sort.${v}`),
        on: s.depSort === v,
      })),
      pickDepSort: (e: { value: string }) =>
        this.setState({ depSort: e.value as State["depSort"], depShown: DEP_PAGE }),
      communes: {
        rows: top.map(([insee, c], i) => {
          const v = c[key];
          const shown =
            v === null || v === undefined ? blank(false) : key === "cameras" ? int(v) : dec1(v);
          return {
            rank: String(i + 1),
            name: shortPlace(c.name ?? insee),
            n: shown,
            bar: `width:${Math.round((100 * (v ?? 0)) / max)}%`,
            unit: t(`go.departement.row_unit.${key}`),
            blason: blasonVals(s.depBlasons[insee], 22, 28, c.name ?? undefined),
            href: this.props.ctx.href({ insee }),
            open: (e: { preventDefault(): void }) => {
              e.preventDefault();
              void this.props.ctx.go({ insee });
            },
          };
        }),
        more: list.length > top.length,
        moreWords: t("go.commune.others", { n: int(list.length - top.length) }),
        next: (e: { preventDefault(): void }) => {
          e.preventDefault();
          this.setState({ depShown: s.depShown + DEP_PAGE * 4 });
        },
      },
    };
  }

  historyVals(
    openCamera: (id: string, at: Position | undefined) => (e: { preventDefault(): void }) => void,
    hrefOf: (change: Record<string, string | null>) => string,
  ) {
    const s = this.state;
    const rows = (s.history ?? []).map((h) => ({
      day: h.day ? shortDay(h.day) : h.month ? shortMonth(h.month) : "",
      bits: historyBits(h, t).map((b) => {
        const cam = b.k === "cam" ? (h.camera ?? null) : null;
        return {
          text: b.text,
          isText: b.k === "text",
          isLabel: b.k === "label",
          isPrior: b.k === "prior",
          isAnon: b.k === "who" && !b.signed,
          isWho: b.k === "who" && b.signed && !b.pseudo,
          isLink: b.k === "cam" || (b.k === "who" && !!b.pseudo),
          href:
            b.k === "cam"
              ? hrefOf({ cam: b.camera })
              : b.k === "who" && b.pseudo
                ? hrefOf({ profil: b.pseudo })
                : undefined,
          open:
            b.k === "cam"
              ? openCamera(b.camera, cam?.position)
              : b.k === "who" && b.pseudo
                ? (e: { preventDefault(): void }) => {
                    e.preventDefault();
                    void this.props.ctx.go({ profil: b.pseudo as string });
                  }
                : undefined,
        };
      }),
    }));
    return {
      history: {
        some: rows.length > 0,
        none: rows.length === 0,
        empty:
          rows.length > 0 || s.history === null
            ? ""
            : t(s.history ? "go.commune.history.none" : "go.commune.loading"),
        rows,
        more: !!s.historyNext,
        next: (e: { preventDefault(): void }) => {
          e.preventDefault();
          void this.moreHistory();
        },
      },
    };
  }

  // --- actions --------------------------------------------------------------------------------

  /** An answer the open tab needs did not come. */
  failed(): boolean {
    const s = this.state;
    return s.tab === "history" ? s.history === null : s.places === null || s.cams === null;
  }

  /** The place's figures asked again (mount's). */
  readPlaces: () => void = () => {};

  /** Asks again for what did not come (« réessayer », the network or the tab back). */
  retry(): void {
    const s = this.state;
    if (s.places === null) {
      this.setState({ places: undefined });
      this.readPlaces();
    }
    if (s.cams === null) {
      this.setState({ cams: undefined });
      void this.loadCameras();
    }
    if (s.history === null) {
      this.setState({ history: undefined });
      void this.loadHistory();
    }
  }

  /** The tabs' keys (ARIA's pattern): the arrows, Home and End move and open. */
  tabKey(e: DcEvent, ids: { tab1: string; tab2: string }): void {
    const main = this.state.tab === "main";
    const to = { ArrowRight: !main, ArrowLeft: !main, Home: true, End: false }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    this.pick(to ? "main" : "history");
    document.getElementById(to ? ids.tab1 : ids.tab2)?.focus();
  }

  pick(tab: State["tab"]): void {
    if (tab === this.state.tab) return;
    this.setState({ tab });
    this.props.ctx.note({ onglet: tab === "history" ? "historique" : null });
    this.afterTab();
  }

  /** The tab's data and the map's legend and marks. */
  afterTab(): void {
    if (this.state.tab === "history" && this.state.history === undefined) void this.loadHistory();
    this.legend();
  }

  setKind(kind: string | null): void {
    if (kind === this.state.kind) return;
    this.setState({ kind, extra: [] });
    void this.loadCameras();
  }

  setSort(sort: State["sort"]): void {
    if (!SORTS.includes(sort) || sort === this.state.sort) return;
    this.setState({ sort, extra: [] });
    void this.loadCameras();
  }

  /** An operator's name: the filters, the map showing its cameras (their operator search; the
   * address follows them: `?op=`, read when a page opens at it). */
  pickOperator(name: string): void {
    const { ctx } = this.props;
    void ctx.go({ filtres: "" });
    filtersOf(ctx.map)?.setOperator(name);
  }

  query(extra: Record<string, string> = {}): string {
    const q = new URLSearchParams({
      [this.props.dep ? "dep" : "insee"]: this.props.code,
      ...extra,
    });
    return q.toString();
  }

  private seq = 0;
  private cameras(page: number): Promise<AreaCameras> {
    const extra: Record<string, string> = { sort: this.state.sort };
    if (page) extra.page = String(page);
    if (this.state.kind) extra.kind = this.state.kind;
    return this.props.ctx.call<AreaCameras>("GET", `/api/area/cameras?${this.query(extra)}`);
  }

  /** The list's first page; come back to (`again`), all those it showed, what it shows staying
   * until they are there. */
  async loadCameras(again = false): Promise<void> {
    const seq = ++this.seq;
    const { cams: had, extra } = this.state;
    const pages = again && had ? 1 + Math.ceil(extra.length / had.per_page) : 1;
    try {
      const [cams, ...rest] = await Promise.all(
        Array.from({ length: pages }, (_, page) => this.cameras(page)),
      );
      if (seq !== this.seq) return;
      // « les n autres » pressed meanwhile: its lines stay after those read again.
      const since = this.state.extra.slice(extra.length);
      this.setState(again ? { cams, extra: [...rest.flatMap((r) => r.rows), ...since] } : { cams });
      this.legend(); // its class, or that it has none yet
    } catch {
      if (seq === this.seq && !(again && had)) this.setState({ cams: null });
    }
  }

  async more(): Promise<void> {
    const cams = this.state.cams;
    if (!cams) return;
    const seq = this.seq;
    try {
      const next = await this.cameras(
        Math.ceil((cams.rows.length + this.state.extra.length) / cams.per_page),
      );
      if (seq === this.seq) this.setState({ extra: [...this.state.extra, ...next.rows] });
    } catch {
      /* the link stays: a second tap asks again */
    }
  }

  /** Its first page; come back to, as many lines as it showed. */
  async loadHistory(): Promise<void> {
    const had = this.state.history;
    const shown = () => this.state.history?.length ?? 0;
    const history: HistoryEntry[] = [];
    let next: string | null = null;
    try {
      do {
        const h: AreaHistory = await this.props.ctx.call<AreaHistory>(
          "GET",
          `/api/area/history?${this.query(next ? { before: next } : {})}`,
        );
        history.push(...h.history);
        next = h.next;
      } while (next && history.length < shown());
      this.setState({ history, historyNext: next });
    } catch {
      if (!had) this.setState({ history: null, historyNext: null });
    }
    this.legend();
  }

  async moreHistory(): Promise<void> {
    const before = this.state.historyNext;
    if (!before) return;
    try {
      const h = await this.props.ctx.call<AreaHistory>(
        "GET",
        `/api/area/history?${this.query({ before })}`,
      );
      this.setState({
        history: [...(this.state.history ?? []), ...h.history],
        historyNext: h.next,
      });
    } catch {
      /* kept: a second tap asks again */
    }
    this.legend();
  }

  async depBlason(insee: string): Promise<void> {
    if (insee in this.state.depBlasons) return;
    this.state.depBlasons[insee] = undefined;
    const src = await blason(insee);
    this.setState({ depBlasons: { ...this.state.depBlasons, [insee]: src } });
  }

  /** The legend box: « rues filmées » (the map's colours and this area's class), or « derniers
   * changements » on the history tab, whose cameras the map marks. */
  legend(): void {
    legendFor(this);
  }

  /** The map shows the streets' colours (true) or the communes'. */
  streets = false;
  setStreets(on: boolean): void {
    if (on === this.streets) return;
    this.streets = on;
    this.legend();
  }
}

// --- the legend box ------------------------------------------------------------------------

type LegendProps = { view: AreaView };
class LegendView extends View<LegendProps, { n: number }> {
  renderVals() {
    const v = this.props.view;
    const { ctx } = v.props;
    const history = v.state.tab === "history";
    const breaks = ctx.meta.area_classes ?? [];
    const tile = v.state.tile;
    const note = (a: AreaTile | null) =>
      areaNote(a, t, isDep(a) ? "both" : "share", false, v.countOf(a ? String(a.c) : null));
    const over = v.streets && !onCamera() ? null : overSaid(note);
    const { far, colours } = coloursOf(ctx.map);
    return {
      history,
      areas: !history,
      streets: v.streets,
      communes: !v.streets && colours === "there",
      coming: !v.streets && colours === "coming",
      inside: !v.streets && !v.props.dep,
      beyond: isBeyond(),
      alone: streetlessSaid(),
      levels: streetLevels(),
      classes: classLabels(breaks, t, far),
      chosen: !v.props.dep,
      ownCls: over ? "off" : "",
      over,
      depHint: v.props.dep && !v.streets,
      name: v.name(),
      range: note(tile)?.range ?? blank(!v.state.tileLate),
      t: {
        street: t("go.commune.legend.street"),
        beyond: t("go.legende.beyond"),
        alone: t("go.legende.alone"),
        coming: t("loading.said.map"),
        added: t("go.commune.legend.added"),
        changed: t("go.commune.legend.changed"),
        info: t("go.commune.legend.info_label"),
        infoText: t("go.commune.legend.info"),
        depHint: t(
          `go.departement.legend_hint_${this.props.view.rows().arrondissements ? "arrondissements" : "communes"}${isTouch() ? "_touch" : ""}`,
        ),
      },
    };
  }
}

const legends = new WeakMap<AreaView, { body: HTMLElement; m: ReturnType<typeof mountDc> }>();
function legendFor(view: AreaView): void {
  const { ctx } = view.props;
  const history = view.state.tab === "history";
  const area = {
    tile: view.props.dep ? null : view.state.tile,
    arrondissements: view.rows().arrondissements,
    countOf: (a: string, publicOnly: boolean) => view.countOf(a, publicOnly),
  };
  if (!history && legendUnderFilters(ctx.map, () => ctx.legend(""), area)) {
    legends.get(view)?.m.unmount();
    legends.delete(view);
    showMarks(ctx.map, []);
    return;
  }
  const body = ctx.legend(
    t(history ? "go.commune.legend.history_title" : "go.commune.legend.title"),
  );
  let l = legends.get(view);
  if (!l || l.body !== body) {
    l?.m.unmount();
    body.replaceChildren();
    l = { body, m: mountDc(body, LegendView, { view }, legendTemplate) };
    legends.set(view, l);
  } else l.m.update();
  showMarks(ctx.map, history ? marks(view.state.history ?? []) : []);
}

/** Every sticker slot of the panel drawn for its kind (once per kind). */
function drawStickers(root: Element): void {
  for (const slot of root.querySelectorAll<HTMLElement>("[data-sticker]")) {
    const kind = slot.dataset.sticker ?? "";
    if (!kind || slot.dataset.drawn === kind) continue;
    slot.replaceChildren(
      stickerSvg(kind as Parameters<typeof stickerSvg>[0], {
        size: Number(slot.dataset.size) || 30,
        framed: "framed" in slot.dataset,
      }),
    );
    slot.dataset.drawn = kind;
  }
}

/** After this long without the area's tile, what it says is « inconnu » (it still comes after). */
const TILE_WAIT = 12_000;

// --- the route -----------------------------------------------------------------------------

export function mount(host: HTMLElement, params: Params, ctx: Ctx): Mounted {
  const dep = params.dep !== undefined && params.insee === undefined;
  const code = (dep ? params.dep : params.insee) ?? "";
  if (dep) hitOnce("dep", code); // a département, never a commune
  // With the index, the register's blocks in their slot, drawn again when the count read changes
  // (the tile in); never asked without it (index-flag.ts: no file asked).
  let shown: AreaView | null = null;
  let framed: [number, number, number, number] | null = null;
  const registre = (root: Element) => {
    const slot = root.querySelector<HTMLElement>("[data-go='area.registre']");
    if (!SITE_INDEX || !slot || !shown) return;
    const tile = shown.state.tile;
    const key = `${tile?.n ?? ""}:${tile?.n_pub ?? ""}`;
    if (slot.dataset.filled === key) return;
    slot.dataset.filled = key;
    void fillRegistre(slot, {
      code,
      departement: dep,
      depCode: dep ? code : depOf(parentCommune(code)),
      name: shown.name(),
      n: tile ? Number(tile.n ?? 0) : null,
      nPub: tile ? Number(tile.n_pub ?? 0) : null,
      onAdd: addInside(ctx.map, () => void ctx.go({}), framed),
    });
  };
  // « garder hors ligne », once the commune's frame and weight are known.
  const garder = () => {
    const slot = host.querySelector<HTMLElement>("[data-go='commune.keep']");
    const kb = shown?.own()?.kept_kb;
    if (dep || !slot || !shown || !framed || !kb) return;
    const of = { insee: code, name: shown.name(), dep: depOf(parentCommune(code)) };
    keepIn(slot, { ...of, frame: framed, bytes: kb * 1000 });
  };
  // Come back to by Back: what it showed is drawn at once, then read again.
  const kept = keeper<Shown>(host, `territoire ${dep ? "dep" : "insee"} ${code}`);
  const m = mountDc(host, AreaView, { ctx, code, dep, back: kept.back }, template, {
    afterRender: (root: Element) => {
      drawStickers(root);
      registre(root);
      garder();
    },
  });
  const view = m.view;
  shown = view;
  const offs: (() => void)[] = [];
  if (params.onglet === "historique") view.setState({ tab: "history" });

  // The legend before anything else; the box given back empty, the bare map's legend takes it
  // again (go/filtres/legende.ts).
  ctx.legend(null).replaceChildren();
  view.legend();
  // The streets' colours take over from the communes' as the map comes close.
  const switched = () => view.setStreets(!communesDrawn());
  switched();
  offs.push(onHandover(switched));
  offs.push(() => {
    legends.get(view)?.m.unmount();
    forgetOpened();
    clearMarks(ctx.map);
    ctx.legend(null).replaceChildren();
  });
  offs.push(onHover(() => legends.get(view)?.m.update()));
  offs.push(onBeyond(() => legends.get(view)?.m.update()));
  offs.push(onFrance(() => legends.get(view)?.m.update()));
  offs.push(onStreetless(() => legends.get(view)?.m.update()));
  offs.push(ctx.onEstimate(() => view.setState({ est: ctx.estimate() })));

  // The panel's frame: its name, its breadcrumb.
  const crumbs = (name: string, depName: string | null, depCode: string | null) => {
    const list: Crumb[] = [{ label: t("go.commune.crumb_map"), to: {} }];
    const steps = placeSteps({ code, name, dep: depCode, depName, cityName: view.cityName() });
    // The last step is this panel: no link.
    steps.forEach((s, i) => {
      const to: Lead = s.dep ? { dep: s.dep } : { insee: s.insee ?? null };
      list.push(i < steps.length - 1 ? { label: s.label, to } : { label: s.label });
    });
    ctx.host.crumbs(list);
    ctx.host.label(t("go.commune.panel_label", { name }));
  };

  // The data: the places file, the coat of arms, the API; the map: outline, framing, the tile.
  const depCode = dep ? code : depOf(parentCommune(code));
  // What comes back once the panel is gone changes nothing: the next one has the map, the panel's
  // frame and the legend (the screen itself is up at once, so that its end is known).
  let gone = false;
  offs.push(() => {
    gone = true;
  });
  const late = window.setTimeout(() => view.setState({ tileLate: true }), TILE_WAIT);
  offs.push(() => window.clearTimeout(late));
  const opened = firstLoading();
  const from = ctx.map.getCenter();
  let onMap = false;
  // Read late (« réessayer », the network back), the area is outlined, and framed unless the map
  // was taken elsewhere meanwhile.
  const toMap = async (again = false) => {
    const idx = await areasOf(depCode);
    if (gone || missing || onMap || !idx) return;
    onMap = true;
    const units = unitsOf(idx, code);
    framed = boundsOf(idx, code);
    garder();
    const off = outline(ctx.map, units, dep, framed);
    offs.push(() => leaveOutline(off));
    if (framed) {
      const still =
        ctx.arrival !== "opened" ||
        (again && (ctx.map.isMoving() || !!ctx.map.getCenter().distanceTo(from)));
      offs.push(framing(ctx.map, framed, ctx.freePadding, opened, still));
    }
    offs.push(
      whenTile(
        ctx.map,
        () => tileOf(ctx.map, code, units, dep, view.name()),
        (tile) => {
          view.setState({ tile });
          // The tile names it too, when its places file did not come.
          const depName = view.state.places?.departement?.name ?? tile.dn;
          crumbs(view.name(), depName ? String(depName) : null, depCode);
          view.legend();
        },
      ),
    );
  };
  crumbs(view.name(), null, depCode);
  let missing: Mounted | null = null;
  const named = (places: PlacesFile | null) => {
    if (gone || missing) return;
    view.setState({ places });
    crumbs(view.name(), places?.departement?.name ?? null, depCode);
    view.legend();
  };
  const read = (again: boolean) => {
    const file = place(depCode);
    void file.then(named);
    void toMap(again);
    void Promise.all([file, areasOf(depCode)]).then(([places, idx]) => {
      if (gone || missing) return;
      // Neither the map nor the places file has the code: « introuvable », and overseas, which has
      // no places file, says so. Neither one read (offline) says nothing: the panel stays.
      const known = dep ? places?.departement : places?.communes[code];
      if ((places || idx) && !known && !unitsOf(idx ?? {}, code).length) {
        // Nothing of the area's stays, its legend neither: « 99999 · … » stood on the map.
        for (const off of offs.splice(0)) off();
        m.unmount();
        ctx.host.crumbs([{ label: t("go.commune.crumb_map"), to: {} }]);
        missing = mountMissing(host, ctx, /^9[78]/.test(code) ? "overseas" : "commune");
      }
    });
  };
  read(false);
  view.readPlaces = () => read(true);
  // The network or the tab back: what did not come is asked again.
  const back = () => {
    if (!gone && !missing && !document.hidden && view.failed()) view.retry();
  };
  window.addEventListener("online", back);
  document.addEventListener("visibilitychange", back);
  offs.push(() => {
    window.removeEventListener("online", back);
    document.removeEventListener("visibilitychange", back);
  });
  void blason(code).then((src) => view.setState({ blason: src }));
  // A département's too: its count and its communes' are the API's, as each commune's own panel
  // (Paris was 5,653 in one panel and 5,655 in the other).
  void view.loadCameras(kept.back !== null);
  view.afterTab();
  if (kept.back) {
    if (view.state.tab === "history" && view.state.history) void view.loadHistory();
    requestAnimationFrame(() => {
      if (gone) return;
      kept.scroll();
      kept.refocus(true);
    });
  }

  return {
    update(p: Params) {
      if (!missing) view.pick(p.onglet === "historique" ? "history" : "main");
    },
    unmount() {
      for (const off of offs) off();
      kept.leave(view.shown());
      (missing ?? m).unmount();
    },
  };
}
