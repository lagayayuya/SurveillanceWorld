// The team's page (boards V-Suivi-*): « à trancher », « changements », and for an administrator
// « comptes » and « réglages ». A list on the left holds no button of its own; a row chosen opens
// its sheet on the right, with the real map and the field it is about (carte.ts), and every
// gesture is there. ‹ › and the arrow keys go from row to row without leaving the sheet, past the
// end of a page too. On one column (a phone) the sheet takes the list's place, « ← à trancher »
// and the browser's Back return to it where it was.
// Nothing is changed before the API says so: a gesture that takes something away first says what
// it will do and waits; after each one, what it touched is read again. An answer that comes for a
// row left since is dropped. The markup is the boards' (frame.html, parts.html), what a sheet
// holds is built in sheets.ts; this module holds the state, reads and runs.
import { has, t } from "../../i18n";
import { ApiError, call } from "../../participate/api";
import { Cancelled, proofOf, withReauth } from "../../review/auth";
import { canUseKeys, Held, KeyError, type KeyOptions, makeKey } from "../../review/passkey";
import { mode } from "../../theme";
import { LOGO, nameParts } from "../brand.ts";
import { type DcEvent, type Mounted, mount, parse, parseParts, type Vals, View } from "../dc.ts";
import { int } from "../numbers.ts";
import { stickerSvg } from "../stickers.ts";
import type * as A from "./api.ts";
import { type Scene, SheetMap } from "./carte.ts";
import frame from "./frame.html?raw";
import {
  errorWord,
  gestureLine,
  lineHref,
  linesHref,
  made,
  REST,
  type Rest,
  resting,
  unanswered,
} from "./gestes.ts";
import parts from "./parts.html?raw";
import type { Act, Sheet } from "./sheets.ts";
import * as Sheets from "./sheets.ts";
import statsPart from "./stats.html?raw";
import { PERIODS, type Period, type Screen, statsVals, type Tip } from "./stats.ts";
import * as W from "./words.ts";

export type SuiviProps = {
  who: { pseudonym: string; role: A.Role };
  /** The build has the index: the register's reports as a fifth tab. */
  index: boolean;
  /** The register's tab, drawn into `host` (its punk container) by its own module. */
  mountRegistre: (host: HTMLElement) => void;
  /** Signed out, or the session ended (401). */
  signedOut: (ended: boolean) => void;
  logout: () => Promise<void>;
};

type AccountsId = "active" | "others";
const ACCOUNTS: AccountsId[] = ["active", "others"];
type PartId = "new" | "seen";
type Part = {
  entries: A.Entry[];
  total: number;
  gestures: number;
  next: string | null;
  mark: string;
  busy: boolean;
};
type Filters = { quoi: string; ou: string; qui: string };
/** What a sheet's request gave: its data, or why not. */
type Loaded = { key: string; sheet: Sheet | null; why: string; stale: boolean };
/** `other`: a second press beside it (a deletion's reason, the one not said). */
type Way = {
  word: string;
  href?: string;
  run?: () => void;
  other?: { word: string; run: () => void };
};
type S = {
  tab: W.Tab;
  summary: A.Summary | null;
  items: A.Item[] | null;
  parts: Record<PartId, Part> | null;
  /** Lines opened since the list was read: dimmed where they are, moved at the next reading. */
  looked: string[];
  filters: Filters;
  areas: A.Areas | null;
  accounts: ({ q: string } & A.Accounts) | null;
  settings: A.Settings | null;
  /** « statistiques »: the figures read (of `period`, or of the one left while it is read),
   * the period chosen, the table in place of the charts, the bar pointed at, their width. */
  stats: Screen | null;
  period: Period;
  table: boolean;
  tip: Tip;
  width: number;
  /** Her access keys and last entries; null: an API before them. `name`: the one being added. */
  keys: A.Keys | null;
  name: string | null;
  /** The row chosen, in the tab that is open. */
  sel: string | null;
  sheet: Loaded | null;
  account: A.Account | null;
  /** One column: the sheet is over the list. */
  open: boolean;
  panel: "limit" | "role" | null;
  limit: string | null;
  armed: { id: string; say: string; run: () => void } | null;
  /** Why the tab's list did not come. */
  failed: string;
  said: string;
  sayErr: boolean;
  /** Beside what is said: where the gesture is undone, or the line read again. */
  way: Way | null;
  /** Said of a gesture: it stays until another row, another tab or the next one. */
  stays: boolean;
  live: string;
  /** The gesture sent, its answer awaited: one at a time. */
  going: { id: string; sel: string | null; what: string } | null;
  /** The file being taken away, apart: it stops no gesture, another file only. */
  taking: { file: string; what: string } | null;
  /** The line of « à trancher » just decided, until the list is read again: its buttons rest. */
  decided: string | null;
};

const VUE: Record<W.Tab, string> = {
  watch: "a-trancher",
  changes: "changements",
  accounts: "comptes",
  stats: "statistiques",
  settings: "reglages",
  registre: "registre",
};
/** Addresses of the page before (2026-12-26): in links already sent. */
const OLD: Record<string, W.Tab> = { "a-regarder": "watch", journal: "changes" };
const WHATS = ["all", "adds", "edits", "removals", "team"];
/** One column (suivi.css's same query). */
const ONE = "(max-width: 899px), (pointer: coarse) and (max-height: 500px)";
const oneColumn = () => window.matchMedia(ONE).matches;
/** An answer waited for no longer than this: then the page says so and offers to try again. */
const PATIENCE = 20_000;
/** A whole file: tens of megabytes on a slow line. */
const EXPORT_PATIENCE = 300_000;
const patience = () => AbortSignal.timeout(PATIENCE);
/** A sheet read in advance is good for this long. */
const FRESH = 60_000;
const enc = encodeURIComponent;
const get = <T>(path: string): Promise<T> =>
  call<T>("GET", `/api/review/suivi/${path}`, undefined, AbortSignal.timeout(PATIENCE));

const ended = (e: unknown): boolean => e instanceof ApiError && e.status === 401;

/** The tab the address asks (?vue=), among those the role opens. */
export function tabFromUrl(tabs: W.Tab[], search = window.location.search): W.Tab {
  const v = new URLSearchParams(search).get("vue") ?? "";
  const hit = OLD[v] ?? (Object.keys(VUE) as W.Tab[]).find((k) => VUE[k] === v);
  return hit && tabs.includes(hit) ? hit : "watch";
}
const filtersFromUrl = (): Filters => {
  const q = new URLSearchParams(window.location.search);
  const quoi = q.get("quoi") ?? "all";
  return {
    quoi: WHATS.includes(quoi) ? quoi : "all",
    ou: q.get("ou") ?? "",
    qui: q.get("qui") ?? "",
  };
};

/** The page's address for this state: the tab, its filters, the row open. */
function address(s: Pick<S, "tab" | "filters" | "sel" | "open">): string {
  const q = new URLSearchParams();
  if (s.tab !== "watch") q.set("vue", VUE[s.tab]);
  if (s.tab === "changes")
    for (const [k, v] of Object.entries(s.filters)) if (v && v !== "all") q.set(k, v);
  if (s.sel && (s.open || !oneColumn())) q.set(s.tab === "accounts" ? "compte" : "ligne", s.sel);
  const query = q.toString();
  return `${window.location.pathname}${query ? `?${query}` : ""}`;
}

/** « le Rhône » (dep.art.69) as a filter names it: « Rhône ». */
const departement = (code: string): string =>
  has(`dep.art.${code}`) ? t(`dep.art.${code}`).replace(/^(le |la |les |l’|l')/i, "") : code;

class Suivi extends View<SuiviProps, S> {
  map = new SheetMap();
  root: HTMLElement | null = null;
  tabs: W.Tab[];
  /** What takes the focus after the next render. */
  focusNext: string | null = null;
  /** Counted: the last reading asked counts, an older answer changes nothing. */
  reads = 0;
  opens = 0;
  searchTimer = 0;
  sayTimer = 0;
  restTimer = 0;
  /** Sheets read, by key; the next row's in advance. */
  cache = new Map<string, { at: number; got: Promise<unknown> }>();
  /** The list's scroll, kept while a phone shows a sheet. */
  scroll = 0;
  drawn: Scene | null | undefined;
  /** The row last brought in sight. */
  seen: string | null = null;
  /** The row whose buttons rest after a gesture (gestes.ts). */
  rest: Rest = null;
  /** The way back beside what is said (SAY): it opens under the finger too. */
  wayRest: Rest = null;
  /** A gesture was answered, and what it touched is being read again. */
  acting = false;
  quietTimer = 0;
  /** Until when a press beside the buttons is taken for the second of a double one. */
  calm = 0;
  /** The sheet last shown from its top. */
  top: string | undefined;

  constructor(props: SuiviProps) {
    super(props);
    this.tabs = W.tabsFor(props.who.role, props.index);
    this.state = {
      tab: tabFromUrl(this.tabs),
      summary: null,
      items: null,
      parts: null,
      looked: [],
      filters: filtersFromUrl(),
      areas: null,
      accounts: null,
      settings: null,
      stats: null,
      period: "30d",
      table: false,
      tip: null,
      width: 858,
      keys: null,
      name: null,
      sel: null,
      sheet: null,
      account: null,
      open: false,
      panel: null,
      limit: null,
      armed: null,
      failed: "",
      said: "",
      sayErr: false,
      way: null,
      stays: false,
      live: "",
      going: null,
      taking: null,
      decided: null,
    };
  }

  get admin(): boolean {
    return this.props.who.role === "admin";
  }
  get context(): Sheets.Context {
    return { today: this.state.summary?.day ?? "", admin: this.admin };
  }

  componentDidMount(): void {
    window.addEventListener("popstate", this.onPop);
    window.addEventListener("resize", this.onResize);
    document.addEventListener("keydown", this.onKey);
    document.addEventListener("click", this.onLink);
    document.addEventListener("mousedown", this.onDown);
    this.reserved();
    void this.enter();
  }
  componentWillUnmount(): void {
    window.removeEventListener("popstate", this.onPop);
    window.removeEventListener("resize", this.onResize);
    document.removeEventListener("keydown", this.onKey);
    document.removeEventListener("click", this.onLink);
    document.removeEventListener("mousedown", this.onDown);
    window.clearTimeout(this.searchTimer);
    window.clearTimeout(this.sayTimer);
    window.clearTimeout(this.restTimer);
    window.clearTimeout(this.quietTimer);
  }

  /** « comptes », « statistiques » or « réglages » asked by a reviewer: said, and taken off the address. */
  reserved(): void {
    const vue = new URLSearchParams(window.location.search).get("vue");
    const what = (["accounts", "stats", "settings"] as const).find((k) => VUE[k] === vue);
    if (!what || this.admin) return;
    history.replaceState(null, "", window.location.pathname);
    this.say(t("go.suivi.reserved", { what: t(`go.suivi.tab.${what}`) }), true);
  }

  onPop = (): void => this.follow();
  /** The view the address names; `focus`: what takes it there. */
  follow(focus?: string): void {
    const tab = tabFromUrl(this.tabs);
    const filters = filtersFromUrl();
    const same =
      tab === this.state.tab && JSON.stringify(filters) === JSON.stringify(this.state.filters);
    if (!same) {
      this.setState({ tab, filters, ...this.closed(), ...this.emptied(tab), ...this.leave() });
      void this.enter(focus);
      return;
    }
    const key = this.asked();
    if (key) void this.choose(key, { address: false, focus });
    else this.backToList();
  }

  /** The row the address names. */
  asked(): string | null {
    const q = new URLSearchParams(window.location.search);
    return this.state.tab === "accounts" ? q.get("compte") : q.get("ligne");
  }
  closed(): Partial<S> {
    return {
      sel: null,
      sheet: null,
      account: null,
      open: false,
      panel: null,
      limit: null,
      armed: null,
      failed: "",
    };
  }
  /** What the tab about to be shown forgets: its list is read again. */
  emptied(tab: W.Tab): Partial<S> {
    this.scroll = 0;
    if (tab === "watch") return { items: null };
    if (tab === "changes") return { parts: null, looked: [] };
    if (tab === "accounts") return { accounts: null };
    if (tab === "stats") return { stats: null, tip: null };
    return tab === "settings" ? { settings: null, keys: null, name: null } : {};
  }

  // --- reading ---------------------------------------------------------------------------------

  /** The tab's list and the header, then its first row (or the address's) open beside it. */
  async enter(focus?: string): Promise<void> {
    const ask = ++this.reads;
    const key = this.asked();
    // The address's row need not wait for its list.
    if (key && this.state.tab !== "accounts") void this.choose(key, { address: false, focus });
    await this.read(ask);
    if (ask !== this.reads || this.state.sel) return;
    // Opened by the page, not by her: what it has just said stays (« réservé… »).
    const itself = { address: false, keep: true };
    if (key) return void this.choose(key, itself);
    const first = this.keys()[0];
    if (first && !oneColumn()) void this.choose(first, itself);
  }

  async read(ask = ++this.reads): Promise<void> {
    const tab = this.state.tab;
    const summary = get<A.Summary>("summary").then(
      (summary) => ask === this.reads && this.setState({ summary }),
      (e) => ended(e) && this.props.signedOut(true),
    );
    try {
      const got = await this.readTab(tab);
      // Its days are counted from the header's.
      await summary;
      if (ask === this.reads) this.setState({ ...got, failed: "" });
    } catch (e) {
      if (ended(e)) return this.props.signedOut(true);
      if (ask !== this.reads) return;
      // Another period's figures are never left under the one asked: the error instead.
      const other = tab === "stats" && this.state.stats?.period !== this.state.period;
      this.setState({ failed: errorWord(e), ...(other ? { stats: null, tip: null } : {}) });
    }
  }

  async readTab(tab: W.Tab): Promise<Partial<S>> {
    if (tab === "stats") {
      const path = `/api/review/stats?period=${this.state.period}`;
      return { stats: await call<Screen>("GET", path, undefined, patience()) };
    }
    if (tab === "watch") return { items: (await get<{ items: A.Item[] }>("watch")).items };
    if (tab === "changes") {
      if (!this.state.areas)
        void get<A.Areas>("areas").then(
          (areas) => this.setState({ areas }),
          () => {},
        );
      const [fresh, seen] = await Promise.all([this.page("new", null), this.page("seen", null)]);
      const part = (p: A.ChangesPage): Part => ({ ...p, busy: false });
      return { parts: { new: part(fresh), seen: part(seen) }, looked: [] };
    }
    if (tab === "accounts") {
      const q = this.state.accounts?.q ?? "";
      return { accounts: { q, ...(await get<A.Accounts>(`accounts?q=${enc(q)}`)) } };
    }
    if (tab === "settings") {
      const keys = call<A.Keys>("GET", "/api/review/keys").catch((e) => {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      });
      const [settings, mine] = await Promise.all([get<A.Settings>("settings"), keys]);
      return { settings, keys: mine };
    }
    return {};
  }

  page(part: PartId, cursor: string | null): Promise<A.ChangesPage> {
    const { quoi, ou, qui } = this.state.filters;
    const q = new URLSearchParams({ what: quoi, part });
    if (ou) q.set("area", ou);
    if (qui) q.set("account", qui);
    if (cursor) q.set("cursor", cursor);
    return get<A.ChangesPage>(`changes?${q}`);
  }

  retry = (): void => {
    this.setState({ failed: "", ...this.hush() });
    void this.enter();
  };

  /** The next page of a part of « changements », at its end. */
  async more(id: PartId): Promise<void> {
    const parts = this.state.parts;
    const p = parts?.[id];
    if (!parts || !p?.next || p.busy) return;
    const put = (change: Partial<Part>) => {
      const now = this.state.parts;
      if (now?.[id].entries === p.entries)
        this.setState({ parts: { ...now, [id]: { ...now[id], ...change } } });
    };
    put({ busy: true });
    try {
      const page = await this.page(id, p.next);
      const known = new Set(p.entries.map((e) => e.key));
      put({
        entries: [...p.entries, ...page.entries.filter((e) => !known.has(e.key))],
        next: page.next,
        busy: false,
      });
    } catch (e) {
      put({ busy: false });
      this.fail(e);
    }
  }
  /** The next page of a part of « comptes », at its end. */
  async moreAccounts(id: AccountsId): Promise<void> {
    const list = this.state.accounts;
    if (!list?.[id].left) return;
    const from = { active: "offset", others: "others" }[id];
    try {
      const next = await get<A.Accounts>(
        `accounts?q=${enc(list.q)}&${from}=${list[id].accounts.length}`,
      );
      if (this.state.accounts !== list) return;
      const known = new Set(this.keys());
      const rows = next[id].accounts.filter((a) => !known.has(a.id));
      const part = { ...next[id], accounts: [...list[id].accounts, ...rows] };
      this.setState({ accounts: { ...list, [id]: part } });
    } catch (e) {
      this.fail(e);
    }
  }

  // --- the row chosen --------------------------------------------------------------------------

  accountRows(): A.Account[] {
    const list = this.state.accounts;
    return list ? [...list.active.accounts, ...list.others.accounts] : [];
  }
  /** The rows of the open tab, in the list's order. */
  keys(): string[] {
    const s = this.state;
    if (s.tab === "watch") return (s.items ?? []).map((i) => i.key);
    if (s.tab === "changes")
      return (["new", "seen"] as const).flatMap((p) =>
        (s.parts?.[p].entries ?? []).map((e) => e.key),
      );
    return s.tab === "accounts" ? this.accountRows().map((a) => a.id) : [];
  }
  entry(key: string): A.Entry | undefined {
    const p = this.state.parts;
    return [...(p?.new.entries ?? []), ...(p?.seen.entries ?? [])].find((e) => e.key === key);
  }

  /** A sheet's data, once: asked again after a gesture, or when it is old. */
  fetch(key: string): Promise<unknown> {
    const had = this.cache.get(key);
    if (had && Date.now() - had.at < FRESH) return had.got;
    const tab = this.state.tab;
    const got =
      tab === "watch"
        ? get<A.OpenItem>(`item?key=${enc(key)}`)
        : tab === "changes"
          ? get(`change?key=${enc(this.short(key))}`)
          : Promise.all([
              get<A.Account>(`account?id=${enc(key)}`),
              get<GeoJSON.FeatureCollection>(`map?account=${enc(key)}`),
            ]);
    this.cache.set(key, { at: Date.now(), got });
    got.catch(() => this.cache.get(key)?.got === got && this.cache.delete(key));
    return got;
  }
  /** A team's line is asked by the number of its first gesture. */
  short = (key: string): string => (/^t\d/.test(key) ? key.split("-")[0] : key);

  built(key: string, got: unknown, tab = this.state.tab): { sheet: Sheet; account?: A.Account } {
    const c = this.context;
    if (tab === "watch") return { sheet: Sheets.itemSheet(got as A.OpenItem, c) };
    if (tab === "changes") {
      const e = got as A.ChangeSheet | A.GestureSheet;
      const sheet = e.type === "team" ? Sheets.gestureSheet(e, c) : Sheets.changeSheet(e, c);
      return { sheet: { ...sheet, key } };
    }
    const [account, map] = got as [A.Account, GeoJSON.FeatureCollection | null];
    const dots = map?.features.map((f) => ({
      at: (f.geometry as GeoJSON.Point).coordinates as [number, number],
      state: this.dotOf(f.properties as { exists: boolean; changes: { status: string }[] }),
    }));
    return { sheet: this.accountSheet(account, dots ?? null), account };
  }
  dotOf = (p: { exists: boolean; changes: { status: string }[] }): "on" | "off" =>
    p.exists && p.changes.some((x) => x.status === "published") ? "on" : "off";
  accountSheet(a: A.Account, dots: Scene["dots"] | null): Sheet {
    const mine = Boolean(a.self || a.protected || a.pseudonym === this.props.who.pseudonym);
    return Sheets.accountSheet(a, dots, mine);
  }

  /** Open a row's sheet. `focus`: what takes it (the sheet's title when it covers the list). */
  async choose(
    key: string,
    how: { address?: boolean; focus?: string; tell?: boolean; keep?: boolean } = {},
  ): Promise<void> {
    const one = oneColumn();
    const was = this.state;
    const ask = ++this.opens;
    performance.mark("suivi:choose");
    if (one && !was.open) this.scroll = this.list?.scrollTop ?? 0;
    const row = was.tab === "accounts" ? this.accountRows().find((a) => a.id === key) : undefined;
    // An account's figures are on its row: only its map is waited for.
    const early = row ? this.accountSheet(row, null) : null;
    if (key !== was.sel || !was.sheet?.sheet) {
      this.map.clear();
      this.drawn = undefined;
    }
    const open = one ? true : was.open;
    this.focusNext = how.focus ?? (one && !was.open ? H2 : null);
    this.setState({
      sel: key,
      sheet: { key, sheet: early, why: "", stale: false },
      account: row ?? null,
      open,
      panel: null,
      limit: null,
      armed: null,
      // What the gesture before did, or why it did nothing, is still to be read.
      ...(how.keep || key === was.sel ? {} : this.leave()),
    });
    if (how.address !== false) {
      const url = address({ ...this.state, sel: key, open });
      // A phone's Back returns to the list; between two rows it does not go through each.
      if (one && !was.open) history.pushState({ suivi: "sheet" }, "", url);
      else history.replaceState(history.state, "", url);
    }
    await this.show(key, ask, how.tell);
    if (ask === this.opens) this.prepare(key);
  }

  /** The sheet of the row chosen, once it came; dropped if another was chosen since. */
  async show(key: string, ask = ++this.opens, tell = false): Promise<void> {
    try {
      const got = await this.fetch(key);
      // The days are told from the server's.
      if (!this.state.summary) await this.until(() => !!this.state.summary || !!this.state.failed);
      if (ask !== this.opens) return;
      const { sheet, account } = this.built(key, got);
      performance.mark("suivi:answer");
      this.setState({
        sheet: { key, sheet, why: "", stale: false },
        ...(account ? { account } : {}),
        ...(tell ? { live: this.telling(sheet) } : {}),
      });
      if (this.state.tab === "changes") void this.look(key, got as A.Entry);
    } catch (e) {
      if (ended(e)) return this.props.signedOut(true);
      if (ask !== this.opens) return;
      const code = e instanceof ApiError ? e.code : "";
      const gone = ["unknown_item", "unknown_change", "unknown_account"].includes(code);
      this.setState({ sheet: { key, sheet: null, why: errorWord(e), stale: gone } });
      if (gone && this.state.tab === "watch") void this.read();
    }
  }
  until(ready: () => boolean): Promise<void> {
    return new Promise((ok) => {
      const look = () => (ready() ? ok() : window.setTimeout(look, 30));
      look();
    });
  }
  telling(sheet: Sheet): string {
    const at = this.place();
    return at ? `${sheet.title}, ${at}` : sheet.title;
  }
  /** The next row's sheet read while this one is looked at. */
  prepare(key: string): void {
    if (this.state.tab === "accounts") return;
    const keys = this.keys();
    const next = keys[keys.indexOf(key) + 1];
    if (next) this.fetch(next).catch(() => {});
  }

  /** A line of « changements » opened is no longer new to this member. */
  async look(key: string, e: A.Entry): Promise<void> {
    const line = this.entry(key) ?? e;
    if (!line.new || this.state.looked.includes(key)) return;
    this.setState({ looked: [...this.state.looked, key] });
    const said =
      line.type === "team"
        ? { key: `t${line.seqs[line.seqs.length - 1]}`, number: 0 }
        : { key, number: line.number };
    try {
      this.freshen(await call("POST", "/api/review/suivi/seen", { lines: [said] }));
    } catch {
      // Not kept: it will be new again at the next visit, nothing is lost.
    }
  }
  freshen(news: A.Summary["new"]): void {
    if (this.state.summary) this.setState({ summary: { ...this.state.summary, new: news } });
  }
  allSeen = async (): Promise<void> => {
    const mark = this.state.parts?.new.mark;
    if (!mark) return;
    try {
      this.freshen(await call("POST", "/api/review/suivi/seen", { mark }));
      this.focusNext = SAY;
      this.say(t("go.suivi.done.seen"));
      await this.read();
    } catch (e) {
      this.fail(e);
    }
  };

  /** « ‹ », « › » and the arrow keys: the row before or after, the list's next page included. */
  async step(by: 1 | -1, focus?: "row" | "keep"): Promise<void> {
    const { sel, tab } = this.state;
    let keys = this.keys();
    const at = sel ? keys.indexOf(sel) : -1;
    if (at < 0) return keys[0] ? this.choose(keys[0]) : undefined;
    // At the end of what is new, its next page before what was seen.
    if (by === 1 && tab === "changes") {
      const p = this.state.parts;
      const fresh = p?.new.entries.length ?? 0;
      if (p?.new.next && at === fresh - 1) await this.more("new");
      else if (p?.seen.next && at === keys.length - 1) await this.more("seen");
    } else if (by === 1 && tab === "accounts") {
      const active = this.state.accounts?.active.accounts.length ?? 0;
      if (at === active - 1) await this.moreAccounts("active");
      else if (at === keys.length - 1) await this.moreAccounts("others");
    }
    if (this.state.sel !== sel) return;
    keys = this.keys();
    const next = keys[at + by];
    if (!next) return;
    await this.choose(next, { focus: focus === "row" ? rowOf(next) : undefined, tell: true });
  }

  /** « 2 / 186 »: the row's place among all there are, those not read yet too. */
  place(): string {
    const s = this.state;
    if (!s.sel) return "";
    if (s.tab === "watch") {
      const n = this.keys().indexOf(s.sel);
      return n < 0 ? "" : t("go.suivi.nav.at", { i: n + 1, n: s.items?.length ?? 0 });
    }
    const p = s.parts;
    if (s.tab !== "changes" || !p) return "";
    const total = (x: Part) => x.total + (s.filters.quoi === "team" ? 0 : x.gestures);
    const i = p.new.entries.findIndex((e) => e.key === s.sel);
    const j = p.seen.entries.findIndex((e) => e.key === s.sel);
    if (i < 0 && j < 0) return "";
    return t("go.suivi.nav.at", {
      i: int(i >= 0 ? i + 1 : total(p.new) + j + 1),
      n: int(total(p.new) + total(p.seen)),
    });
  }

  /** The list again, where it was, the focus on the row left. */
  backToList(): void {
    this.opens++;
    this.focusNext = this.state.sel ? rowOf(this.state.sel) : null;
    this.setState({ open: false, armed: null, panel: null, ...this.leave() });
    requestAnimationFrame(() => {
      if (this.list) this.list.scrollTop = this.scroll;
    });
  }
  back = (): void => {
    // The sheet has its own step in the history when it was opened from the list.
    if ((history.state as { suivi?: string } | null)?.suivi === "sheet") history.back();
    else {
      history.replaceState(null, "", address({ ...this.state, sel: null }));
      this.backToList();
    }
  };

  get list(): HTMLElement | null {
    return this.root?.querySelector<HTMLElement>('[data-go="suivi.list"]') ?? null;
  }

  onKey = (e: KeyboardEvent): void => {
    // Enter held on a button presses it again and again: a question would be confirmed unread.
    const held = e.repeat && (e.key === "Enter" || e.key === " ");
    if (held && e.target instanceof Element && e.target.closest("button, a")) e.preventDefault();
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const at = e.target instanceof Element ? e.target : null;
    if (
      at?.closest("input, select, textarea, [contenteditable], dialog, [data-go='suivi.registre']")
    )
      return;
    if (document.querySelector("dialog[open]")) return;
    if (this.state.tab !== "watch" && this.state.tab !== "changes") return;
    if (oneColumn() && !this.state.open) return;
    e.preventDefault();
    const inList = !!at?.closest('[data-go="suivi.list"]');
    void this.step(e.key === "ArrowRight" ? 1 : -1, inList ? "row" : "keep");
  };
  /** In the list, up and down go from row to row: its sheet beside it on a wide screen, the
   * focus alone on a phone, where a sheet would cover the list. */
  listKey = (e: DcEvent): void => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const from = e.target instanceof Element ? e.target.closest(".rw") : null;
    if (!from) return;
    e.preventDefault();
    if (!oneColumn() && from.getAttribute("aria-current")) {
      void this.step(e.key === "ArrowDown" ? 1 : -1, "row");
      return;
    }
    const rows = [...(this.list?.querySelectorAll<HTMLElement>(".rw") ?? [])];
    const next = rows[rows.indexOf(from as HTMLElement) + (e.key === "ArrowDown" ? 1 : -1)];
    next?.focus();
  };

  /** Beside the list, Escape gives the focus back to the row whose sheet it is. */
  toRow(from: EventTarget | null): void {
    const { sel } = this.state;
    if (!sel || !(from instanceof Element && from.closest('[data-go="suivi.sheet"]'))) return;
    this.root?.querySelector<HTMLElement>(rowOf(sel))?.focus();
  }

  /** A link to another view of this page: followed here, without loading it again. */
  onLink = (e: MouseEvent): void => {
    if (e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const a = e.target instanceof Element ? e.target.closest("a") : null;
    if (!a || !this.root?.contains(a)) return;
    const url = new URL(a.href);
    const soon = a.closest(SAY) ? this.wayIdle(e.detail) : this.idle(e.detail);
    const still = soon && a.closest(`${SAY}, [data-go="suivi.sheet"]`);
    if (!still && (url.origin !== location.origin || url.pathname !== "/revue")) return;
    e.preventDefault();
    if (still) return;
    history.pushState(null, "", `${location.pathname}${url.search}`);
    this.follow(H2);
  };

  // --- gestures --------------------------------------------------------------------------------

  fail(e: unknown): void {
    if (ended(e)) this.props.signedOut(true);
    else this.say(errorWord(e), true);
  }
  /** Said aloud and shown; a refusal stays, what went well goes after a while. `stays`: said of
   * a gesture, it is there until her next row, tab or gesture, with its way back (`way`). */
  say(text: string, error = false, way: S["way"] = null, stays = false): void {
    window.clearTimeout(this.sayTimer);
    // Emptied first: the same words said twice are said again.
    this.setState({ said: "", way: null, stays });
    queueMicrotask(() => this.setState({ said: text, sayErr: error, way }));
    if (way) this.wayRest = { key: SAY, until: performance.now() + REST };
    this.quiet();
    if (!error && !stays)
      this.sayTimer = window.setTimeout(() => this.setState({ said: "", way: null }), 9000);
  }
  /** What was said is left behind, unless it is of a gesture. */
  hush(): Partial<S> {
    return this.state.stays ? {} : { said: "", way: null };
  }
  /** Another row, another tab: a gesture's « gardé · pour le défaire » is left with its own; only
   * a gesture on its way is still said to be. */
  leave(): Partial<S> {
    const { going, taking } = this.state;
    if (going) return {};
    const said = taking ? t("go.suivi.going", { what: taking.what }) : "";
    return { said, sayErr: false, way: null, stays: !!taking };
  }

  /** A press that does nothing, and says nothing of it. */
  still(e?: DcEvent): boolean {
    return this.idle((e?.nativeEvent as MouseEvent | undefined)?.detail);
  }
  idle(clicks?: number): boolean {
    return resting(this.rest, this.state.sel, performance.now(), clicks);
  }
  /** « pour le défaire », « relire la ligne »: as long as the row that opened with it. */
  wayIdle(clicks?: number): boolean {
    return this.idle(clicks) || resting(this.wayRest, SAY, performance.now());
  }
  /** Nor does it take the focus from what has just opened, or is opening, wherever it falls: on
   * what rests, or on the bare page a button gone, or a longer sheet, leaves there. */
  onDown = (e: MouseEvent): void => {
    const at = e.target instanceof Element ? e.target : null;
    if (!at || at.closest("dialog")) return;
    if (this.state.tip && !at.closest(".pl9")) this.setState({ tip: null });
    const still = at.closest(".su [data-arm]")
      ? this.idle(e.detail)
      : at.closest(".su .to9")
        ? this.wayIdle(e.detail)
        : !at.closest("a, button, input, select, textarea, label") &&
          (this.idle() || performance.now() < this.calm);
    if (still) e.preventDefault();
  };
  /** What a press of hers opens is to be kept from its second one. */
  pressed(): void {
    this.calm = performance.now() + REST;
  }
  /** Whether the focus is on nothing she sees: the page itself, or a button hidden or gone. */
  adrift(): boolean {
    const at = document.activeElement;
    return !at || at === document.body || !at.checkVisibility({ visibilityProperty: true });
  }
  /** From a gesture's answer until all it shows answers a press again, the page bears `data-rests`: what
   * presses its buttons for a test waits for that, not for a time (bench/smoke-suivi.mjs). */
  quiet(): void {
    const until = Math.max(this.rest?.until ?? 0, this.wayRest?.until ?? 0);
    const left = this.acting ? Number.POSITIVE_INFINITY : until - performance.now();
    this.root?.toggleAttribute("data-rests", left > 0);
    window.clearTimeout(this.quietTimer);
    if (left > 0 && left < Number.POSITIVE_INFINITY)
      this.quietTimer = window.setTimeout(() => this.quiet(), left + 1);
  }
  /** A row shown by a gesture, not by her: its buttons rest until she can have seen them. */
  async rested(key: string | null, show: () => Promise<void>): Promise<void> {
    const mine: Rest = { key, until: Number.POSITIVE_INFINITY };
    this.rest = mine;
    this.quiet();
    try {
      await show();
    } finally {
      if (this.rest === mine) this.rest = { key, until: performance.now() + REST };
      this.quiet();
      // Whatever happened meanwhile, the focus ends on the title of what opened.
      window.clearTimeout(this.restTimer);
      this.restTimer = window.setTimeout(() => {
        if (key === this.state.sel && !document.querySelector("dialog[open]")) this.refocus(H2);
      }, REST);
    }
  }

  arm(id: string, say: string, run: () => void): void {
    this.pressed();
    this.focusNext = '[data-go="suivi.confirm.yes"]';
    this.setState({ armed: { id, say, run }, ...this.hush() });
  }
  disarm = (): void => {
    const id = this.state.armed?.id;
    if (!id) return;
    this.pressed();
    this.focusNext = `[data-arm="${CSS.escape(id)}"]`;
    this.setState({ armed: null });
  };

  /** One gesture at a time: another one asked meanwhile is told so. */
  waiting(): boolean {
    const { going } = this.state;
    if (going) this.say(t("go.suivi.going.wait", { what: going.what }), false, null, true);
    return !!going;
  }
  press(a: Act, e?: DcEvent): void {
    if (this.still(e)) return;
    this.pressed();
    if (a.panel) {
      this.focusNext =
        a.panel === "limit" ? '[data-go="suivi.limit.value"]' : "[data-arm^='role:']";
      this.setState({ panel: a.panel, limit: null, armed: null, ...this.hush() });
      return;
    }
    if (this.waiting() || this.state.decided === this.state.sel) return;
    const run = () => void this.act(a);
    if (a.ask) this.arm(a.id, a.ask, run);
    else run();
  }

  async act(a: Act): Promise<void> {
    if (this.waiting()) return;
    try {
      await this.run(a);
    } finally {
      this.acting = false;
      this.quiet();
    }
  }
  /** A gesture: the API's call (the password asked again when it answers 403 reauth), said at
   * once to be on its way; what it did said, then what it touched read again. Without an answer
   * the line is read before anything is said of it. */
  async run(a: Act): Promise<void> {
    this.pressed();
    const { tab, sel } = this.state;
    const at = sel ? this.keys().indexOf(sel) : -1;
    const what = `«\u00a0${a.word}\u00a0»`;
    const of = this.state.sheet?.sheet?.title;
    this.focusNext = `[data-arm="${CSS.escape(a.id)}"]`;
    this.setState({ going: { id: a.id, sel, what }, armed: null });
    this.say(t("go.suivi.going", { what }), false, null, true);
    let error: unknown = null;
    try {
      const answer = await withReauth(
        (proof) =>
          call<{ gesture?: string; gestures?: string[] }>(
            "POST",
            `/api/review/${a.path}`,
            a.body,
            AbortSignal.timeout(PATIENCE),
            proofOf(proof),
          ),
        a.grave ?? {
          title: [a.word, of].filter(Boolean).join(" · "),
          what: a.ask,
          verb: a.word,
        },
      );
      const back = answer?.gesture
        ? { word: t("go.suivi.to_undo"), href: linesHref(answer.gestures ?? [answer.gesture]) }
        : this.sameLine(a.path, tab, sel);
      const { offers } = a;
      const way =
        back && offers
          ? { ...back, other: { word: offers.word, run: this.offer(offers, back) } }
          : back;
      this.say(typeof a.done === "function" ? a.done(answer) : (a.done ?? ""), false, way, true);
    } catch (e) {
      error = e;
    }
    this.acting = true;
    this.quiet();
    this.setState({ going: null, decided: !error && tab === "watch" ? sel : null });
    if (error instanceof Cancelled) return this.say(error.word, false, null, true);
    if (ended(error)) return this.props.signedOut(true);
    this.cache.clear();
    let done = !error;
    if (unanswered(error)) {
      this.say(t("go.suivi.unsure.reading", { what }), true, null, true);
      const found = await this.found(a, tab, sel, what);
      if (found === null) return;
      done = found;
    } else if (error) this.say(errorWord(error, tab === "watch"), true, null, true);
    const here = tab === this.state.tab && sel === this.state.sel;
    if (done && here) {
      const { account } = this.state;
      this.setState({
        panel: null,
        limit: null,
        // The account the gesture was about, no other one open since.
        ...(a.sets && account?.id === sel ? { account: { ...account, ...a.sets } } : {}),
      });
    }
    // Gone to another tab: its line may come back there, put back from « changements ».
    if (tab !== this.state.tab) return this.setState({ decided: null });
    if (tab === "watch") return this.settled(sel, at, error);
    if (tab === "accounts") return this.touched(sel, !!a.leaves && done);
    if (sel && here) {
      await this.reread(sel);
      this.refocus(a.id);
    }
  }

  /** What a gesture done offers beside its way back (`back`): another word of the same line, so
   * the row on screen, which may be the next one by now, stays as it is. Said again with the
   * other to offer, or, refused or unanswered, the same: pressed twice, it is made once. */
  offer(a: Act, back: Way): () => void {
    return () => {
      if (this.waiting()) return;
      this.pressed();
      const what = `«\u00a0${a.word}\u00a0»`;
      const { tab, sel } = this.state;
      this.setState({ going: { id: a.id, sel: null, what } });
      this.focusNext = SAY;
      this.say(t("go.suivi.going", { what }), false, null, true);
      const say = (next: Act | undefined, text: string, error: boolean) => {
        this.setState({ going: null });
        this.focusNext = SAY;
        const other = next && { word: next.word, run: this.offer(next, back) };
        this.say(text, error, { ...back, other }, true);
      };
      call("POST", `/api/review/${a.path}`, a.body, patience()).then(
        () => {
          this.cache.clear();
          const next = a.offers && { ...a.offers, offers: { ...a, offers: undefined } };
          say(next, String(a.done), false);
          // Its own line, open: it says the reason.
          if (tab === "changes" && sel && sel === this.state.sel) void this.reread(sel);
        },
        (e) => {
          this.setState({ going: null });
          if (ended(e)) return this.props.signedOut(true);
          say(a, errorWord(e), true);
        },
      );
    };
  }
  /** « annuler » and « rétablir » are undone from their own line. */
  sameLine(path: string | undefined, tab: W.Tab, sel: string | null): S["way"] {
    if (tab !== "changes" || !sel || !/^suivi\/(undo|restore)$/.test(path ?? "")) return null;
    const word = path === "suivi/undo" ? "go.suivi.to_restore" : "go.suivi.to_undo";
    return { word: t(word), href: lineHref(sel) };
  }
  /** After a gesture without an answer: whether it was made, as its line says now; null when the
   * line does not come either. Said each time, with a way to ask again. */
  async found(a: Act, tab: W.Tab, sel: string | null, what: string): Promise<boolean | null> {
    const one = enc(sel ?? "");
    const read =
      tab === "watch"
        ? () => get(`item?key=${one}`)
        : tab === "changes"
          ? () => get(`change?key=${enc(this.short(sel ?? ""))}`)
          : () => get(`account?id=${one}`);
    let now: { sheet: Sheet; account?: A.Account } | null = null;
    try {
      const got = await read();
      now = this.built(sel ?? "", tab === "accounts" ? [got, null] : got, tab);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) {
        const run = () => void this.again(a, tab, sel, what);
        const way = { word: t("go.suivi.unsure.again"), run };
        this.say(t("go.suivi.unsure.unknown", { what }), true, way, true);
        return null;
      }
    }
    const done = made(a, now?.sheet ?? null, now?.account);
    const way = done ? await this.wayBack(a, tab, sel) : null;
    this.say(t(`go.suivi.unsure.${done ? "made" : "not"}`, { what }), !done, way, true);
    return done;
  }
  /** « pour le défaire » of a gesture made whose answer never came: where the answer would have
   * led, found on the team's lines; none, no link. */
  async wayBack(a: Act, tab: W.Tab, sel: string | null): Promise<S["way"]> {
    const same = this.sameLine(a.path, tab, sel);
    if (same) return same;
    try {
      const page = await get<A.ChangesPage>("changes?what=team");
      const line = gestureLine(a, page.entries);
      return line ? { word: t("go.suivi.to_undo"), href: lineHref(line) } : null;
    } catch {
      return null;
    }
  }
  /** « relire la ligne »: the whole list with it. */
  async again(a: Act, tab: W.Tab, sel: string | null, what: string): Promise<void> {
    if (this.state.going) return;
    const at = sel ? this.keys().indexOf(sel) : -1;
    const done = await this.found(a, tab, sel, what);
    if (done === null || tab !== this.state.tab) return;
    this.cache.clear();
    if (tab === "watch") return this.settled(sel, at, null);
    if (tab === "accounts") return this.touched(sel, !!a.leaves && done);
    if (sel && sel === this.state.sel) await this.reread(sel);
  }

  /** « à trancher » after a gesture: the line is gone, the one that took its place opens. */
  async settled(sel: string | null, at: number, error: unknown): Promise<void> {
    await this.read();
    this.setState({ decided: null });
    if (this.state.sel !== sel) return;
    const keys = this.keys();
    if (sel && keys.includes(sel)) {
      // Refused: the sheet is what the server has now.
      await this.rested(sel, () => this.show(sel));
      this.refocus(H2);
      return;
    }
    const next = keys[Math.min(Math.max(at, 0), keys.length - 1)];
    const how = { focus: error ? SAY : H2, keep: true };
    if (next) await this.rested(next, () => this.choose(next, how));
    else {
      this.focusNext = SAY;
      this.map.clear();
      this.setState({ ...this.closed() });
      history.replaceState(null, "", address({ ...this.state, sel: null }));
    }
  }
  /** « changements » after a gesture: the line stays where it is, as it is now. */
  async reread(key: string): Promise<void> {
    await this.rested(key, () => this.show(key));
    const got = (await this.fetch(key).catch(() => null)) as A.Entry | null;
    const parts = this.state.parts;
    if (got && parts) {
      const put = (p: Part): Part => ({
        ...p,
        entries: p.entries.map((e) =>
          e.key === key ? ({ ...e, ...got, key, new: e.new } as A.Entry) : e,
        ),
      });
      this.setState({ parts: { new: put(parts.new), seen: put(parts.seen) } });
    }
    void get<A.Summary>("summary").then(
      (summary) => this.setState({ summary }),
      () => {},
    );
  }
  async touched(sel: string | null, left: boolean): Promise<void> {
    await this.read();
    if (this.state.sel !== sel || !sel) return;
    if (!left) {
      await this.show(sel);
      return this.refocus(H2);
    }
    const first = this.keys()[0];
    if (oneColumn()) {
      history.replaceState(null, "", address({ ...this.state, sel: null }));
      this.focusNext = SAY; // the list again: no sheet has a title
      this.setState(this.closed());
    } else if (first) await this.rested(first, () => this.choose(first, { focus: H2, keep: true }));
  }
  /** The button pressed may have gone, or changed its word: the focus stays by it. */
  refocus(want: string): void {
    if (!this.adrift()) return;
    this.focusNext = want.startsWith("[") ? want : H2;
    this.componentDidUpdate();
  }

  go(tab: W.Tab): void {
    if (tab === this.state.tab && !this.state.open) return;
    const filters = { quoi: "all", ou: "", qui: "" };
    this.opens++;
    this.map.clear();
    this.setState({ tab, filters, ...this.closed(), ...this.emptied(tab), ...this.leave() });
    history.pushState(null, "", address({ tab, filters, sel: null, open: false }));
    void this.enter();
  }
  filter(change: Partial<Filters>): void {
    const filters = { ...this.state.filters, ...change };
    this.opens++;
    this.map.clear();
    this.setState({ filters, ...this.closed(), ...this.emptied("changes"), ...this.leave() });
    history.replaceState(null, "", address({ tab: "changes", filters, sel: null, open: false }));
    void this.enter();
  }

  // --- drawing ---------------------------------------------------------------------------------

  componentDidUpdate(): void {
    const root = this.root;
    if (!root) return;
    drawStickers(root);
    this.fit();
    // A list left to its reader keeps the choice she made; the address may make another.
    for (const [id, value] of Object.entries(this.state.filters)) {
      const f = root.querySelector<HTMLSelectElement>(`[data-go="suivi.filter.${id}"]`);
      if (f && f.value !== value) f.value = value;
    }
    const host = root.querySelector<HTMLElement>('[data-go="suivi.map"]');
    if (host) {
      this.map.mount(host);
      const scene = this.state.sheet?.sheet?.scene;
      if (scene && scene !== this.drawn) {
        this.drawn = scene;
        void this.map.draw(scene);
      }
    }
    // The row chosen stays in sight as the arrows go down the list.
    if (this.state.sel !== this.seen) {
      const row = this.state.sel ? root.querySelector(rowOf(this.state.sel)) : null;
      // (the address's row may open before its list came)
      if (row || !this.state.sel) this.seen = this.state.sel;
      if (!this.state.open) row?.scrollIntoView({ block: "nearest" });
    }
    if (this.state.sheet?.key !== this.top) {
      this.top = this.state.sheet?.key;
      root.querySelector('[data-go="suivi.sheet"]')?.scrollTo(0, 0);
    }
    const reg = root.querySelector<HTMLElement>('[data-go="suivi.registre"]');
    if (reg && !reg.firstChild) this.props.mountRegistre(reg);
    if (!this.focusNext) return;
    const el = root.querySelector<HTMLElement>(this.focusNext);
    if (!el || !el.checkVisibility({ visibilityProperty: true })) return;
    this.focusNext = null;
    el.focus({ preventScroll: el.dataset.go === "suivi.say" });
  }

  renderVals(): Vals {
    const s = this.state;
    const name = t("app.name");
    const brand = nameParts(name);
    const two = s.tab === "watch" || s.tab === "changes" || s.tab === "accounts";
    const sum = s.summary;
    const counts: Partial<Record<W.Tab, number>> = sum
      ? { watch: sum.watch.n, changes: sum.new.changes + sum.new.gestures }
      : {};
    return {
      key: (e: DcEvent) => {
        if (e.key !== "Escape") return;
        if (s.armed) this.disarm();
        else if (s.panel) this.closePanel();
        else if (s.open) this.back();
        else this.toRow(e.target);
      },
      brandLabel: t("go.suivi.brand", { name }),
      brandA: brand.first,
      brandB: brand.last,
      logo: LOGO[mode()],
      team: t("go.suivi.team"),
      logoutWord: t("go.suivi.logout"),
      logout: () => void this.props.logout(),
      title: t("go.suivi.h1"),
      tabsLabel: t("go.suivi.tabs"),
      tabs: this.tabs.map((id) => ({
        id,
        word: t(`go.suivi.tab.${id}`),
        count: counts[id] ? int(counts[id]) : "",
        cls: id === s.tab ? "on" : "",
        current: id === s.tab ? "page" : null,
        go: () => this.go(id),
      })),
      figs: sum && [
        { n: int(sum.changes.n), word: t("go.suivi.fig.changes", { n: sum.changes.n }) },
        { n: t("go.suivi.pct", { pct: sum.changes.undone_pct }), word: t("go.suivi.fig.undone") },
        {
          n: sum.on_site.n ? t("go.suivi.pct", { pct: sum.on_site.pct }) : "—",
          word: t("go.suivi.fig.on_site"),
        },
        {
          n: int(sum.accounts.total),
          word: t("go.suivi.fig.accounts", {
            n: sum.accounts.total,
            active: sum.accounts.active,
            shown: int(sum.accounts.active),
          }),
        },
      ],
      said: s.said,
      sayCls: s.said ? (s.sayErr ? "on err" : "on") : "",
      way: s.said && s.way ? this.wayVals(s.way) : null,
      live: s.live,
      two,
      open: s.open ? "open" : "",
      listLabel: t(`go.suivi.tab.${s.tab}`),
      listBusy: two && !this.arrived() && !s.failed,
      listKey: this.listKey,
      listState: two ? this.listState() : [],
      w: s.tab === "watch" && s.items ? this.watchVals(s.items) : null,
      h: s.tab === "changes" ? this.changesVals() : null,
      c: s.tab === "accounts" ? this.accountsVals() : null,
      sx: s.tab === "stats" ? [this.statsTab()] : null,
      r: s.tab === "settings" ? this.settingsVals() : null,
      registre: s.tab === "registre",
      ...this.sheetVals(),
    };
  }
  // --- statistics ------------------------------------------------------------------------------

  /** Another period: the figures left stay until the new ones come. */
  pick(period: Period): void {
    if (period === this.state.period) return;
    this.setState({ period, tip: null, failed: "" });
    void this.read();
  }
  /** The bar under the pointer. */
  point = (e: DcEvent): void => {
    const el = e.currentTarget as HTMLElement;
    const n = this.state.stats?.points.length;
    const { left, width } = el.getBoundingClientRect();
    if (!n || !width) return;
    const i = Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - left) / width) * n)));
    this.pointAt(el, i);
  };
  pointAt(el: HTMLElement, i: number): void {
    const chart = el.dataset.chart as "map" | "changes";
    const { tip } = this.state;
    if (tip?.chart !== chart || tip.i !== i) this.setState({ tip: { chart, i } });
  }
  unpoint = (e?: DcEvent): void => {
    // A finger lifted leaves its bar said: a press elsewhere puts it away (onDown).
    if ((e?.nativeEvent as PointerEvent | undefined)?.pointerType === "touch") return;
    this.setState({ tip: null });
  };
  /** The arrows go from bar to bar, Escape puts the bubble away. */
  stepBar = (e: DcEvent): void => {
    const n = this.state.stats?.points.length;
    const step = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity }[e.key];
    if (e.key === "Escape" && this.state.tip) {
      e.stopPropagation();
      this.unpoint();
      return;
    }
    if (!n || step === undefined) return;
    e.preventDefault();
    const from = this.state.tip?.i ?? (step > 0 ? -1 : n);
    this.pointAt(e.currentTarget as HTMLElement, Math.max(0, Math.min(n - 1, from + step)));
  };
  statsTab(): Vals {
    const s = this.state;
    const view = { tip: s.tip, table: s.table, width: s.width, phone: oneColumn() };
    const v = s.stats && statsVals(s.stats, view);
    const why = s.failed;
    // Another period asked: the figures shown are the last one's, dimmed until it comes.
    const busy = !why && s.stats?.period !== s.period;
    return {
      periodLabel: t("go.suivi.stats.period"),
      periods: PERIODS.map((id) => ({
        id,
        word: t(`go.suivi.stats.period.${id}`),
        cls: id === s.period ? "on" : "",
        pressed: id === s.period,
        pick: () => this.pick(id),
      })),
      note: t(busy && v ? "go.suivi.loading" : "go.suivi.stats.note"),
      state: why
        ? [this.why(t(v ? "go.suivi.read_stale" : "go.suivi.read_failed", { why }))]
        : v
          ? []
          : [{ text: t("go.suivi.loading") }],
      busy,
      v,
      point: this.point,
      unpoint: this.unpoint,
      step: this.stepBar,
      toggle: () => this.setState({ table: !s.table, tip: null }),
    };
  }
  /** The charts drawn at the width their column has. */
  onResize = (): void => this.fit();
  fit(): void {
    const width = this.root?.querySelector<HTMLElement>(".ch9")?.clientWidth;
    if (width) this.setState({ width });
  }

  wayVals({ run, other, ...way }: Way) {
    const press = (run: () => void) => (e: DcEvent) =>
      this.wayIdle((e.nativeEvent as MouseEvent).detail) ? undefined : run();
    return { ...way, run: run && press(run), other: other && { ...other, run: press(other.run) } };
  }
  /** The open tab's list came. */
  arrived(): boolean {
    const s = this.state;
    return !!{
      watch: s.items,
      changes: s.parts,
      accounts: s.accounts,
      settings: s.settings,
      stats: s.stats,
      registre: true,
    }[s.tab];
  }
  why(text: string) {
    return { text, retry: this.retry, word: t("go.suivi.retry") };
  }
  listState() {
    const s = this.state;
    if (s.failed)
      return [
        this.why(
          t(this.arrived() ? "go.suivi.read_stale" : "go.suivi.read_failed", { why: s.failed }),
        ),
      ];
    if (!this.arrived()) return [{ text: t("go.suivi.loading") }];
    if (this.keys().length) return [];
    if (s.tab === "watch") return [{ text: t("go.suivi.empty.watch") }];
    if (s.tab === "accounts") return [{ text: t("go.suivi.empty.accounts") }];
    return [{ text: t(`go.suivi.empty.${this.filtered() ? "filtered" : "changes"}`) }];
  }
  filtered = (): boolean => {
    const { quoi, ou, qui } = this.state.filters;
    return quoi !== "all" || !!ou || !!qui;
  };

  sheetVals(): Vals {
    const s = this.state;
    const at = s.sheet;
    const d = at?.sheet ?? null;
    const keys = this.keys();
    const i = s.sel ? keys.indexOf(s.sel) : -1;
    const busy = !!at && !d && !at.why;
    const p = s.parts;
    const last = i >= keys.length - 1 && !(s.tab === "changes" && (p?.new.next || p?.seen.next));
    const state = at?.why
      ? [
          at.stale
            ? { text: at.why }
            : { ...this.why(at.why), retry: () => void this.choose(at.key) },
        ]
      : [];
    const title = d?.title ?? (busy ? t("go.suivi.loading") : "");
    const pressed = (a: Act) => ({
      ...a,
      label: "",
      cls: a.cls ?? "",
      ...this.sent(a.id),
      run: a.href ? null : (e: DcEvent) => this.press(a, e),
    });
    const quiet = !d || !!s.armed || !!s.panel;
    const acts = quiet ? [] : d.acts;
    return {
      sheetLabel: t("go.suivi.sheet"),
      back: this.back,
      backWord: t("go.suivi.back", { to: t(`go.suivi.tab.${s.tab}`) }),
      onMapA: "",
      onMapB: t("go.suivi.on_map.long"),
      onMapC: t("go.suivi.on_map"),
      mapCls: !at || (d && !d.scene && s.tab !== "accounts") || at.why ? "none" : "",
      hint: !at && this.arrived() && keys.length ? t("go.suivi.choose") : "",
      nav:
        at && s.tab !== "accounts"
          ? {
              label: t("go.suivi.nav"),
              prevWord: t("go.suivi.nav.prev"),
              nextWord: t("go.suivi.nav.next"),
              at: this.place(),
              first: i <= 0,
              last,
              prev: () => void this.step(-1),
              next: () => void this.step(1),
            }
          : null,
      d: at && {
        busy,
        wait: busy ? "wt" : "",
        title,
        sub: d?.sub ?? "",
        href: d?.scene ? d.href : "",
        state,
        facts: d?.facts.length ? d.facts : null,
        bars: d?.bars.length ? d.bars : null,
        votes: d?.votes.length ? d.votes : null,
        votesCls: d?.numbered ? "r" : "",
        table: d?.table && {
          n: d.table.cols.length,
          cols: d.table.cols.map((k) => ({ ...k, plain: !k.hidden && !k.letter })),
          rows: d.table.rows.map((r) => ({
            ...r,
            hasAct: d.table?.cols.length === 4,
            acts: r.act
              ? [
                  {
                    ...pressed(r.act),
                    label: `${r.act.word} : ${r.name}`,
                    ...(this.sent(r.act.id).off ? { word: t("go.suivi.going.short") } : {}),
                  },
                ]
              : [],
          })),
        },
        notes: d?.notes ?? [],
      },
      ask: s.armed ? [this.question()] : [],
      acts: acts.length ? acts.map(pressed) : null,
      actsCls: s.tab === "watch" && d?.table && acts.length === 4 ? "c3" : "",
      ...this.panelVals(),
    };
  }
  /** The button of the gesture on its way: inert, and it says so. */
  sent(id: string) {
    const { going, sel, decided } = this.state;
    if (sel && decided === sel) return { off: "true" };
    return going?.id === id && going.sel === sel
      ? { off: "true", small: t("go.suivi.going.short") }
      : { off: null };
  }
  question() {
    const a = this.state.armed;
    return {
      say: a?.say ?? "",
      yes: t("go.suivi.confirm.yes"),
      no: t("go.suivi.confirm.no"),
      run: (e: DcEvent) => (this.still(e) ? undefined : a?.run()),
      cancel: this.disarm,
    };
  }

  // --- the lists -------------------------------------------------------------------------------

  row(key: string, cls = "") {
    const on = key === this.state.sel;
    return {
      key,
      cls: [on ? "on" : "", cls].filter(Boolean).join(" "),
      current: on ? "true" : null,
      // By the keyboard the focus goes into the sheet (a click has a count, a key has none).
      open: (e: DcEvent) =>
        void this.choose(key, (e.nativeEvent as MouseEvent).detail ? {} : { focus: H2 }),
    };
  }

  watchVals(items: A.Item[]) {
    const today = this.context.today;
    return {
      rows: items.map((it) => {
        const f = it.facts;
        const n = Number(f.changes ?? 0);
        const place = W.streetRich(it.label);
        const base = {
          ...this.row(it.key),
          type: it.type,
          day: it.day,
          when: W.dayWord(it.day, today, true),
          kind: it.type === "burst" ? "" : (it.label?.kind ?? "unknown"),
          twice: it.type === "duplicate",
          n: it.type === "burst" ? int(n) : "",
          title: t(`go.suivi.type.${it.type}`),
          sub: W.placeRich(it.label) as unknown,
        };
        if (it.type === "duplicate")
          return { ...base, title: `${base.title} · ${W.metres(Number(f.m ?? 0))}` };
        if (it.type === "removal") return { ...base, sub: W.dots(W.removalWord(f), place) };
        if (it.type === "disagreement")
          return {
            ...base,
            title: `${base.title} · ${W.lineWord(String(f.line))}`,
            sub: W.dots(t("go.suivi.accounts_n", { n: Number(f.accounts ?? 0) }), place),
          };
        if (it.type === "name")
          return { ...base, sub: W.dots(t("go.suivi.quoted", { name: String(f.name) }), place) };
        const towns = (it.detail?.communes ?? []) as { commune: string | null }[];
        return {
          ...base,
          title: t("go.suivi.title.burst", { of: W.ofWord(W.whoWord(it.account)) }),
          sub: W.dots(
            W.burstWord(f, it.only),
            towns.length === 1
              ? W.communeWord(towns[0].commune)
              : t("go.suivi.communes_n", { n: towns.length }),
          ),
        };
      }),
    };
  }

  entryRow(e: A.Entry, today: string) {
    const base = {
      ...this.row(e.key, this.state.looked.includes(e.key) ? "lu" : ""),
      type: e.type === "team" ? "team" : e.what,
      day: e.day,
      when: W.dayWord(e.day, today, true),
    };
    if (e.type === "team")
      return {
        ...base,
        kind: e.camera ? (e.label?.kind ?? "unknown") : "",
        n: e.camera ? "" : int(Math.max(1, e.cameras || e.n)),
        ...(W.deletes(e) && e.name
          ? {
              title: e.name,
              infos: [{ sign: "−", says: "", cls: "", word: W.deletedTitle(e) }],
            }
          : { title: W.teamTitle(e), infos: [] }),
        sub: W.dots(
          W.deletes(e) ? W.actorWord(e) : W.teamWords(e),
          e.label && W.raised(W.communeWord(e.label.commune) ?? ""),
        ),
      };
    const add = e.what === "add";
    return {
      ...base,
      kind: e.kind ?? e.label?.kind ?? "unknown",
      n: "",
      title: e.name ?? t("go.suivi.camera"),
      infos: e.infos
        .filter((i) => !add || i.what === "added")
        .map((i) => {
          const g = W.signOf(i.what);
          const off = i.status === "undone";
          return {
            sign: g.sign,
            says: g.word,
            cls: `${g.cls === "add" ? "a" : g.cls === "chg" ? "c" : ""}${off ? " off" : ""}`,
            word: off ? t("go.suivi.info.undone", { what: W.infoWord(i) }) : W.infoWord(i),
          };
        }),
      sub: W.dots(W.whoWord(e.account), W.raised(W.communeWord(e.label?.commune) ?? "")),
    };
  }

  changesVals() {
    const s = this.state;
    const { filters: f, areas } = s;
    const today = this.context.today;
    const select = (id: keyof Filters, options: { value: string; word: string }[]) => ({
      id,
      label: t(`go.suivi.filter.${id}`),
      options: options.map((o) => ({ ...o, on: o.value === f[id] })),
      change: (e: DcEvent) => this.filter({ [id]: e.value }),
    });
    // What the address asks is a choice even before the lists of names came.
    const with_ = (id: "ou" | "qui", options: { value: string; word: string }[]) =>
      f[id] && !options.some((o) => o.value === f[id])
        ? [...options, { value: f[id], word: t("go.suivi.loading") }]
        : options;
    const p = s.parts;
    return {
      filters: [
        select(
          "quoi",
          WHATS.map((value) => ({ value, word: t(`go.suivi.what.${value}`) })),
        ),
        select(
          "ou",
          with_("ou", [
            { value: "", word: t("go.suivi.where.all") },
            ...(areas?.departements ?? [])
              .map((d) => ({ value: d.code, word: departement(d.code) }))
              .sort((a, b) => a.word.localeCompare(b.word, "fr")),
            ...(areas?.communes ?? [])
              .map((c) => ({ value: c.code, word: `${c.name} (${c.code.slice(0, 2)})` }))
              .sort((a, b) => a.word.localeCompare(b.word, "fr")),
          ]),
        ),
        select(
          "qui",
          with_("qui", [
            { value: "", word: t("go.suivi.who.all") },
            ...(areas?.people ?? []).map((a) => ({ value: a.id, word: a.pseudonym })),
          ]),
        ),
      ],
      parts: p
        ? (["new", "seen"] as const)
            .filter((id) => id === "new" || p[id].entries.length)
            .map((id) => {
              const part = p[id];
              const all = part.total + (f.quoi === "team" ? 0 : part.gestures);
              const left = all - part.entries.length;
              const n = id === "new" ? all - s.looked.length : all;
              return {
                id,
                cls: id === "seen" ? "vu" : "",
                title: t(`go.suivi.part.${id}`, { n: int(Math.max(0, n)) }),
                all: id === "new" && n && !this.filtered() ? this.allSeen : null,
                allWord: t("go.suivi.part.all_seen"),
                rows: part.entries.map((e) => this.entryRow(e, today)),
                more: part.next ? t("go.suivi.more", { n: int(Math.max(1, left)) }) : "",
                loadMore: () => void this.more(id),
              };
            })
        : [],
    };
  }

  accountsVals() {
    const list = this.state.accounts;
    const today = this.state.summary?.day ?? "";
    const part = (id: AccountsId) => {
      const p = list?.[id];
      return {
        id,
        cls: id === "others" ? "vu" : "",
        title: t(`go.suivi.accounts.${id}`, { n: int(p?.total ?? 0) }),
        rows: (p?.accounts ?? []).map((a) => ({
          ...this.row(a.id, a.disabled ? "off" : ""),
          name: a.pseudonym,
          sub: [
            W.arrivedLately(a, today) || `${W.roleWord(a.role)} · ${W.monthWord(a.since)}`,
            W.accessWords(a),
          ]
            .filter(Boolean)
            .join(" · "),
          n: int(a.changes),
          small: W.accountSmall(a, today),
        })),
        more: p?.left ? t(`go.suivi.accounts.more.${id}`, { n: p.left }) : "",
        loadMore: () => void this.moreAccounts(id),
      };
    };
    return {
      label: t("go.suivi.accounts.search"),
      hint: t("go.suivi.accounts.search_hint"),
      q: list?.q ?? "",
      search: (e: DcEvent) => {
        const q = e.value.trim();
        window.clearTimeout(this.searchTimer);
        this.searchTimer = window.setTimeout(() => {
          const none = { accounts: [], total: 0, left: 0 };
          const now = this.state.accounts ?? { total: 0, active: none, others: none };
          this.setState({ accounts: { ...now, q }, ...this.hush() });
          void this.read();
        }, 250);
      },
      parts: ACCOUNTS.map(part).filter((p) => p.rows.length),
    };
  }

  closePanel = (): void => {
    this.pressed();
    this.focusNext = `[data-arm="${this.state.panel === "limit" ? "access" : "role"}"]`;
    this.setState({ panel: null, limit: null });
  };

  /** « limiter, ou bloquer » and « changer son rôle », in place of the buttons. */
  panelVals(): Vals {
    const { panel, account: a, armed, limit } = this.state;
    if (!a || !panel || armed) return { limit: null, roles: null };
    const who = a.pseudonym;
    if (panel === "role")
      return {
        limit: null,
        roles: {
          label: t("go.suivi.role.choose", { who }),
          no: t("go.suivi.confirm.no"),
          cancel: this.closePanel,
          rows: ["contributor", "reviewer", "admin"].map((id) => ({
            id,
            word: W.roleWord(id),
            on: a.role === id,
            cls: "",
            off: this.sent(`role:${id}`).off,
            run: () =>
              a.role !== id &&
              this.press({
                id: `role:${id}`,
                word: t("go.suivi.act.role"),
                grave: {
                  title: t("go.suivi.act.role_of", { of: W.ofWord(who) }),
                  what: [
                    t(`go.suivi.confirm.role.${id}`, { who }),
                    // « réglages » alone shows the keys: they go with the administrator's role.
                    ...(a.role === "admin" ? [t("go.suivi.confirm.role_keys")] : []),
                  ].join(" "),
                  verb: t("go.suivi.act.role"),
                },
                path: "account/role",
                body: { id: a.id, role: id },
                sets: { role: id },
                done: t("go.suivi.done.role", { who, role: W.roleWord(id) }),
              }),
          })),
        },
      };
    const typed = limit ?? (a.daily_limit == null ? "" : String(a.daily_limit));
    return {
      roles: null,
      limit: {
        label: t("go.suivi.limit.label"),
        value: typed,
        input: (e: DcEvent) => this.setState({ limit: e.value }),
        word: t("go.suivi.act.limit_save"),
        blockWord: t(`go.suivi.act.${a.disabled ? "unblock" : "block"}`),
        no: t("go.suivi.confirm.no"),
        cancel: this.closePanel,
        saveOff: this.sent("limit").off,
        blockOff: this.sent("block").off,
        save: (e: DcEvent) => {
          const v = typed.trim();
          const n = v === "" ? null : Math.round(Number(v));
          if (n !== null && !(n >= 0 && n <= 1000))
            return this.say(
              t("go.suivi.setting.bounds", { name: t("go.suivi.limit.word"), min: 0, max: 1000 }),
              true,
            );
          this.press(
            {
              id: "limit",
              word: t("go.suivi.act.limit_save"),
              ...Sheets.limitAsks(a, n),
              path: "suivi/limit",
              body: { account: a.id, per_day: n },
              sets: { daily_limit: n },
              done:
                n === null
                  ? t("go.suivi.done.unlimit", { who })
                  : t("go.suivi.done.limit", { who, n }),
            },
            e,
          );
        },
        block: (e: DcEvent) =>
          this.press(
            {
              id: "block",
              word: t(`go.suivi.act.${a.disabled ? "unblock" : "block"}`),
              grave: {
                title: `${t(`go.suivi.act.${a.disabled ? "unblock" : "block"}`)} ${who}`,
                what: t(`go.suivi.confirm.${a.disabled ? "unblock" : "block"}`, { who }),
                verb: t(`go.suivi.act.${a.disabled ? "unblock" : "block"}`),
              },
              path: "account/state",
              body: { id: a.id, disabled: !a.disabled },
              sets: { disabled: !a.disabled },
              done: t(`go.suivi.done.${a.disabled ? "unblock" : "block"}`, { who }),
            },
            e,
          ),
      },
    };
  }

  // --- « réglages » ----------------------------------------------------------------------------

  async set(key: string, value: boolean | number): Promise<void> {
    if (this.waiting()) return this.reset(key);
    const what = `«\u00a0${t(`go.suivi.setting.${key}`)}\u00a0»`;
    this.setState({ going: { id: key, sel: null, what }, armed: null });
    this.say(t("go.suivi.going", { what }), false, null, true);
    const now = () => get<A.Settings>("settings");
    try {
      const settings = await withReauth(
        () =>
          call<A.Settings>(
            "POST",
            "/api/review/suivi/settings",
            { key, value },
            AbortSignal.timeout(PATIENCE),
          ),
        { title: W.settingWord(key, value) ?? "" },
      );
      this.setState({ settings });
      this.say(W.settingWord(key, value) ?? "", false, null, true);
    } catch (e) {
      if (e instanceof Cancelled) this.say(e.word);
      else if (unanswered(e)) {
        this.say(t("go.suivi.unsure.reading", { what }), true);
        const settings = await now().catch(() => null);
        if (settings) this.setState({ settings });
        const is = settings && (settings.thresholds[key] ?? settings.switches[key]);
        const how = !settings ? "unknown" : is === value ? "made" : "not";
        this.say(t(`go.suivi.unsure.${how}`, { what }), how !== "made");
      } else this.fail(e);
      // The field shows what is in force.
      if (!ended(e)) this.reset(key);
    } finally {
      this.setState({ going: null });
    }
    this.refocus(`[data-setting="${key}"] .on, [data-setting="${key}"] input`);
  }
  reset(key: string): void {
    const field = this.root?.querySelector<HTMLInputElement>(`[data-setting="${key}"] input`);
    if (field) field.value = String(this.state.settings?.thresholds[key] ?? "");
  }

  /** « ↓ CSV »: the file fetched once the password is given for it, then saved. */
  async take(id: string, format: string, title: string, n?: number): Promise<void> {
    const { taking } = this.state;
    if (taking) return this.say(t("go.suivi.going.wait", { what: taking.what }), false, null, true);
    if (this.waiting()) return;
    const file = `${id}.${format.toLowerCase()}`;
    const what = `«\u00a0${title}\u00a0»`;
    this.setState({ taking: { file, what }, armed: null });
    this.say(t("go.suivi.going", { what }), false, null, true);
    try {
      const got = await withReauth(
        async (proof) => {
          const r = await fetch(`/api/review/suivi/export?file=${file}`, {
            headers: proofOf(proof),
            signal: AbortSignal.timeout(EXPORT_PATIENCE),
          });
          if (r.ok) return r.blob();
          const said = await r.json().catch(() => null);
          throw new ApiError(r.status, String(said?.error ?? r.statusText), said?.for);
        },
        {
          title,
          what:
            n === undefined
              ? t("go.suivi.export.about", { what: t(`go.suivi.export.${id}.hint`), format })
              : t("go.suivi.export.lines", { n, format }),
          verb: t("go.suivi.export.take"),
        },
      );
      const a = document.createElement("a");
      a.href = URL.createObjectURL(got);
      a.download = `surveillance-go-${id}-${this.state.summary?.day ?? ""}.${format.toLowerCase()}`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      // (a gesture made meanwhile is still to be read, or on its way)
      if (!this.state.going && !this.state.way)
        this.say(t("go.suivi.done.export", { file: a.download }));
    } catch (e) {
      if (e instanceof Cancelled) this.say(e.word);
      else this.fail(e);
    } finally {
      this.setState({ taking: null });
    }
  }
  exportsVals(n: A.Settings["exports"]) {
    const row = (id: "cameras" | "contributions" | "statistics", ...formats: string[]) => {
      const title = t(`go.suivi.export.${id}`);
      const lines = id === "statistics" ? undefined : n[id];
      return {
        id,
        name: t(`go.suivi.export.${id}.name`),
        hint: t(`go.suivi.export.${id}.hint`, { n: int(n.cameras) }),
        files: formats.map((f) => ({
          word: `↓ ${f}`,
          label: `${title}, ${f}`,
          id: `export:${id}:${f}`,
          off: this.state.taking?.file === `${id}.${f.toLowerCase()}` ? "true" : null,
          press: () => void this.take(id, f, title, lines),
        })),
      };
    };
    return {
      title: t("go.suivi.settings.export"),
      rows: [
        row("cameras", "CSV", "GeoJSON"),
        row("contributions", "CSV"),
        row("statistics", "CSV"),
      ],
    };
  }

  /** A key added or removed: the proof asked again when the API wants it, what it answers shown
   * (her keys, the last entries). Without an answer her keys are read before anything is said of it
   * (`made`: whether they tell it was done). The focus after it: « ajouter une clé », or `back` when
   * nothing was done. */
  async keyed(
    word: string,
    act: () => Promise<A.Keys>,
    made: (k: A.Keys) => boolean,
    done: (k: A.Keys) => string,
    back: string,
  ): Promise<void> {
    if (this.waiting()) return;
    const what = `«\u00a0${word}\u00a0»`;
    this.setState({ going: { id: "key", sel: null, what }, armed: null });
    this.say(t("go.suivi.going", { what }), false, null, true);
    const answered = async (): Promise<A.Keys> => {
      try {
        return await act();
      } catch (e) {
        if (!unanswered(e)) throw e;
        this.say(t("go.suivi.unsure.reading", { what }), true);
        const keys = await call<A.Keys>("GET", "/api/review/keys", undefined, patience()).catch(
          () => null,
        );
        if (keys && made(keys)) return keys;
        this.say(t(`go.suivi.unsure.${keys ? "not" : "unknown"}`, { what }), true);
        throw e;
      }
    };
    try {
      const keys = await answered();
      this.focusNext = '[data-go="suivi.key.add"]';
      this.setState({ keys, name: null });
      this.say(done(keys));
    } catch (e) {
      if (e instanceof Cancelled) this.say(e.word);
      else if (e instanceof KeyError) this.say(t(`go.suivi.key.not_made.${e.why}`), true);
      else if (!unanswered(e)) this.fail(e);
      // The device said nothing (or Safari refused to ask it): the button asks it directly.
      const again = e instanceof KeyError && e.why === "silent" && this.newKey.get();
      // Any other end: the next question is a new one, with the account's keys as they are then.
      if (!again) this.newKey.set(null);
      this.focusNext = again ? '[data-go="suivi.key.save"]' : back;
    } finally {
      this.setState({ going: null });
    }
  }
  /** The question for a new key, held until the device has answered it (passkey.ts Held). */
  newKey = new Held();
  addKey(): void {
    const name = this.state.name?.trim();
    if (!name) {
      this.say(t("go.suivi.key.nameless"), true);
      this.root?.querySelector<HTMLElement>('[data-go="suivi.key.name"]')?.focus();
      return;
    }
    const before = new Set(this.state.keys?.keys.map((k) => k.id));
    const word = t("go.suivi.key.add");
    void this.keyed(
      word,
      async () => {
        let key = this.newKey.get();
        if (!key) {
          const asked = await withReauth(
            () => call<{ key: KeyOptions }>("POST", "/api/review/keys/options", {}, patience()),
            { title: word },
          );
          key = asked.key;
          this.newKey.set(key);
        }
        const credential = await makeKey(key);
        this.newKey.set(null);
        return withReauth(
          () => call<A.Keys>("POST", "/api/review/keys", { name, credential }, patience()),
          { title: word },
        );
      },
      (k) => k.keys.some((x) => !before.has(x.id)),
      (k) => t(k.keys.length === 1 ? "go.suivi.key.added_first" : "go.suivi.key.added", { name }),
      '[data-go="suivi.key.name"]',
    );
  }
  removeKey(id: string): void {
    this.newKey.set(null);
    const word = t("go.suivi.key.remove");
    void this.keyed(
      word,
      () =>
        withReauth(
          () =>
            call<A.Keys>("POST", "/api/review/keys/remove", { id }, AbortSignal.timeout(PATIENCE)),
          { title: word },
        ),
      (k) => !k.keys.some((x) => x.id === id),
      (k) => t(k.keys.length ? "go.suivi.key.removed" : "go.suivi.key.removed_last"),
      `[data-arm="${CSS.escape(`key:${id}`)}"]`,
    );
  }

  keysVals(k: A.Keys) {
    const { armed, name } = this.state;
    const today = this.state.summary?.day ?? "";
    const able = k.available && canUseKeys();
    return {
      title: t("go.suivi.settings.keys"),
      rows: k.keys.map((x) => {
        const id = `key:${x.id}`;
        const last = k.keys.length === 1;
        return {
          name: x.name,
          when: W.keyWord(x, today),
          id,
          remove: t("go.suivi.key.remove"),
          label: t("go.suivi.key.remove_it", { name: x.name }),
          press: () =>
            this.arm(
              id,
              t(last ? "go.suivi.confirm.key_last" : "go.suivi.confirm.key", { name: x.name }),
              () => this.removeKey(x.id),
            ),
          ask: armed?.id === id ? [this.question()] : [],
        };
      }),
      none: k.keys.length ? null : t("go.suivi.key.none"),
      off: able ? null : t(k.available ? "go.suivi.key.unable" : "go.suivi.key.off"),
      add:
        able && name === null && k.keys.length < k.max
          ? {
              word: t("go.suivi.key.add"),
              press: () => {
                this.focusNext = '[data-go="suivi.key.name"]';
                this.setState({ name: "", armed: null, said: "" });
              },
            }
          : null,
      form:
        able && name !== null
          ? {
              say: t(k.keys.length ? "go.suivi.key.next" : "go.suivi.key.first"),
              word: t("go.suivi.key.add"),
              label: t("go.suivi.key.name"),
              value: name,
              save: t("go.suivi.key.save"),
              no: t("go.suivi.confirm.no"),
              input: (e: DcEvent) => this.setState({ name: e.value }),
              enter: (e: DcEvent) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                this.addKey();
              },
              press: () => this.addKey(),
              cancel: () => {
                this.focusNext = '[data-go="suivi.key.add"]';
                this.newKey.set(null);
                this.setState({ name: null, said: "" });
              },
            }
          : null,
      last: t("go.suivi.settings.entries"),
      entries: k.entries.map((e) => W.entryWords(e, today)),
      nobody: k.entries.length ? null : t("go.suivi.entry.none"),
    };
  }

  settingsVals() {
    const st = this.state.settings;
    const armed = this.state.armed;
    const sw = (key: string) => {
      const on = key === "names_hold" ? !!st?.thresholds[key] : !!st?.switches[key];
      const to = (v: boolean) => (key === "names_hold" ? Number(v) : v);
      const id = `no:${key}`;
      return {
        key,
        id: `sv-${key}`,
        name: t(`go.suivi.setting.${key}`),
        hint: t(`go.suivi.setting.${key}.hint`),
        switch: true,
        number: false,
        on,
        off: !on,
        yesCls: on ? "on" : "",
        noCls: on ? "" : "on",
        setYes: () => !on && void this.set(key, to(true)),
        // Closing takes something from everyone, « noms » off lets names out unread: asked first.
        setNo: () =>
          on &&
          this.arm(id, t(`go.suivi.confirm.close.${key}`), () => void this.set(key, to(false))),
        ask: armed?.id === id ? [this.question()] : [],
      };
    };
    const num = (key: string) => {
      const name = t(`go.suivi.setting.${key}`);
      const [min, max] = st?.bounds[key] ?? [1, 1000];
      return {
        key,
        id: `sv-${key}`,
        name,
        hint: t(`go.suivi.setting.${key}.hint`),
        switch: false,
        number: true,
        value: String(st?.thresholds[key] ?? ""),
        ask: [],
        change: (e: DcEvent) => {
          const n = Math.round(Number(e.value.trim() || Number.NaN));
          if (n >= min && n <= max) return void this.set(key, n);
          this.say(t("go.suivi.setting.bounds", { name, min, max }), true);
          this.reset(key);
        },
      };
    };
    const why = this.state.failed;
    return {
      yes: t("go.suivi.yes"),
      no: t("go.suivi.no"),
      state: why
        ? [this.why(t("go.suivi.read_failed", { why }))]
        : st
          ? []
          : [{ text: t("go.suivi.loading") }],
      sections: st
        ? [
            {
              title: t("go.suivi.settings.site"),
              rows: ["contributions_open", "signups_open", "names_hold"].map(sw),
            },
            {
              title: t("go.suivi.settings.alerts"),
              rows: ["burst_per_day", "disagreement_changes", "duplicate_m", "brake_per_day"].map(
                num,
              ),
            },
          ]
        : [],
      exports: st?.exports ? [this.exportsVals(st.exports)] : [],
      keys: st && this.state.keys ? [this.keysVals(this.state.keys)] : [],
      // What « Vos données » leaves to the team, whom alone it concerns.
      data: {
        title: t("go.suivi.settings.data"),
        ps: [1, 2, 3].map((n) => t(`go.suivi.settings.data.${n}`)),
      },
    };
  }
}

const H2 = '[data-go="suivi.sheet.h2"]';
const SAY = '[data-go="suivi.say"]';
const rowOf = (key: string): string => `[data-row="${CSS.escape(key)}"]`;

/** The stickers of the rows, drawn once where the template left them a place. */
function drawStickers(root: Element): void {
  for (const slot of root.querySelectorAll<HTMLElement>("[data-sticker]")) {
    const kind = slot.dataset.sticker ?? "";
    if (slot.dataset.shown === kind) continue;
    slot.replaceChildren(
      stickerSvg(kind as Parameters<typeof stickerSvg>[0], {
        size: Number(slot.dataset.size),
        framed: true,
      }),
    );
    slot.dataset.shown = kind;
  }
}

const TEMPLATE = parse(frame);
const PARTS = { ...parseParts(parts), ...parseParts(statsPart) };

/** The suivi into `root` (the page's app element). */
export function mountSuivi(root: HTMLElement, props: SuiviProps): Mounted<Suivi> {
  const m = mount(root, Suivi, props, TEMPLATE, { parts: PARTS });
  m.view.root = root;
  m.view.componentDidUpdate();
  return m;
}
