// The team's page, « Suivi » (boards V-Suivi-*: à regarder, journal, comptes, réglages; the
// phone's V-Suivi-tel-* the same markup under the phone query). Contributions are published at
// once; the team watches afterwards. The frame (top bar, « Suivi », who is in, « l'e-mail du
// matin », the four figures, the tabs) and one part per tab are the boards' markup rendered
// by the template engine (frame.html, regarder.html…); this module holds the state, reads the
// API (GET /api/review/suivi/*) and runs each gesture (POST …): optimistic nowhere — after each
// one the header and the lists are read again. A gesture that undoes, limits, deletes or
// changes a role first says what it will do and waits for « confirmer »; the status line then
// says what it did, or the API's reason in the catalogue's words; the gestures the API guards
// ask the password again (review/auth.ts).
import { has, t } from "../../i18n";
import { PHONE_QUERY } from "../../layout.ts";
import { ApiError, call, isNetworkError } from "../../participate/api";
import { Cancelled, withReauth } from "../../review/auth";
import { type MapAnswer, ReviewMap } from "../../review/map";
import { mode, toggleMode } from "../../theme";
import { LOGO, nameParts } from "../brand.ts";
import { type Mounted, mount, parse, parseParts, type Vals, View } from "../dc.ts";
import { int } from "../numbers.ts";
import comptes from "./comptes.html?raw";
import confirme from "./confirme.html?raw";
import frame from "./frame.html?raw";
import journal from "./journal.html?raw";
import matin from "./matin.html?raw";
import regarder from "./regarder.html?raw";
import reglages from "./reglages.html?raw";
import * as W from "./words";

type Account = { id: string; pseudonym: string; created_on: string | null; since: string | null };
type Side = { camera: string; name: string; added: boolean; day: string | null };
type Item = {
  type: "burst" | "removal" | "disagreement" | "duplicate" | "name" | "queue";
  group: "alert" | "request";
  key: string;
  day: string;
  camera: string | null;
  cameras?: string[];
  label: W.Label | null;
  labels?: (W.Label | null)[];
  account: Account | null;
  uuid?: string;
  facts: Record<string, unknown>;
  detail: Record<string, unknown> | null;
  dismiss: { alert: string; subject: string; day: string } | null;
  /** What it shows, sent back by « tout annuler » and « garder »: what came since is left. */
  seen?: string;
};
type Watch = { n: number; items: Item[]; thresholds: Record<string, number> };
type JournalPage = { entries: W.Entry[]; next: string | null; left: number };
type AccountRow = {
  id: string;
  pseudonym: string;
  role: string;
  since: string | null;
  seen?: string;
  disabled: boolean;
  daily_limit: number | null;
  changes: number;
  published: number;
  undone: number;
  on_site_pct: number;
  adds: number;
  modifications: number;
  verifications: number;
  removals: number;
  points: number | null;
  watched: boolean;
  arrived_today: boolean;
  self?: boolean;
  protected?: boolean;
};
/** What a sweep did; `arrived`: what came since it was asked, left alone. */
type Swept = { undone: number; kept: number; arrived?: number };
type AccountList = { accounts: AccountRow[]; total: number; left: number };
type Settings = {
  switches: Record<string, boolean>;
  thresholds: Record<string, number>;
  bounds: Record<string, [number, number]>;
};
type Digest = {
  changes: number;
  undone: number;
  arrived_today: number;
  requests: number;
  alerts: number;
  quiet: boolean;
};
type Click = { stopPropagation(): void; preventDefault(): void };
/** A gesture waiting for « confirmer »: what it will do, in one sentence. */
type Armed = { key: string; say: string; run: () => void };

export type SuiviProps = {
  who: { pseudonym: string; role: W.Role };
  /** The build has the index: the register's reports as a fifth tab. */
  index: boolean;
  /** The register's tab, drawn into `host` (its punk container) by its own module. */
  mountRegistre: (host: HTMLElement) => void;
  /** Signed out, or the session ended (401). */
  signedOut: (ended: boolean) => void;
  logout: () => Promise<void>;
};

/** What could not be read, and why: the summary (the figures) and each tab's lists. */
type Failed = Partial<Record<"summary" | W.Tab, string>>;

type S = {
  tab: W.Tab;
  summary: W.Summary | null;
  watch: Watch | null;
  sel: string | null;
  journal: (JournalPage & { which: string; days: number }) | null;
  accounts: { q: string; rows: AccountRow[]; total: number; left: number } | null;
  account: AccountRow | null;
  panel: "roles" | "limit" | null;
  /** The journal line whose gestures are listed one by one. */
  parts: string | null;
  limit: string | null;
  settings: Settings | null;
  digest: Digest | null;
  digestShown: boolean;
  /** The phone's « ⋯ », open. */
  menu: boolean;
  /** What the map shows: an item's or an account's key; null: no map. */
  mapFor: string | null;
  armed: Armed | null;
  failed: Failed;
  said: string;
  sayErr: boolean;
  busy: boolean;
};

const TAB_PARAM: Record<W.Tab, string> = {
  watch: "a-regarder",
  journal: "journal",
  accounts: "comptes",
  settings: "reglages",
  registre: "registre",
};
const WHICH = ["all", "adds", "changes", "removals", "team"];
const DAYS = [7, 30];
/** Where the detail sits under its list (the phone, and a narrow window): shown by scrolling
 * to it (suivi.css's one-column query). */
const STACKED = `${PHONE_QUERY}, (max-width: 899px)`;
const stacked = () => window.matchMedia(STACKED).matches;
const DETAIL = '[data-go="suivi.detail.h2"]';

/** The tab the address asks (?vue=), among those the role opens. */
export function tabFromUrl(tabs: W.Tab[]): W.Tab {
  const v = new URLSearchParams(window.location.search).get("vue");
  const hit = (Object.keys(TAB_PARAM) as W.Tab[]).find((k) => TAB_PARAM[k] === v);
  return hit && tabs.includes(hit) ? hit : "watch";
}

/** What a refusal says, in the catalogue's words (the API's code when it has one). */
export function errorWord(e: unknown): string {
  if (e instanceof ApiError) {
    const key = `go.suivi.error.${e.code}`;
    return has(key) ? t(key) : t("go.suivi.error.other", { status: e.status });
  }
  if (isNetworkError(e)) return t("go.suivi.error.offline");
  return t("go.suivi.error.other", { status: String(e) });
}

const enc = encodeURIComponent;

/** What a gesture did, and what came since the question, which it left alone. */
const since = (did: string, a: { arrived?: number }): string =>
  [did, W.arrivedWords(a.arrived)].filter(Boolean).join(" ; ");

/** The page's address with `change` applied (null: the parameter dropped). */
function address(change: Record<string, string | null>): string {
  const q = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(change)) {
    if (v === null) q.delete(k);
    else q.set(k, v);
  }
  // « ?matin », not « ?matin= »
  const query = q.toString().replace(/=(?=&|$)/g, "");
  return `${window.location.pathname}${query ? `?${query}` : ""}`;
}

class Suivi extends View<SuiviProps, S> {
  map = new ReviewMap();
  mapData: MapAnswer | null = null;
  root: Element | null = null;
  focusNext: string | null = null;
  searchTimer = 0;
  tabs: W.Tab[];
  /** The subject last drawn: another one starts its detail at the top. */
  shown = "";
  /** Counted at each reading (`refresh`, `showMap`): the last one asked counts, an older answer
   * arriving after it changes nothing. */
  reads = 0;
  maps = 0;

  constructor(props: SuiviProps) {
    super(props);
    this.tabs = W.tabsFor(props.who.role, props.index);
    this.state = {
      tab: tabFromUrl(this.tabs),
      summary: null,
      watch: null,
      sel: null,
      journal: null,
      accounts: null,
      account: null,
      panel: null,
      parts: null,
      limit: null,
      settings: null,
      digest: null,
      digestShown: false,
      menu: false,
      mapFor: null,
      armed: null,
      failed: {},
      said: "",
      sayErr: false,
      busy: false,
    };
  }

  componentDidMount(): void {
    void this.refresh();
    window.addEventListener("popstate", this.onPop);
    this.fromAddress();
  }
  componentWillUnmount(): void {
    window.removeEventListener("popstate", this.onPop);
  }
  onPop = () => {
    this.setState({ tab: tabFromUrl(this.tabs), digestShown: false, mapFor: null, armed: null });
    void this.refresh();
    this.fromAddress();
  };

  /** What the address asks besides the tab: the morning e-mail, or a page the role does not
   * open — said, and taken off the address. */
  fromAddress(): void {
    const q = new URLSearchParams(window.location.search);
    const vue = q.get("vue");
    const admin = this.props.who.role === "admin";
    const reserved = (["accounts", "settings"] as const).find((k) => TAB_PARAM[k] === vue);
    if (!admin && (reserved || q.has("matin"))) {
      history.replaceState(null, "", address({ vue: null, matin: null }));
      const what = reserved ? t(`go.suivi.tab.${reserved}`) : t("go.suivi.digest");
      this.say(t("go.suivi.reserved", { what }), true);
      return;
    }
    if (q.has("matin")) void this.openDigest();
  }

  componentDidUpdate(): void {
    const root = this.root;
    if (!root) return;
    const host = root.querySelector<HTMLElement>('[data-go="suivi.map"]');
    if (host && this.mapData) {
      const fresh = this.map.box.parentElement !== host;
      this.map.mount(host);
      if (fresh) this.map.draw(this.mapData);
    }
    const reg = root.querySelector<HTMLElement>('[data-go="suivi.registre"]');
    if (reg && !reg.firstChild) this.props.mountRegistre(reg);
    // A detail on another subject starts at its top (it scrolls on its own beside its list).
    const subject = `${this.state.tab}:${this.state.sel}:${this.state.account?.id}`;
    if (subject !== this.shown) {
      this.shown = subject;
      root.querySelector<HTMLElement>("[data-detail]")?.scrollTo(0, 0);
    }
    if (this.focusNext) {
      const el = root.querySelector<HTMLElement>(this.focusNext);
      if (el) {
        this.focusNext = null;
        el.focus({ preventScroll: false });
      }
    }
  }

  /** `change` applied and the focus on `target`, even when nothing changes (a row chosen
   * already: no update would come to give it). */
  focusOn(target: string, change: Partial<S>): void {
    const before = this.state;
    this.focusNext = target;
    this.setState(change);
    if (this.state === before) this.componentDidUpdate();
  }

  // --- reading ---------------------------------------------------------------------------

  /** The header, then the open tab's lists (after every gesture too). Each on its own: one
   * that does not answer says so, and never passes for « nothing ». */
  async refresh(): Promise<void> {
    const tab = this.state.tab;
    const ask = ++this.reads;
    const held = this.held();
    const [summary, body] = await Promise.allSettled([
      call<W.Summary>("GET", "/api/review/suivi/summary"),
      this.readTab(tab),
    ]);
    for (const r of [summary, body])
      if (r.status === "rejected" && r.reason instanceof ApiError && r.reason.status === 401)
        return this.props.signedOut(true);
    if (ask !== this.reads) return;
    const failed: Failed = { ...this.state.failed };
    delete failed.summary;
    delete failed[tab];
    const next: Partial<S> = {};
    if (summary.status === "fulfilled") next.summary = summary.value;
    else failed.summary = errorWord(summary.reason);
    if (body.status === "fulfilled") {
      const { account, ...lists } = body.value;
      Object.assign(next, lists);
      if (account !== undefined) Object.assign(next, this.sheetOf(account, held));
      // The item open now: another may have been since the list was asked.
      const items = lists.watch?.items;
      if (items && !items.some((i) => i.key === this.state.sel)) next.sel = items[0]?.key ?? null;
    } else failed[tab] = errorWord(body.reason);
    this.setState({ ...next, failed });
  }

  retry = () => {
    this.setState({ failed: {}, said: "" });
    void this.refresh();
  };

  async readTab(tab: W.Tab): Promise<Partial<S>> {
    const s = this.state;
    if (tab === "watch") {
      return { watch: await call<Watch>("GET", "/api/review/suivi/watch") };
    }
    if (tab === "journal") {
      const which = s.journal?.which ?? "all";
      const days = s.journal?.days ?? 7;
      const page = await call<JournalPage>(
        "GET",
        `/api/review/suivi/journal?filter=${which}&days=${days}`,
      );
      return { journal: { ...page, which, days } };
    }
    if (tab === "accounts") {
      const q = s.accounts?.q ?? "";
      const list = await call<AccountList>(
        "GET",
        `/api/review/suivi/accounts?scope=${q ? `all&q=${enc(q)}` : "active"}`,
      );
      const first = list.accounts[0]?.id ?? null;
      // The account open stays open, unless a search no longer holds it.
      const open = this.state.account?.id;
      const id = open && (!q || list.accounts.some((a) => a.id === open)) ? open : first;
      const account = await this.readAccount(id, first);
      return { accounts: { q, rows: list.accounts, total: list.total, left: list.left }, account };
    }
    if (tab === "settings")
      return { settings: await call<Settings>("GET", "/api/review/suivi/settings") };
    return {};
  }

  /** An account's sheet; `other`'s when it is gone (deleted meanwhile). */
  async readAccount(id: string | null, other: string | null): Promise<AccountRow | null> {
    if (!id) return null;
    try {
      return await call<AccountRow>("GET", `/api/review/suivi/account?id=${enc(id)}`);
    } catch (e) {
      if (!(e instanceof ApiError && e.code === "unknown_account") || other === id) throw e;
      return this.readAccount(other, null);
    }
  }

  /** What is open on « comptes »: the account, its panel, the limit typed, the question asked,
   * the map. */
  held(): unknown[] {
    const { account, panel, limit, armed, mapFor } = this.state;
    return [account?.id, panel, limit, armed, mapFor];
  }

  /** An account's sheet as just read, asked while `held` was open. The one shown keeps all that
   * was opened or typed on it; another takes its place, closed, only if nothing was since. */
  sheetOf(account: AccountRow | null, held: unknown[]): Partial<S> {
    const shown = this.state.account;
    if (shown && account?.id === shown.id) return { account };
    if (this.held().some((v, i) => v !== held[i])) return {};
    return { account, panel: null, mapFor: null, limit: null, armed: null };
  }

  fail(e: unknown): void {
    if (e instanceof ApiError && e.status === 401) {
      this.props.signedOut(true);
      return;
    }
    this.say(errorWord(e), true);
  }

  say(text: string, error = false): void {
    // Emptied first: the same words said twice are said again.
    this.setState({ said: "" });
    queueMicrotask(() => this.setState({ said: text, sayErr: error }));
  }

  /** A gesture: the API's call (the password asked again when it answers 403 reauth), then
   * what it did said (from its answer when the words count something), and everything read
   * again. `after`: what the page forgets before reading (a deleted account). */
  async act<T>(
    run: () => Promise<T>,
    done: string | ((answer: T) => string),
    after?: () => void,
  ): Promise<void> {
    if (this.state.busy) return;
    this.setState({ busy: true, armed: null });
    try {
      const answer = await withReauth(run);
      after?.();
      this.say(typeof done === "string" ? done : done(answer));
    } catch (e) {
      if (e instanceof Cancelled) this.say(t("go.suivi.cancelled"));
      else if (e instanceof ApiError && e.status === 401) return this.props.signedOut(true);
      else this.say(errorWord(e), true);
    } finally {
      this.setState({ busy: false });
    }
    await this.refresh();
    // The button pressed may be gone with its row: the reader stays on what was said.
    if (document.activeElement === document.body)
      this.root
        ?.querySelector<HTMLElement>('[data-go="suivi.say"]')
        ?.focus({ preventScroll: true });
  }

  post =
    <T>(path: string, body: unknown) =>
    () =>
      call<T>("POST", `/api/review/${path}`, body);

  // --- confirming ------------------------------------------------------------------------

  /** Say what `run` will do, under the button that asked, and wait. `key` names that button
   * (its data-arm): « annuler » and Escape give it the focus back. */
  arm(key: string, say: string, run: () => void): void {
    this.focusNext = '[data-go="suivi.confirm.yes"]';
    this.setState({ armed: { key, say, run }, said: "" });
  }

  disarm = (): void => {
    const key = this.state.armed?.key;
    if (!key) return;
    this.focusNext = `[data-arm="${CSS.escape(key)}"]`;
    this.setState({ armed: null });
  };

  /** The confirmation of `key`, for the template (a list of one or none). */
  asked(key: string) {
    const a = this.state.armed;
    if (a?.key !== key) return [];
    return [
      {
        // a click on the sentence is not a click on the row under it
        stop: (e: Click) => e.stopPropagation(),
        say: a.say,
        yes: t("go.suivi.confirm.yes"),
        no: t("go.suivi.confirm.no"),
        run: (e: Click) => {
          e.stopPropagation();
          a.run();
        },
        cancel: (e: Click) => {
          e.stopPropagation();
          this.disarm();
        },
      },
    ];
  }

  go(tab: W.Tab): void {
    if (tab === this.state.tab && !this.state.digestShown) return;
    const vue = tab === "watch" ? null : TAB_PARAM[tab];
    history.pushState(null, "", address({ vue, matin: null }));
    this.setState({ tab, digestShown: false, mapFor: null, panel: null, armed: null, said: "" });
    void this.refresh();
  }

  async showMap(key: string, query: string): Promise<void> {
    const ask = ++this.maps;
    if (this.state.mapFor === key) {
      this.setState({ mapFor: null });
      return;
    }
    try {
      const data = await call<MapAnswer>("GET", `/api/review/suivi/map?${query}`);
      if (ask !== this.maps) return;
      this.mapData = data;
      // A new answer: drawn again once its host is in the page.
      this.map.box.remove();
      this.setState({ mapFor: key });
    } catch (e) {
      this.fail(e);
    }
  }

  async openDigest(): Promise<void> {
    try {
      const digest = await call<Digest>("GET", "/api/review/suivi/digest");
      this.focusNext = '[data-go="suivi.digest.h2"]';
      this.setState({ digest, digestShown: true });
    } catch (e) {
      this.fail(e);
    }
  }

  closeDigest(): void {
    history.pushState(null, "", address({ matin: null }));
    this.focusNext = '[data-go="suivi.digest-link"]';
    this.setState({ digestShown: false });
  }

  // --- the frame ---------------------------------------------------------------------------

  renderVals(): Vals {
    const s = this.state;
    const sum = s.summary;
    const name = t("app.name");
    const parts = nameParts(name);
    const admin = this.props.who.role === "admin";
    const counts: Partial<Record<W.Tab, number | undefined>> = {
      watch: sum?.watch.n,
      accounts: sum?.accounts.active,
    };
    const waiting = t(s.failed.summary ? "go.suivi.unknown" : "go.suivi.loading");
    const read = {
      watch: s.watch,
      journal: s.journal,
      accounts: s.accounts,
      settings: s.settings,
      registre: true,
    }[s.tab];
    // a list that never came draws no empty card: the line under the tabs says why
    const lost = read === null && !!(s.failed[s.tab] ?? s.failed.summary);
    const shown = (tab: W.Tab) => s.tab === tab && !lost;
    return {
      rootCls: s.said ? "said" : "",
      key: (e: { key: string }) => {
        if (e.key !== "Escape") return;
        if (s.armed) this.disarm();
        else if (s.menu) {
          this.focusNext = '[data-go="suivi.menu"]';
          this.setState({ menu: false });
        }
      },
      brandLabel: t("go.suivi.brand", { name }),
      brandA: parts.first,
      brandB: parts.last,
      logo: LOGO[mode()],
      bar: this.barVals(),
      themeLabel: t(mode() === "dark" ? "go.suivi.theme.light" : "go.suivi.theme.dark"),
      toggleTheme: () => {
        toggleMode();
        this.setState({ said: s.said });
        this.mapData && this.map.draw(this.mapData);
      },
      logoutWord: t("go.suivi.logout"),
      logout: () => void this.props.logout(),
      crumb: t("go.suivi.crumb"),
      title: t("go.suivi.title"),
      whoLine: t("go.suivi.who", { role: W.roleWord(sum?.role ?? this.props.who.role) }),
      digest: {
        link: admin,
        href: address({ matin: "" }),
        word: t("go.suivi.digest"),
        shown: s.digestShown,
        open: (e: Click) => {
          e.preventDefault();
          if (s.digestShown) return this.closeDigest();
          history.pushState(null, "", address({ matin: "" }));
          void this.openDigest();
        },
      },
      figs: sum
        ? W.figures(sum)
        : ["watch", "changes", "on_site", "accounts"].map((k) => ({
            lab: t(`go.suivi.fig.${k}`),
            num: waiting,
            cls: "num t1",
            sub: "",
          })),
      tabsLabel: t("go.suivi.tabs"),
      tabs: this.tabs.map((id) => {
        const n = counts[id];
        return {
          id,
          word: t(`go.suivi.tab.${id}`),
          count: n == null ? "" : t("go.suivi.tab.count", { n }),
          cls: id === s.tab ? "on" : "",
          pressed: id === s.tab,
          go: () => this.go(id),
        };
      }),
      said: s.said,
      sayCls: s.sayErr ? "err" : "",
      state: this.reading(s.tab, read),
      show: {
        watch: shown("watch"),
        journal: shown("journal"),
        accounts: shown("accounts"),
        settings: shown("settings"),
        registre: s.tab === "registre",
      },
      m: s.digestShown && s.digest ? this.digestVals(s.digest) : null,
      w: s.tab === "watch" ? this.watchVals() : null,
      j: s.tab === "journal" ? this.journalVals() : null,
      c: s.tab === "accounts" ? this.accountsVals() : null,
      r: s.tab === "settings" ? this.settingsVals() : null,
    };
  }

  /** The top bar's way to the rest of the site (the board's: the search, « mon compte »; the
   * phone's « ⋯ »): this page is apart, each is a link to the map's own address. */
  barVals() {
    const open = this.state.menu;
    return {
      search: t("go.shell.search"),
      about: t("go.shell.about"),
      account: t("go.shell.account"),
      menu: t("go.suivi.bar.menu"),
      menuLabel: t("go.shell.menu_label"),
      open,
      closed: !open,
      toggle: () => {
        // The focus into the list: Safari gives none to a button, and Escape is heard here.
        if (!open) this.focusNext = '[data-go="suivi.menu.link"]';
        this.setState({ menu: !open });
      },
      links: [
        { id: "search", href: "/?q=", word: t("go.shell.menu.search") },
        { id: "account", href: "/?compte", word: t("go.shell.menu.account") },
        { id: "about", href: "/?projet", word: t("go.shell.menu.about") },
        { id: "legal", href: "/?page=mentions-legales", word: t("go.shell.menu.legal") },
        { id: "map", href: "/", word: t("go.suivi.bar.map") },
      ],
      theme: t("go.shell.menu.theme"),
    };
  }

  /** What a tab says before its lists: « … » while they are on their way; why and
   * « réessayer » when they did not come (and over a list gone stale). */
  reading(tab: W.Tab, data: unknown) {
    const why = this.state.failed[tab] ?? this.state.failed.summary;
    return {
      loading: data === null && !why ? t("go.suivi.loading") : "",
      failed: why
        ? [
            {
              why: t(data === null ? "go.suivi.read_failed" : "go.suivi.read_stale", { why }),
              word: t("go.suivi.retry"),
              run: this.retry,
            },
          ]
        : [],
    };
  }

  digestVals(d: Digest) {
    return {
      title: t("go.suivi.digest"),
      close_word: t("go.suivi.digest.close"),
      close: (e: Click) => {
        e.preventDefault();
        this.closeDigest();
      },
      lead: t(d.quiet ? "go.suivi.digest.quiet" : "go.suivi.digest.lead"),
      facts: [
        { dt: t("go.suivi.digest.changes"), dd: int(d.changes), cls: "g" },
        { dt: t("go.suivi.digest.undone"), dd: int(d.undone), cls: "" },
        { dt: t("go.suivi.digest.requests"), dd: int(d.requests), cls: "" },
        { dt: t("go.suivi.digest.alerts"), dd: int(d.alerts), cls: "" },
      ],
      foot: t("go.suivi.digest.never_sent"),
    };
  }

  // --- « à regarder » ------------------------------------------------------------------------

  watchVals() {
    const s = this.state;
    const w = s.watch;
    const today = s.summary?.day ?? "";
    const items = w?.items ?? [];
    const sel = items.find((i) => i.key === s.sel) ?? null;
    return {
      title: w ? t("go.suivi.watch.title", { n: w.n }) : t("go.suivi.tab.watch"),
      empty: w && !items.length ? t("go.suivi.watch.empty") : "",
      items: items.map((it) => this.itemRow(it, it.key === s.sel, today)),
      detail: sel ? this.itemDetail(sel, today, w?.thresholds ?? {}) : null,
    };
  }

  select(it: Item, focus: boolean): void {
    const next = {
      sel: it.key,
      mapFor: this.state.mapFor === it.key ? it.key : null,
      armed: null,
      said: "",
    };
    if (focus || stacked()) this.focusOn(DETAIL, next);
    else this.setState(next);
  }

  itemRow(it: Item, on: boolean, today: string) {
    const f = it.facts;
    const who = it.account?.pseudonym ?? t("go.suivi.anonymous");
    const place = W.placeWord(it.label);
    const open = (e: { currentTarget: Element; stopPropagation(): void }) => {
      e.stopPropagation();
      this.select(it, e.currentTarget.tagName === "BUTTON");
    };
    const arm = (id: string) => `row:${it.key}:${id}`;
    const A = (id: string, run: () => void) => ({
      id,
      word: t(`go.suivi.act.${id}`),
      arm: arm(id),
      run: (e: Click) => {
        e.stopPropagation();
        run();
      },
    });
    let title = "";
    let sub = "";
    let acts: ReturnType<typeof A>[] = [];
    if (it.type === "burst") {
      const adds = Number(f.adds ?? 0);
      const n = Number(f.changes ?? 0);
      const day = W.dayWord(it.day, today);
      title =
        adds === n
          ? t("go.suivi.watch.burst.adds", { n, day })
          : t("go.suivi.watch.burst.changes", { n, day });
      const created = it.account?.created_on
        ? W.dayWord(it.account.created_on, today)
        : t("go.suivi.unread");
      const onSite = Number(f.on_site ?? 0);
      sub = [
        who,
        t("go.suivi.watch.created", { day: created }),
        onSite ? t("go.suivi.watch.on_site_n", { n: onSite }) : t("go.suivi.watch.none_on_site"),
      ].join(" · ");
      acts = [
        A("see", () => this.seeItem(it)),
        A("sweep", () => this.sweepDay(it, false, arm("sweep"), today)),
      ];
    } else if (it.type === "removal") {
      title = W.placeWord(it.label, true);
      sub = t("go.suivi.watch.removal.by", {
        n: Number(f.people ?? 0),
        where: W.whereWord(Number(f.on_site ?? 0), Number(f.remote ?? 0)),
      });
      acts = [
        A("remove", () => this.removal(it, "grant", arm("remove"))),
        A("keep", () => this.removal(it, "refuse", arm("keep"))),
      ];
    } else if (it.type === "disagreement") {
      const days = Math.max(1, W.daysBetween(String(f.first_day ?? it.day), it.day) + 1);
      // A sentence a line: « nom changé », « forme changée ».
      title = t(`go.suivi.watch.disagreement.${W.lineKey(String(f.line))}`, {
        n: Number(f.changes ?? 0),
        days,
      });
      const values = ((f.values as unknown[]) ?? []).map((v) => W.valueWord(String(f.line), v));
      sub = [
        place,
        values.join(" ↔ "),
        t("go.suivi.accounts_n", { n: Number(f.accounts ?? 0) }),
      ].join(" · ");
      acts = [A("settle", () => this.select(it, true))];
    } else if (it.type === "duplicate") {
      title = t("go.suivi.watch.duplicate", { m: Math.round(Number(f.m ?? 0)) });
      sub = [place, t("go.suivi.accounts_n", { n: Number(f.accounts ?? 0) })].join(" · ");
      // Which of the two stays is chosen in the detail.
      acts = [A("merge", () => this.select(it, true))];
    } else if (it.type === "name") {
      title = t("go.suivi.watch.name", { name: String(f.name ?? "") });
      sub = [t(`go.suivi.watch.name.${f.again ? "again" : "maybe"}`), place].join(" · ");
      acts = [
        A("refuse", () => this.name(it, "refuse", arm("refuse"))),
        A("let", () => this.name(it, "keep", arm("let"))),
      ];
    } else {
      const pieces = (f.pieces as { kind: string }[]) ?? [];
      title = pieces.map((p) => t(`go.suivi.piece.${p.kind}`)).join(", ") || t("go.suivi.unread");
      sub = [who, place, W.dayWord(String(f.first_day ?? it.day), today)].join(" · ");
      acts = [
        ...(f.publishable ? [A("accept", () => this.queue(it, "publish"))] : []),
        A("refuse", () => this.queue(it, "refuse")),
      ];
    }
    const ask = acts.flatMap((a) => this.asked(a.arm));
    return {
      key: it.key,
      type: it.type,
      // the camera the row is about (a bench's hook; « » for an account's burst)
      camera: it.camera ?? "",
      cls: on ? "on" : "",
      on,
      tag: t(`go.suivi.type.${it.type}`),
      tgCls: it.type === "burst" ? "a" : "",
      title,
      sub,
      acts: ask.length ? [] : acts,
      ask,
      open,
    };
  }

  itemDetail(it: Item, today: string, th: Record<string, number>) {
    const f = it.facts;
    const d = (it.detail ?? {}) as Record<string, unknown>;
    const who = it.account?.pseudonym ?? t("go.suivi.anonymous");
    const place = W.placeWord(it.label, true);
    const arm = (id: string) => `detail:${it.key}:${id}`;
    const fact = (dt: string, dd: string | number, cls = "", style = "") => ({
      dt: t(`go.suivi.fact.${dt}`),
      dd: typeof dd === "number" ? int(dd) : dd,
      cls,
      style,
    });
    // One filled button in the view: the main action, unless a confirmation is waiting.
    const O = (id: string, word: string, pri: boolean, run: () => void) => ({
      id,
      word,
      arm: arm(id),
      cls: pri && !this.state.armed ? "pri" : "",
      run,
    });
    const base = {
      type: it.type,
      title: "",
      lead: "",
      facts: [] as ReturnType<typeof fact>[],
      rows: null as { name: string; n: string }[] | null,
      acts: [] as ReturnType<typeof O>[],
      ask: [] as ReturnType<Suivi["asked"]>,
      foot: "",
      ...this.backVals(`[data-key="${CSS.escape(it.key)}"] [data-go="suivi.watch.open"]`),
      mapWord: t("go.suivi.on_map"),
      showMap: (e: Click) => {
        e.preventDefault();
        this.seeItem(it);
      },
      map: this.state.mapFor === it.key,
    };
    const normal = it.dismiss
      ? [O("dismiss", t("go.suivi.act.dismiss"), false, () => this.dismiss(it))]
      : [];
    if (it.type === "burst") {
      const byWhat = (d.by_what as Record<string, number> | undefined) ?? {};
      const changes = Number(d.changes ?? f.changes ?? 0);
      const adds = Number(byWhat.add ?? 0);
      const communes = (d.communes as { commune: string | null; n: number }[]) ?? [];
      const confirmed = Number(d.confirmed ?? 0);
      const created = it.account?.created_on
        ? W.dayWord(it.account.created_on, today)
        : t("go.suivi.unread");
      base.title = t("go.suivi.detail.title", { type: t("go.suivi.type.burst"), what: who });
      base.lead = W.burstLead({
        created,
        day: W.dayWord(it.day, today),
        changes,
        byWhat,
        onSite: Number(d.on_site ?? 0),
        communes: communes.map((c) => c.commune),
      });
      base.facts = [
        adds === changes ? fact("adds", adds, "g") : fact("changes", changes, "g"),
        fact("on_site", t("go.suivi.pct", { pct: Number(d.on_site_pct ?? 0) })),
        fact(
          "commune",
          communes.length > 1
            ? t("go.suivi.communes_n", { n: communes.length })
            : (W.communeWord(communes[0]?.commune) ?? t("go.suivi.unread")),
          "",
          "font-size:20px",
        ),
        fact("confirmed", confirmed),
      ];
      base.rows = W.streetRows((d.streets as { street: string | null; n: number }[]) ?? []).map(
        (r) => ({ name: r.name, n: int(r.n) }),
      );
      const perDay = th.burst_per_day;
      base.acts = [
        O(
          "sweep_keep",
          confirmed ? t("go.suivi.act.sweep_keep", { n: confirmed }) : t("go.suivi.act.sweep"),
          true,
          () => this.sweepDay(it, true, arm("sweep_keep"), today),
        ),
        ...(perDay && it.account
          ? [
              O("limit", t("go.suivi.act.limit", { n: perDay }), false, () =>
                this.limit(it.account as Account, perDay, arm("limit")),
              ),
            ]
          : []),
        ...normal,
      ];
      base.foot = t("go.suivi.burst.foot", { n: Number(d.published ?? 0) });
    } else if (it.type === "removal") {
      base.title = t("go.suivi.detail.title", {
        type: t("go.suivi.type.removal"),
        what: W.placeWord(it.label),
      });
      base.facts = [
        fact("people", Number(f.people ?? 0)),
        fact("on_site_people", Number(f.on_site ?? 0)),
        fact("remote_people", Number(f.remote ?? 0)),
        fact("since", W.dayWord(String(f.first_day ?? it.day), today), "", "font-size:20px"),
      ];
      base.acts = [
        O("remove", t("go.suivi.act.remove"), Number(f.on_site ?? 0) > 0, () =>
          this.removal(it, "grant", arm("remove")),
        ),
        O("keep", t("go.suivi.act.keep"), false, () => this.removal(it, "refuse", arm("keep"))),
      ];
      base.foot = t("go.suivi.removal.foot");
    } else if (it.type === "disagreement") {
      const line = String(f.line);
      const rows =
        (d.rows as { uuid: string; value: unknown; day: string; by: string | null }[]) ?? [];
      base.title = t("go.suivi.detail.title", {
        type: t("go.suivi.type.disagreement"),
        what: W.lineWord(line),
      });
      base.facts = [
        fact("changes", Number(f.changes ?? 0), "g"),
        fact("accounts", Number(f.accounts ?? 0)),
        fact("place", place, "", "font-size:20px"),
        fact("since", W.dayWord(String(f.first_day ?? it.day), today), "", "font-size:20px"),
      ];
      base.rows = rows.map((r) => ({
        name: `${W.valueWord(line, r.value)} · ${r.by ?? t("go.suivi.anonymous")}`,
        n: W.dayWord(r.day, today),
      }));
      // « garder » a value: its latest change kept, the others of the 7 days undone.
      const latest = new Map<string, string>();
      for (const r of rows) latest.set(W.valueWord(line, r.value), r.uuid);
      base.acts = [
        ...[...latest].map(([value, uuid]) => {
          const key = arm(`settle:${uuid}`);
          const word = t("go.suivi.act.settle_keep", { value });
          return {
            ...O("settle", word, false, () =>
              this.arm(
                key,
                t("go.suivi.confirm.settle", { value, line: W.lineWord(line) }),
                () =>
                  void this.act(
                    this.post<{ arrived?: number }>("suivi/settle", {
                      camera: it.camera,
                      line,
                      keep: uuid,
                      seen: it.seen,
                    }),
                    (a) => since(t("go.suivi.done.settle", { value }), a),
                  ),
              ),
            ),
            arm: key,
          };
        }),
        ...normal,
      ];
      base.foot = t("go.suivi.settle.foot");
    } else if (it.type === "duplicate") {
      const sides = (f.sides as Side[]) ?? [];
      base.title = t("go.suivi.detail.title", {
        type: t("go.suivi.type.duplicate"),
        what: W.placeWord(it.label),
      });
      base.facts = [
        fact("gap", t("go.suivi.metres", { m: Math.round(Number(f.m ?? 0)) })),
        fact("accounts", Number(f.accounts ?? 0)),
        fact("place", place, "", "font-size:20px"),
        fact(
          "said_distinct",
          t(f.said_distinct ? "go.suivi.said_distinct.yes" : "go.suivi.said_distinct.no"),
          "",
          "font-size:20px",
        ),
      ];
      base.rows = sides.map((c, i) => {
        const kind = `go.suivi.shape.${it.labels?.[i]?.kind}`;
        return {
          name: [
            c.name,
            has(kind) ? t(kind) : t("go.suivi.unread"),
            c.added
              ? t("go.suivi.side.added", { day: c.day ? W.dayWord(c.day, today) : "" })
              : t("go.suivi.side.osm"),
          ].join(" · "),
          n: "",
        };
      });
      // Only an added camera can go (the API's rule): a choice when both were added.
      base.acts = [
        ...sides.flatMap((keep) => {
          const drop = sides.find((c) => c !== keep);
          if (!drop?.added) return [];
          const key = arm(`merge:${keep.camera}`);
          const names = { keep: keep.name, drop: drop.name };
          return [
            {
              ...O("merge", t("go.suivi.act.keep_one", { name: keep.name }), false, () =>
                this.arm(
                  key,
                  t("go.suivi.confirm.merge", names),
                  () =>
                    void this.act(
                      this.post("suivi/merge", { keep: keep.camera, drop: drop.camera }),
                      t("go.suivi.done.merge", names),
                    ),
                ),
              ),
              arm: key,
            },
          ];
        }),
        ...normal,
      ];
      base.foot = t("go.suivi.merge.foot");
    } else if (it.type === "name") {
      base.title = t("go.suivi.detail.title", {
        type: t("go.suivi.type.name"),
        what: String(f.name ?? ""),
      });
      base.facts = [
        fact("name", String(f.name ?? ""), "", "font-size:20px"),
        fact("source", t(`go.suivi.name.${f.source === "add" ? "add" : "rename"}`)),
        fact("state", t(f.held ? "go.suivi.name.held" : "go.suivi.name.published")),
        fact("who", who, "", "font-size:20px"),
      ];
      base.acts = [
        O("refuse", t("go.suivi.act.refuse"), true, () => this.name(it, "refuse", arm("refuse"))),
        O("let", t("go.suivi.act.let"), false, () => this.name(it, "keep", arm("let"))),
      ];
    } else {
      const pieces = (f.pieces as Record<string, unknown>[]) ?? [];
      base.title = t("go.suivi.detail.title", { type: t("go.suivi.type.queue"), what: who });
      base.facts = [
        fact("pieces", pieces.length),
        fact("on_site", t(f.on_site ? "go.suivi.yes" : "go.suivi.no")),
        fact("place", place, "", "font-size:20px"),
        fact("since", W.dayWord(String(f.first_day ?? it.day), today), "", "font-size:20px"),
      ];
      base.rows = pieces.map((p) => ({ name: W.pieceWord(p), n: "" }));
      base.acts = [
        ...(f.publishable
          ? [O("accept", t("go.suivi.act.accept"), true, () => this.queue(it, "publish"))]
          : []),
        O("refuse", t("go.suivi.act.refuse"), !f.publishable, () => this.queue(it, "refuse")),
      ];
      base.foot = t("go.suivi.queue.foot");
    }
    if (!it.camera && it.type !== "burst") base.mapWord = "";
    base.ask = base.acts.flatMap((a) => this.asked(a.arm));
    if (base.ask.length) base.acts = [];
    return base;
  }

  /** « ← la liste »: from a detail placed under its list (a phone, a narrow window) back to
   * its row, `row`; hidden beside it (suivi.css). */
  backVals(row: string) {
    return {
      backWord: t("go.suivi.back"),
      back: () => this.focusOn(row, { armed: null }),
    };
  }

  seeItem(it: Item): void {
    this.setState({ sel: it.key, armed: null });
    if (stacked()) this.focusNext = DETAIL;
    const q =
      it.type === "burst" && it.account
        ? `account=${enc(it.account.id)}&day=${it.day}`
        : `cameras=${enc((it.cameras ?? [it.camera]).filter(Boolean).join(","))}`;
    void this.showMap(it.key, q);
  }

  sweepDay(it: Item, keepConfirmed: boolean, key: string, today: string): void {
    const account = it.account;
    if (!account) return;
    const d = (it.detail ?? {}) as Record<string, unknown>;
    const kept = keepConfirmed ? Number(d.confirmed ?? 0) : 0;
    this.arm(
      key,
      t(kept ? "go.suivi.confirm.sweep_day_keep" : "go.suivi.confirm.sweep_day", {
        n: Number(d.published ?? 0) - kept,
        kept,
        of: W.ofWord(account.pseudonym),
        day: W.dayWord(it.day, today),
      }),
      () =>
        void this.act(
          this.post<Swept>("suivi/sweep", {
            account: account.id,
            day: it.day,
            keep_confirmed: keepConfirmed,
            seen: it.seen,
          }),
          (a) => this.sweptWord(account.pseudonym, a),
        ),
    );
  }

  sweptWord(who: string, a: Swept): string {
    const did = t(a.kept ? "go.suivi.done.sweep_kept" : "go.suivi.done.sweep", {
      of: W.ofWord(who),
      n: a.undone,
      kept: a.kept,
    });
    return since(did, a);
  }

  removal(it: Item, decision: "grant" | "refuse", key: string): void {
    const run = () =>
      void this.act(
        this.post("suivi/removal", { camera: it.camera, decision }),
        t(`go.suivi.done.removal.${decision}`),
      );
    if (decision === "refuse") run();
    else this.arm(key, t("go.suivi.confirm.remove", { place: W.placeWord(it.label, true) }), run);
  }

  name(it: Item, decision: "refuse" | "keep", key: string): void {
    const run = () =>
      void this.act(
        this.post("suivi/name", { uuid: it.uuid, decision }),
        t(`go.suivi.done.name.${decision}`),
      );
    // The refusal is the text's, whatever lines say it: the name the camera bears, one its
    // history alone still writes, or one nobody reads yet.
    const shown = it.facts.shown;
    const say = `go.suivi.confirm.name${shown === "name" ? "" : shown ? "_history" : "_held"}`;
    const vars = { name: String(it.facts.name ?? ""), times: Number(it.facts.times ?? 1) };
    if (decision === "keep") run();
    else this.arm(key, t(say, vars), run);
  }

  queue(it: Item, decision: "publish" | "refuse"): void {
    void this.act(
      this.post("suivi/queue", { uuid: it.uuid, decision }),
      t(`go.suivi.done.queue.${decision}`),
    );
  }
  dismiss(it: Item): void {
    void this.act(this.post("suivi/dismiss", it.dismiss), t("go.suivi.done.dismiss"));
  }

  limit(a: { id: string; pseudonym: string }, perDay: number | null, key: string): void {
    const run = () =>
      void this.act(
        this.post("suivi/limit", { account: a.id, per_day: perDay }),
        perDay == null
          ? t("go.suivi.done.unlimit", { who: a.pseudonym })
          : t("go.suivi.done.limit", { who: a.pseudonym, n: perDay }),
        // the field keeps what was saved while the account is read again
        () => this.setState({ limit: perDay == null ? "" : String(perDay) }),
      );
    // Lifting a limit takes nothing away.
    if (perDay == null) run();
    else this.arm(key, t("go.suivi.confirm.limit", { who: a.pseudonym, n: perDay }), run);
  }

  // --- journal -------------------------------------------------------------------------------

  journalVals() {
    const s = this.state;
    const j = s.journal;
    const today = s.summary?.day ?? "";
    const which = j?.which ?? "all";
    const days = j?.days ?? 7;
    const setView = (next: { which?: string; days?: number }) => {
      this.setState({
        journal: { entries: j?.entries ?? [], next: null, left: 0, which, days, ...next },
        armed: null,
        said: "",
      });
      void this.refresh();
    };
    return {
      title: t("go.suivi.journal.title"),
      whichLabel: t("go.suivi.journal.which"),
      daysLabel: t("go.suivi.journal.days"),
      which: WHICH.map((id) => ({
        id,
        word: t(`go.suivi.journal.filter.${id}`),
        on: id === which,
        cls: id === which ? "on" : "",
        go: () => setView({ which: id }),
      })),
      days: DAYS.map((n) => ({
        id: String(n),
        word: t("go.suivi.journal.days_n", { n }),
        on: n === days,
        cls: n === days ? "on" : "",
        go: () => setView({ days: n }),
      })),
      head: {
        day: t("go.suivi.journal.head.day"),
        who: t("go.suivi.journal.head.who"),
        what: t("go.suivi.journal.head.what"),
        where: t("go.suivi.journal.head.where"),
        act: t("go.suivi.journal.head.act"),
      },
      rows: (j?.entries ?? []).map((e) => this.entryRow(e, today)),
      empty: j && !j.entries.length ? t("go.suivi.journal.empty") : "",
      more: j?.left ? t("go.suivi.journal.more", { n: j.left }) : "",
      loadMore: () => void this.moreJournal(),
    };
  }

  async moreJournal(): Promise<void> {
    const j = this.state.journal;
    if (!j?.next) return;
    try {
      const page = await call<JournalPage>(
        "GET",
        `/api/review/suivi/journal?filter=${j.which}&days=${j.days}&before=${j.next}`,
      );
      // Read again or filtered meanwhile: this page follows a list no longer there.
      if (this.state.journal !== j) return;
      this.setState({
        journal: {
          ...j,
          entries: [...j.entries, ...page.entries],
          next: page.next,
          left: page.left,
        },
      });
    } catch (e) {
      this.fail(e);
    }
  }

  entryRow(e: W.Entry, today: string) {
    const what = W.whatWords(e);
    const action = W.entryAction(e);
    const key = `journal:${e.key}`;
    const run = () => {
      if (action) this.askEntry(key, action, e);
    };
    const ask = this.asked(key);
    return {
      key: e.key,
      arm: key,
      type: e.type,
      // what the line records (the team's action, or what a contributor did): a bench's hook
      action: (e.type === "team" ? e.action : e.what) ?? "",
      day: W.dayWord(e.day, today),
      who: W.whoWord(e),
      text: what.text,
      prior: what.prior,
      after: what.after,
      note: W.stateNote(e),
      where: W.whereEntry(e),
      // several gestures on the line: « tout défaire »
      act:
        action && !ask.length
          ? t(`go.suivi.journal.act.${action === "reverse" && e.parts ? "group_undo" : action}`)
          : "",
      actId: action ?? "",
      cls: ask.length ? "asking" : "",
      ask,
      run,
      parts: this.partsVals(e),
    };
  }

  /** Every gesture of the journal says what it will do and waits for « confirmer »: each
   * takes something away, publishes something, or both (« rétablir » a removal takes a
   * camera off the map). */
  askEntry(key: string, action: NonNullable<ReturnType<typeof W.entryAction>>, e: W.Entry): void {
    const [path, body]: [string, unknown] =
      action === "group_undo" || action === "group_restore"
        ? [
            "suivi/group",
            { key: e.key, action: action === "group_undo" ? "undo" : "restore", seen: e.seen },
          ]
        : action === "undo"
          ? ["suivi/undo", { uuids: [e.uuid], why: "team" }]
          : action === "restore"
            ? ["suivi/restore", { uuids: [e.uuid] }]
            : ["suivi/reverse", { seqs: e.seqs }];
    this.arm(
      key,
      W.askWords(action, e, e.action),
      () =>
        void this.act(this.post<W.Did & { n?: number }>(path, body), (a) =>
          // a group's answer counts them as `n`
          W.doneWords({
            ...a,
            ...(action === "group_undo" ? { undone: a.n } : {}),
            ...(action === "group_restore" ? { restored: a.n } : {}),
          }),
        ),
    );
  }

  /** A team line of several gestures: « les n gestes, un par un → » lists them, each with its
   * own « défaire » (null: a line of one). */
  partsVals(e: W.Entry) {
    if (!e.parts?.length) return null;
    const open = this.state.parts === e.key;
    const arm = `parts:${e.key}`;
    return {
      arm,
      open,
      word: open
        ? t("go.suivi.journal.parts_close")
        : t("go.suivi.journal.parts", { n: e.parts.length + (e.parts_left ?? 0) }),
      toggle: () => this.setState({ parts: open ? null : e.key, armed: null }),
      left: open && e.parts_left ? t("go.suivi.journal.parts_left", { n: e.parts_left }) : "",
      rows: (open ? e.parts : []).map((p) => {
        const one: W.Entry = { ...e, ...p, key: `t${p.seqs.join("-")}` };
        const key = `journal:${one.key}`;
        const action = W.entryAction(one);
        const ask = this.asked(key);
        return {
          key: one.key,
          arm: key,
          text: W.teamWords(one),
          where: W.aboutWhere(p),
          act: action && !ask.length ? t(`go.suivi.journal.act.${action}`) : "",
          cls: ask.length ? "asking" : "",
          ask,
          run: () => action && this.askEntry(key, action, one),
        };
      }),
    };
  }

  // --- comptes -------------------------------------------------------------------------------

  accountsVals() {
    const s = this.state;
    const list = s.accounts;
    const a = s.account;
    const active = s.summary?.accounts.active;
    return {
      title:
        active == null ? t("go.suivi.tab.accounts") : t("go.suivi.accounts.title", { n: active }),
      searchLabel: t("go.suivi.accounts.search"),
      searchHint: t("go.suivi.accounts.search_hint"),
      q: list?.q ?? "",
      search: (e: { value: string }) => {
        const q = e.value.slice(0, 64);
        window.clearTimeout(this.searchTimer);
        this.searchTimer = window.setTimeout(() => {
          this.setState({
            accounts: { q, rows: list?.rows ?? [], total: list?.total ?? 0, left: list?.left ?? 0 },
            armed: null,
            said: "",
          });
          void this.refresh();
        }, 250);
      },
      empty: list && !list.rows.length ? t("go.suivi.accounts.empty") : "",
      rows: (list?.rows ?? []).map((r) => {
        const on = r.id === a?.id;
        return {
          id: r.id,
          cls: on ? "on" : "",
          on,
          name: r.pseudonym,
          sub: r.arrived_today
            ? t("go.suivi.accounts.arrived")
            : `${W.roleWord(r.role)} · ${W.monthWord(r.since)}`,
          state: W.accessWords(r),
          n: int(r.changes),
          undone: r.watched
            ? t("go.suivi.accounts.watched")
            : t("go.suivi.accounts.undone", { n: r.undone }),
          open: (e: { currentTarget: Element; stopPropagation(): void }) => {
            e.stopPropagation();
            void this.openAccount(r, e.currentTarget.tagName === "BUTTON" || stacked());
          },
        };
      }),
      more: list?.left ? t("go.suivi.accounts.more", { n: list.left }) : "",
      loadMore: () => void this.moreAccounts(),
      detail: a ? this.accountDetail(a) : null,
    };
  }

  /** An account's sheet, at once from its row; what the API then answers only brings its figures
   * up to date: it opened the sheet, and closed the panel pressed meanwhile. `focus`: on its
   * title. */
  async openAccount(row: AccountRow, focus: boolean): Promise<void> {
    const shown = this.state.account?.id === row.id;
    const change = shown
      ? { said: "" }
      : { account: row, panel: null, mapFor: null, limit: null, armed: null, said: "" };
    if (focus) this.focusOn(DETAIL, change);
    else this.setState(change);
    try {
      const account = await call<AccountRow>("GET", `/api/review/suivi/account?id=${enc(row.id)}`);
      if (this.state.account?.id === row.id) this.setState({ account });
    } catch (e) {
      this.fail(e);
    }
  }

  async moreAccounts(): Promise<void> {
    const list = this.state.accounts;
    if (!list) return;
    try {
      const next = await call<AccountList>(
        "GET",
        `/api/review/suivi/accounts?scope=${list.q ? `all&q=${enc(list.q)}` : "active"}&offset=${list.rows.length}`,
      );
      if (this.state.accounts !== list) return;
      this.setState({
        accounts: { ...list, rows: [...list.rows, ...next.accounts], left: next.left },
      });
    } catch (e) {
      this.fail(e);
    }
  }

  accountDetail(a: AccountRow) {
    const s = this.state;
    const fact = (dt: string, dd: string, cls = "") => ({
      dt: t(`go.suivi.fact.${dt}`),
      dd,
      cls,
    });
    // A row does not say `self`: her own name does, before the sheet's answer.
    const mine = Boolean(a.self || a.protected || a.pseudonym === this.props.who.pseudonym);
    const toggle = (panel: S["panel"]) => () =>
      this.setState({ panel: s.panel === panel ? null : panel, armed: null, said: "" });
    const act = (id: string, word: string, run: () => void, expanded: boolean | null = null) => ({
      id,
      word,
      arm: `account:${id}`,
      cls: "",
      expanded,
      run,
    });
    const acts = [
      act(
        "map",
        t("go.suivi.act.account_map"),
        () => void this.showMap(`account:${a.id}`, `account=${enc(a.id)}`),
      ),
      ...(mine
        ? []
        : [
            act("role", t("go.suivi.act.role"), toggle("roles"), s.panel === "roles"),
            act("limit", t("go.suivi.act.limit_or_block"), toggle("limit"), s.panel === "limit"),
          ]),
      // nothing published, nothing to undo
      ...(a.published
        ? [
            act("sweep_all", t("go.suivi.act.sweep_all"), () =>
              this.arm(
                "account:sweep_all",
                t("go.suivi.confirm.sweep_all", { n: a.published, of: W.ofWord(a.pseudonym) }),
                () =>
                  void this.act(
                    this.post<Swept>("suivi/sweep", {
                      account: a.id,
                      keep_confirmed: false,
                      seen: a.seen,
                    }),
                    (r) => this.sweptWord(a.pseudonym, r),
                  ),
              ),
            ),
          ]
        : []),
      ...(mine
        ? []
        : [
            act("delete", t("go.suivi.act.delete"), () =>
              this.arm(
                "account:delete",
                t("go.suivi.confirm.delete", { who: a.pseudonym }),
                () =>
                  void this.act(
                    this.post("account/delete", { id: a.id, pseudonym: a.pseudonym }),
                    t("go.suivi.done.delete", { who: a.pseudonym }),
                    () => this.setState({ account: null, panel: null, mapFor: null }),
                  ),
              ),
            ),
          ]),
    ];
    const ask = [...this.asked("account:sweep_all"), ...this.asked("account:delete")];
    return {
      id: a.id,
      title: a.pseudonym,
      map: s.mapFor === `account:${a.id}`,
      facts: [
        fact("changes", int(a.changes), "g"),
        fact(
          "on_site",
          a.changes ? t("go.suivi.pct", { pct: a.on_site_pct }) : t("go.suivi.unread"),
        ),
        fact("undone", int(a.undone)),
        fact("points", a.points == null ? t("go.suivi.unread") : int(a.points), "g"),
      ],
      rows: [
        { name: t("go.suivi.fact.adds_row"), n: int(a.adds) },
        { name: t("go.suivi.fact.modifications_row"), n: int(a.modifications) },
        { name: t("go.suivi.fact.verifications_row"), n: int(a.verifications) },
        ...(a.removals ? [{ name: t("go.suivi.fact.removals_row"), n: int(a.removals) }] : []),
        ...(a.disabled
          ? [{ name: t("go.suivi.fact.access_row"), n: t("go.suivi.accounts.blocked") }]
          : []),
        ...(a.daily_limit == null
          ? []
          : [
              {
                name: t("go.suivi.fact.limit_row"),
                n: t("go.suivi.per_day", { n: a.daily_limit }),
              },
            ]),
      ],
      ...this.backVals(`[data-account="${CSS.escape(a.id)}"] [data-go="suivi.accounts.open"]`),
      rolesLabel: t("go.suivi.act.role"),
      roles:
        s.panel === "roles"
          ? (["contributor", "reviewer", "admin"] as const).map((id) => {
              const key = `account:role:${id}`;
              return {
                id,
                arm: key,
                word: W.roleWord(id),
                on: a.role === id,
                cls: a.role === id ? "on" : "",
                go: () => {
                  if (a.role === id) return;
                  this.arm(
                    key,
                    t(`go.suivi.confirm.role.${id}`, { who: a.pseudonym }),
                    () =>
                      void this.act(
                        this.post("account/role", { id: a.id, role: id }),
                        t("go.suivi.done.role", { who: a.pseudonym, role: W.roleWord(id) }),
                      ),
                  );
                },
              };
            })
          : null,
      roleAsk: ["contributor", "reviewer", "admin"].flatMap((id) =>
        this.asked(`account:role:${id}`),
      ),
      limit: s.panel === "limit" ? this.limitVals(a) : null,
      limitAsk: [...this.asked("account:save"), ...this.asked("account:block")],
      acts: ask.length ? [] : acts,
      ask,
      foot: t("go.suivi.accounts.foot"),
    };
  }

  /** The panel « limiter, ou bloquer »: the daily limit and the account's access. */
  limitVals(a: AccountRow) {
    const s = this.state;
    const current = a.daily_limit == null ? "" : String(a.daily_limit);
    const block = () => {
      const run = () =>
        void this.act(
          this.post("account/state", { id: a.id, disabled: !a.disabled }),
          t(a.disabled ? "go.suivi.done.unblock" : "go.suivi.done.block", { who: a.pseudonym }),
        );
      // Giving the access back takes nothing away.
      if (a.disabled) run();
      else this.arm("account:block", t("go.suivi.confirm.block", { who: a.pseudonym }), run);
    };
    return {
      label: t("go.suivi.limit.label"),
      hint: t("go.suivi.limit.hint"),
      // the draft typed, else the account's limit (an emptied field stays empty)
      value: s.limit ?? current,
      input: (e: { value: string }) => this.setState({ limit: e.value }),
      word: t("go.suivi.act.limit_save"),
      save: () => {
        const v = (s.limit ?? current).trim();
        const n = v === "" ? null : Math.max(0, Math.min(1000, Math.round(Number(v))));
        if (n !== null && Number.isNaN(n)) return;
        this.limit(a, n, "account:save");
      },
      blockWord: t(a.disabled ? "go.suivi.act.unblock" : "go.suivi.act.block"),
      block,
    };
  }

  // --- réglages ------------------------------------------------------------------------------

  settingsVals() {
    const st = this.state.settings;
    const set = (key: string, value: boolean | number) =>
      void this.act(
        async () =>
          this.setState({
            settings: await call<Settings>("POST", "/api/review/suivi/settings", { key, value }),
          }),
        W.settingWord(key, value) ?? "",
      );
    const sw = (key: string, on: boolean) => {
      const arm = `setting:${key}`;
      const to = (value: boolean) => (key === "names_hold" ? Number(value) : value);
      // Closing the site to contributions or sign-ups limits everyone; « noms » off lets
      // names out unread: asked first.
      const closes = ["contributions_open", "signups_open", "names_hold"].includes(key);
      return {
        key,
        id: `sv-set-${key}`,
        name: t(`go.suivi.setting.${key}`),
        hint: t(`go.suivi.setting.${key}.hint`),
        switch: true,
        number: false,
        arm,
        ask: this.asked(arm),
        on,
        off: !on,
        yesCls: on ? "on" : "",
        noCls: on ? "" : "on",
        setYes: () => !on && set(key, to(true)),
        setNo: () => {
          if (!on) return;
          if (!closes) return set(key, to(false));
          this.arm(arm, t(`go.suivi.confirm.close.${key}`), () => set(key, to(false)));
        },
      };
    };
    const num = (key: string) => {
      const name = t(`go.suivi.setting.${key}`);
      const [min, max] = st?.bounds[key] ?? [1, 1000];
      return {
        key,
        id: `sv-set-${key}`,
        name,
        hint: t(`go.suivi.setting.${key}.hint`),
        switch: false,
        number: true,
        arm: "",
        ask: [],
        min: String(min),
        max: String(max),
        value: String(st?.thresholds[key] ?? ""),
        change: (e: { value: string; currentTarget: Element }) => {
          const typed = e.value.trim();
          const n = Math.round(Number(typed));
          if (!typed || !Number.isFinite(n) || n < min || n > max) {
            this.say(t("go.suivi.setting.bounds", { name, min, max }), true);
            (e.currentTarget as HTMLInputElement).value = String(st?.thresholds[key] ?? "");
            return;
          }
          set(key, n);
        },
      };
    };
    return {
      yes: t("go.suivi.yes"),
      no: t("go.suivi.no"),
      sections: st
        ? [
            {
              n: "01",
              title: t("go.suivi.settings.site"),
              rows: ["contributions_open", "signups_open", "morning_mail"].map((k) =>
                sw(k, Boolean(st.switches[k])),
              ),
            },
            {
              n: "02",
              title: t("go.suivi.settings.alerts"),
              rows: [
                num("burst_per_day"),
                num("disagreement_changes"),
                num("duplicate_m"),
                num("brake_per_day"),
                sw("names_hold", Boolean(st.thresholds.names_hold)),
              ],
            },
          ]
        : [],
    };
  }
}

const TEMPLATE = parse(frame);
const PARTS = parseParts([regarder, journal, comptes, reglages, matin, confirme].join("\n"));

/** The suivi into `root` (the page's app element). */
export function mountSuivi(root: HTMLElement, props: SuiviProps): Mounted<Suivi> {
  const m = mount(root, Suivi, props, TEMPLATE, { parts: PARTS });
  m.view.root = root;
  m.view.componentDidUpdate();
  return m;
}
