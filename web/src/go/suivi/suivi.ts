// The team's page, « Suivi » (boards V-Suivi-*: à regarder, journal, comptes, réglages; the
// phone's V-Suivi-tel-* the same markup under the phone query). Contributions are published at
// once; the team watches afterwards. The frame (top bar, « Suivi », who is in, « l'e-mail du
// matin », the four figures, the tabs) and one part per tab are the boards' markup rendered
// by the template engine (frame.html, regarder.html…); this module holds the state, reads the
// API (GET /api/review/suivi/*) and runs each gesture (POST …): optimistic nowhere — after each
// one the header and the lists are read again; a refusal says the API's reason in the
// catalogue's words; the gestures the API guards ask the password again (review/auth.ts).
import { has, t } from "../../i18n";
import { ApiError, call, isNetworkError } from "../../participate/api";
import { Cancelled, withReauth } from "../../review/auth";
import { type MapAnswer, ReviewMap } from "../../review/map";
import { mode, toggleMode } from "../../theme";
import { LOGO, nameParts } from "../brand.ts";
import { type Mounted, mount, parse, parseParts, type Vals, View } from "../dc.ts";
import comptes from "./comptes.html?raw";
import frame from "./frame.html?raw";
import journal from "./journal.html?raw";
import matin from "./matin.html?raw";
import regarder from "./regarder.html?raw";
import reglages from "./reglages.html?raw";
import * as W from "./words";

type Account = { id: string; pseudonym: string; created_on: string | null; since: string | null };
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
};
type Watch = { n: number; items: Item[]; thresholds: Record<string, number> };
type JournalPage = { entries: W.Entry[]; next: string | null; left: number };
type AccountRow = {
  id: string;
  pseudonym: string;
  role: string;
  since: string | null;
  disabled: boolean;
  daily_limit: number | null;
  changes: number;
  undone: number;
  on_site_pct: number;
  adds: number;
  modifications: number;
  verifications: number;
  points: number | null;
  watched: boolean;
  arrived_today: boolean;
  self?: boolean;
  protected?: boolean;
};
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

type S = {
  tab: W.Tab;
  summary: W.Summary | null;
  watch: Watch | null;
  sel: string | null;
  journal: (JournalPage & { which: string; days: number }) | null;
  accounts: { q: string; rows: AccountRow[]; total: number; left: number } | null;
  account: AccountRow | null;
  panel: "roles" | "limit" | "delete" | null;
  limit: string | null;
  settings: Settings | null;
  digest: Digest | null;
  digestShown: boolean;
  /** What the map shows: an item's or an account's key; null: no map. */
  mapFor: string | null;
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

class Suivi extends View<SuiviProps, S> {
  map = new ReviewMap();
  mapData: MapAnswer | null = null;
  root: Element | null = null;
  focusNext: string | null = null;
  searchTimer = 0;
  tabs: W.Tab[];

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
      limit: null,
      settings: null,
      digest: null,
      digestShown: false,
      mapFor: null,
      said: "",
      sayErr: false,
      busy: false,
    };
  }

  componentDidMount(): void {
    void this.refresh();
    window.addEventListener("popstate", this.onPop);
  }
  componentWillUnmount(): void {
    window.removeEventListener("popstate", this.onPop);
  }
  onPop = () => {
    this.setState({ tab: tabFromUrl(this.tabs), digestShown: false, mapFor: null });
    void this.refresh();
  };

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
    if (this.focusNext) {
      const el = root.querySelector<HTMLElement>(this.focusNext);
      this.focusNext = null;
      el?.focus({ preventScroll: false });
    }
  }

  // --- reading ---------------------------------------------------------------------------

  /** The header, then the open tab's lists (after every gesture too). */
  async refresh(): Promise<void> {
    try {
      const tab = this.state.tab;
      const [summary, body] = await Promise.all([
        call<W.Summary>("GET", "/api/review/suivi/summary"),
        this.readTab(tab),
      ]);
      this.setState({ summary, ...body });
    } catch (e) {
      this.fail(e);
    }
  }

  async readTab(tab: W.Tab): Promise<Partial<S>> {
    const s = this.state;
    if (tab === "watch") {
      const watch = await call<Watch>("GET", "/api/review/suivi/watch");
      const sel = watch.items.some((i) => i.key === s.sel) ? s.sel : (watch.items[0]?.key ?? null);
      return { watch, sel };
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
      const list = await call<{ accounts: AccountRow[]; total: number; left: number }>(
        "GET",
        `/api/review/suivi/accounts?scope=${q ? `all&q=${enc(q)}` : "active"}`,
      );
      const id = s.account?.id ?? list.accounts[0]?.id ?? null;
      const account = id
        ? await call<AccountRow>("GET", `/api/review/suivi/account?id=${enc(id)}`)
        : null;
      return { accounts: { q, rows: list.accounts, total: list.total, left: list.left }, account };
    }
    if (tab === "settings")
      return { settings: await call<Settings>("GET", "/api/review/suivi/settings") };
    return {};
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
   * what it did said, and everything read again. */
  async act(run: () => Promise<unknown>, done: string): Promise<void> {
    if (this.state.busy) return;
    this.setState({ busy: true });
    try {
      await withReauth(run);
      this.say(done);
    } catch (e) {
      if (e instanceof Cancelled) this.say(t("go.suivi.cancelled"));
      else if (e instanceof ApiError && e.status === 401) return this.props.signedOut(true);
      else this.say(errorWord(e), true);
    } finally {
      this.setState({ busy: false });
    }
    await this.refresh();
  }

  post = (path: string, body: unknown) => () => call("POST", `/api/review/${path}`, body);

  go(tab: W.Tab): void {
    if (tab === this.state.tab && !this.state.digestShown) return;
    const q = new URLSearchParams(window.location.search);
    if (tab === "watch") q.delete("vue");
    else q.set("vue", TAB_PARAM[tab]);
    const query = q.toString();
    history.pushState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    this.setState({ tab, digestShown: false, mapFor: null, panel: null, said: "" });
    void this.refresh();
  }

  async showMap(key: string, query: string): Promise<void> {
    if (this.state.mapFor === key) {
      this.setState({ mapFor: null });
      return;
    }
    try {
      this.mapData = await call<MapAnswer>("GET", `/api/review/suivi/map?${query}`);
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
    return {
      brandLabel: t("go.suivi.brand", { name }),
      brandA: parts.first,
      brandB: parts.last,
      logo: LOGO[mode()],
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
        href: "?vue=matin",
        word: t("go.suivi.digest"),
        shown: s.digestShown,
        open: (e: { preventDefault(): void }) => {
          e.preventDefault();
          if (s.digestShown) this.setState({ digestShown: false });
          else void this.openDigest();
        },
      },
      figs: sum ? W.figures(sum) : [],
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
      show: {
        watch: s.tab === "watch",
        journal: s.tab === "journal",
        accounts: s.tab === "accounts",
        settings: s.tab === "settings",
        registre: s.tab === "registre",
      },
      m: s.digestShown && s.digest ? this.digestVals(s.digest) : null,
      w: s.tab === "watch" ? this.watchVals() : null,
      j: s.tab === "journal" ? this.journalVals() : null,
      c: s.tab === "accounts" ? this.accountsVals() : null,
      r: s.tab === "settings" ? this.settingsVals() : null,
    };
  }

  digestVals(d: Digest) {
    return {
      title: t("go.suivi.digest"),
      close_word: t("go.suivi.digest.close"),
      close: (e: { preventDefault(): void }) => {
        e.preventDefault();
        this.setState({ digestShown: false });
      },
      lead: t(d.quiet ? "go.suivi.digest.quiet" : "go.suivi.digest.lead"),
      facts: [
        { dt: t("go.suivi.digest.changes"), dd: String(d.changes), cls: "g" },
        { dt: t("go.suivi.digest.undone"), dd: String(d.undone), cls: "" },
        { dt: t("go.suivi.digest.requests"), dd: String(d.requests), cls: "" },
        { dt: t("go.suivi.digest.alerts"), dd: String(d.alerts), cls: "" },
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
      title: t("go.suivi.watch.title", { n: w?.n ?? 0 }),
      empty: w && !items.length ? t("go.suivi.watch.empty") : "",
      items: items.map((it) => this.itemRow(it, it.key === s.sel, today)),
      detail: sel ? this.itemDetail(sel, today, w?.thresholds ?? {}) : null,
    };
  }

  select(it: Item, focus: boolean): void {
    if (focus) this.focusNext = '[data-go="suivi.detail.h2"]';
    this.setState({ sel: it.key, mapFor: this.state.mapFor === it.key ? it.key : null });
  }

  itemRow(it: Item, on: boolean, today: string) {
    const f = it.facts;
    const who = it.account?.pseudonym ?? t("go.suivi.anonymous");
    const place = W.placeWord(it.label);
    const open = (e: { currentTarget: Element; stopPropagation(): void }) => {
      e.stopPropagation();
      this.select(it, e.currentTarget.tagName === "BUTTON");
    };
    const stop = (run: () => void) => (e: { stopPropagation(): void }) => {
      e.stopPropagation();
      run();
    };
    const A = (id: string, pri: boolean, run: () => void) => ({
      id,
      word: t(`go.suivi.act.${id}`),
      cls: pri ? "pri" : "",
      run: stop(run),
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
        A("see", false, () => this.seeItem(it)),
        A("sweep", true, () => this.sweepDay(it, false)),
      ];
    } else if (it.type === "removal") {
      title = W.placeWord(it.label, true);
      sub = t("go.suivi.watch.removal.by", {
        n: Number(f.people ?? 0),
        where: W.whereWord(Number(f.on_site ?? 0), Number(f.remote ?? 0)),
      });
      acts = [
        A("remove", Number(f.on_site ?? 0) > 0, () => this.removal(it, "grant")),
        A("keep", false, () => this.removal(it, "refuse")),
      ];
    } else if (it.type === "disagreement") {
      const days = Math.max(1, W.daysBetween(String(f.first_day ?? it.day), it.day) + 1);
      title = t("go.suivi.watch.disagreement", {
        line: W.lineWord(String(f.line)),
        n: Number(f.changes ?? 0),
        days,
      });
      const values = ((f.values as unknown[]) ?? []).map((v) => W.valueWord(String(f.line), v));
      sub = [
        place,
        values.join(" ↔ "),
        t("go.suivi.accounts_n", { n: Number(f.accounts ?? 0) }),
      ].join(" · ");
      acts = [A("settle", false, () => this.select(it, true))];
    } else if (it.type === "duplicate") {
      title = t("go.suivi.watch.duplicate", { m: Math.round(Number(f.m ?? 0)) });
      sub = [place, t("go.suivi.accounts_n", { n: Number(f.accounts ?? 0) })].join(" · ");
      acts = [A("merge", false, () => this.merge(it))];
    } else if (it.type === "name") {
      title = t("go.suivi.watch.name", { name: String(f.name ?? "") });
      sub = [t("go.suivi.watch.name.maybe"), place].join(" · ");
      acts = [
        A("refuse", true, () => this.name(it, "refuse")),
        A("let", false, () => this.name(it, "keep")),
      ];
    } else {
      const pieces = (f.pieces as { kind: string }[]) ?? [];
      title = pieces.map((p) => t(`go.suivi.piece.${p.kind}`)).join(", ") || t("go.suivi.unread");
      sub = [who, place, W.dayWord(String(f.first_day ?? it.day), today)].join(" · ");
      acts = [
        ...(f.publishable ? [A("accept", true, () => this.queue(it, "publish"))] : []),
        A("refuse", !f.publishable, () => this.queue(it, "refuse")),
      ];
    }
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
      acts,
      open,
    };
  }

  itemDetail(it: Item, today: string, th: Record<string, number>) {
    const f = it.facts;
    const d = (it.detail ?? {}) as Record<string, unknown>;
    const who = it.account?.pseudonym ?? t("go.suivi.anonymous");
    const place = W.placeWord(it.label, true);
    const fact = (dt: string, dd: string | number, cls = "", style = "") => ({
      dt: t(`go.suivi.fact.${dt}`),
      dd: String(dd),
      cls,
      style,
    });
    const O = (id: string, word: string, pri: boolean, run: () => void) => ({
      id,
      word,
      cls: pri ? "pri" : "",
      run,
    });
    const base = {
      type: it.type,
      title: "",
      lead: "",
      facts: [] as ReturnType<typeof fact>[],
      rows: null as { name: string; n: string | number }[] | null,
      acts: [] as ReturnType<typeof O>[],
      foot: "",
      mapWord: t("go.suivi.on_map"),
      showMap: (e: { preventDefault(): void }) => {
        e.preventDefault();
        this.seeItem(it);
      },
      map: this.state.mapFor === it.key,
    };
    const normal = it.dismiss
      ? [O("dismiss", t("go.suivi.act.dismiss"), false, () => this.dismiss(it))]
      : [];
    if (it.type === "burst") {
      const adds = Number((d.by_what as Record<string, number> | undefined)?.add ?? f.adds ?? 0);
      const communes = (d.communes as { commune: string | null; n: number }[]) ?? [];
      const onSitePct = Number(d.on_site_pct ?? 0);
      const confirmed = Number(d.confirmed ?? 0);
      const created = it.account?.created_on
        ? W.dayWord(it.account.created_on, today)
        : t("go.suivi.unread");
      const commune = communes[0]?.commune ?? t("go.suivi.unread");
      base.title = t("go.suivi.detail.title", { type: t("go.suivi.type.burst"), what: who });
      base.lead = t(onSitePct === 0 ? "go.suivi.burst.lead.remote" : "go.suivi.burst.lead", {
        created,
        where: W.whereWord(Number(d.on_site ?? 0), Number(d.changes ?? 0) - Number(d.on_site ?? 0)),
        commune,
      });
      base.facts = [
        adds === Number(d.changes ?? adds)
          ? fact("adds", adds, "g")
          : fact("changes", Number(d.changes ?? 0), "g"),
        fact("on_site", t("go.suivi.pct", { pct: onSitePct })),
        fact(
          "commune",
          communes.length > 1 ? t("go.suivi.communes_n", { n: communes.length }) : commune,
          "",
          "font-size:20px",
        ),
        fact("confirmed", confirmed),
      ];
      base.rows = W.streetRows((d.streets as { street: string | null; n: number }[]) ?? []);
      const perDay = th.burst_per_day;
      base.acts = [
        O(
          "sweep_keep",
          confirmed ? t("go.suivi.act.sweep_keep", { n: confirmed }) : t("go.suivi.act.sweep"),
          true,
          () => this.sweepDay(it, true),
        ),
        ...(perDay && it.account
          ? [
              O("limit", t("go.suivi.act.limit", { n: perDay }), false, () =>
                this.limit(it.account as Account, perDay),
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
          this.removal(it, "grant"),
        ),
        O("keep", t("go.suivi.act.keep"), false, () => this.removal(it, "refuse")),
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
        ...[...latest].map(([word, uuid]) =>
          O("settle", t("go.suivi.act.settle_keep", { value: word }), false, () =>
            this.act(
              this.post("suivi/settle", { camera: it.camera, line, keep: uuid }),
              t("go.suivi.done.settle", { value: word }),
            ),
          ),
        ),
        ...normal,
      ];
      base.foot = t("go.suivi.settle.foot");
    } else if (it.type === "duplicate") {
      base.title = t("go.suivi.detail.title", {
        type: t("go.suivi.type.duplicate"),
        what: W.placeWord(it.label),
      });
      base.facts = [
        fact("gap", t("go.suivi.metres", { m: Math.round(Number(f.m ?? 0)) })),
        fact("accounts", Number(f.accounts ?? 0)),
        fact("place", place, "", "font-size:20px"),
        fact("said_distinct", t(f.said_distinct ? "go.suivi.yes" : "go.suivi.no")),
      ];
      base.acts = [O("merge", t("go.suivi.act.merge"), true, () => this.merge(it)), ...normal];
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
        O("refuse", t("go.suivi.act.refuse"), true, () => this.name(it, "refuse")),
        O("let", t("go.suivi.act.let"), false, () => this.name(it, "keep")),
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
    return base;
  }

  seeItem(it: Item): void {
    this.setState({ sel: it.key });
    const q =
      it.type === "burst" && it.account
        ? `account=${enc(it.account.id)}&day=${it.day}`
        : `cameras=${enc((it.cameras ?? [it.camera]).filter(Boolean).join(","))}`;
    void this.showMap(it.key, q);
  }

  sweepDay(it: Item, keepConfirmed: boolean): void {
    if (!it.account) return;
    void this.act(
      this.post("suivi/sweep", {
        account: it.account.id,
        day: it.day,
        keep_confirmed: keepConfirmed,
      }),
      t("go.suivi.done.sweep", { who: it.account.pseudonym }),
    );
  }
  removal(it: Item, decision: "grant" | "refuse"): void {
    void this.act(
      this.post("suivi/removal", { camera: it.camera, decision }),
      t(`go.suivi.done.removal.${decision}`),
    );
  }
  merge(it: Item): void {
    const cams = it.cameras ?? [];
    const added = ((it.facts.added as boolean[]) ?? []).map(Boolean);
    // The add goes; of two adds, the second (the API lists the pair in order).
    const drop = added[0] && !added[1] ? cams[0] : cams[1];
    const keep = cams.find((c) => c !== drop);
    void this.act(this.post("suivi/merge", { keep, drop }), t("go.suivi.done.merge"));
  }
  name(it: Item, decision: "refuse" | "keep"): void {
    void this.act(
      this.post("suivi/name", { uuid: it.uuid, decision }),
      t(`go.suivi.done.name.${decision}`),
    );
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
  limit(a: { id: string; pseudonym: string }, perDay: number | null): void {
    void this.act(
      this.post("suivi/limit", { account: a.id, per_day: perDay }),
      perDay == null
        ? t("go.suivi.done.unlimit", { who: a.pseudonym })
        : t("go.suivi.done.limit", { who: a.pseudonym, n: perDay }),
    );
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
    const run = () => {
      if (action === "group_undo" || action === "group_restore")
        void this.act(
          this.post("suivi/group", {
            key: e.key,
            action: action === "group_undo" ? "undo" : "restore",
          }),
          t(`go.suivi.done.${action}`, { n: e.n ?? 0 }),
        );
      else if (action === "undo")
        void this.act(
          this.post("suivi/undo", { uuids: [e.uuid], why: "team" }),
          t("go.suivi.done.undo"),
        );
      else if (action === "restore")
        void this.act(this.post("suivi/restore", { uuids: [e.uuid] }), t("go.suivi.done.restore"));
      else if (action === "reverse")
        void this.act(this.post("suivi/reverse", { seqs: e.seqs }), t("go.suivi.done.reverse"));
    };
    return {
      key: e.key,
      type: e.type,
      // what the line records (the team's action, or what a contributor did): a bench's hook
      action: (e.type === "team" ? e.action : e.what) ?? "",
      day: W.dayWord(e.day, today),
      who: W.whoWord(e),
      text: what.text,
      prior: what.prior,
      after: what.after,
      where: W.whereEntry(e),
      act: action ? t(`go.suivi.journal.act.${action}`) : "",
      actId: action ?? "",
      run,
    };
  }

  // --- comptes -------------------------------------------------------------------------------

  accountsVals() {
    const s = this.state;
    const list = s.accounts;
    const a = s.account;
    return {
      title: t("go.suivi.accounts.title", { n: s.summary?.accounts.active ?? list?.total ?? 0 }),
      searchLabel: t("go.suivi.accounts.search"),
      searchHint: t("go.suivi.accounts.search_hint"),
      q: list?.q ?? "",
      search: (e: { value: string }) => {
        const q = e.value.slice(0, 64);
        window.clearTimeout(this.searchTimer);
        this.searchTimer = window.setTimeout(() => {
          this.setState({
            accounts: { q, rows: list?.rows ?? [], total: list?.total ?? 0, left: list?.left ?? 0 },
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
          n: String(r.changes),
          undone: r.watched
            ? t("go.suivi.accounts.watched")
            : t("go.suivi.accounts.undone", { n: r.undone }),
          open: (e: { currentTarget: Element; stopPropagation(): void }) => {
            e.stopPropagation();
            if (e.currentTarget.tagName === "BUTTON")
              this.focusNext = '[data-go="suivi.detail.h2"]';
            void this.openAccount(r.id);
          },
        };
      }),
      more: list?.left ? t("go.suivi.accounts.more", { n: list.left }) : "",
      loadMore: () => void this.moreAccounts(),
      detail: a ? this.accountDetail(a) : null,
    };
  }

  async openAccount(id: string): Promise<void> {
    try {
      const account = await call<AccountRow>("GET", `/api/review/suivi/account?id=${enc(id)}`);
      this.setState({ account, panel: null, mapFor: null, limit: null });
    } catch (e) {
      this.fail(e);
    }
  }

  async moreAccounts(): Promise<void> {
    const list = this.state.accounts;
    if (!list) return;
    try {
      const next = await call<{ accounts: AccountRow[]; total: number; left: number }>(
        "GET",
        `/api/review/suivi/accounts?scope=${list.q ? `all&q=${enc(list.q)}` : "active"}&offset=${list.rows.length}`,
      );
      this.setState({
        accounts: { ...list, rows: [...list.rows, ...next.accounts], left: next.left },
      });
    } catch (e) {
      this.fail(e);
    }
  }

  accountDetail(a: AccountRow) {
    const s = this.state;
    const fact = (dt: string, dd: string | number, cls = "") => ({
      dt: t(`go.suivi.fact.${dt}`),
      dd: String(dd),
      cls,
    });
    const mine = Boolean(a.self || a.protected);
    const toggle = (panel: S["panel"]) => () =>
      this.setState({ panel: s.panel === panel ? null : panel });
    const acts = [
      {
        id: "map",
        word: t("go.suivi.act.account_map"),
        cls: "",
        expanded: null as boolean | null,
        run: () => void this.showMap(`account:${a.id}`, `account=${enc(a.id)}`),
      },
      ...(mine
        ? []
        : [
            {
              id: "role",
              word: t("go.suivi.act.role"),
              cls: "",
              expanded: s.panel === "roles",
              run: toggle("roles"),
            },
          ]),
      ...(mine
        ? []
        : [
            {
              id: "limit",
              word: t("go.suivi.act.limit_or_block"),
              cls: "",
              expanded: s.panel === "limit",
              run: toggle("limit"),
            },
          ]),
      {
        id: "sweep_all",
        word: t("go.suivi.act.sweep_all"),
        cls: "",
        expanded: null,
        run: () =>
          void this.act(
            this.post("suivi/sweep", { account: a.id, keep_confirmed: false }),
            t("go.suivi.done.sweep", { who: a.pseudonym }),
          ),
      },
      ...(mine
        ? []
        : s.panel === "delete"
          ? [
              {
                id: "delete_confirm",
                word: t("go.suivi.act.delete_confirm", { who: a.pseudonym }),
                cls: "pri",
                expanded: null,
                run: () =>
                  void this.act(
                    this.post("account/delete", { id: a.id, pseudonym: a.pseudonym }),
                    t("go.suivi.done.delete", { who: a.pseudonym }),
                  ).then(() => this.setState({ account: null, panel: null })),
              },
            ]
          : [
              {
                id: "delete",
                word: t("go.suivi.act.delete"),
                cls: "",
                expanded: false,
                run: toggle("delete"),
              },
            ]),
    ];
    return {
      id: a.id,
      title: a.pseudonym,
      map: s.mapFor === `account:${a.id}`,
      facts: [
        fact("changes", a.changes, "g"),
        fact(
          "on_site",
          a.changes ? t("go.suivi.pct", { pct: a.on_site_pct }) : t("go.suivi.unread"),
        ),
        fact("undone", a.undone),
        fact("points", a.points == null ? t("go.suivi.unread") : a.points, "g"),
      ],
      rows: [
        { name: t("go.suivi.fact.adds_row"), n: a.adds },
        { name: t("go.suivi.fact.modifications_row"), n: a.modifications },
        { name: t("go.suivi.fact.verifications_row"), n: a.verifications },
      ],
      rolesLabel: t("go.suivi.act.role"),
      roles:
        s.panel === "roles"
          ? (["contributor", "reviewer", "admin"] as const).map((id) => ({
              id,
              word: W.roleWord(id),
              on: a.role === id,
              cls: a.role === id ? "on" : "",
              go: () =>
                a.role !== id &&
                void this.act(
                  this.post("account/role", { id: a.id, role: id }),
                  t("go.suivi.done.role", { who: a.pseudonym, role: W.roleWord(id) }),
                ),
            }))
          : null,
      limit:
        s.panel === "limit"
          ? {
              label: t("go.suivi.limit.label"),
              hint: t("go.suivi.limit.hint"),
              // the draft typed, else the account's limit (an emptied field stays empty)
              value: s.limit ?? (a.daily_limit == null ? "" : String(a.daily_limit)),
              input: (e: { value: string }) => this.setState({ limit: e.value }),
              word: t("go.suivi.act.limit_save"),
              save: () => {
                const v = (s.limit ?? (a.daily_limit == null ? "" : String(a.daily_limit))).trim();
                const n = v === "" ? null : Math.max(0, Math.min(1000, Math.round(Number(v))));
                if (n !== null && Number.isNaN(n)) return;
                this.limit(a, n);
              },
              blockWord: t(a.disabled ? "go.suivi.act.unblock" : "go.suivi.act.block"),
              block: () =>
                void this.act(
                  this.post("account/state", { id: a.id, disabled: !a.disabled }),
                  t(a.disabled ? "go.suivi.done.unblock" : "go.suivi.done.block", {
                    who: a.pseudonym,
                  }),
                ),
            }
          : null,
      acts,
      foot: t("go.suivi.accounts.foot"),
    };
  }

  // --- réglages ------------------------------------------------------------------------------

  settingsVals() {
    const st = this.state.settings;
    const set = (key: string, value: boolean | number, word: string) =>
      void this.act(
        async () =>
          this.setState({
            settings: await call<Settings>("POST", "/api/review/suivi/settings", { key, value }),
          }),
        t("go.suivi.done.setting", { name: word }),
      );
    const sw = (key: string, on: boolean) => {
      const name = t(`go.suivi.setting.${key}`);
      return {
        key,
        id: `sv-set-${key}`,
        name,
        hint: t(`go.suivi.setting.${key}.hint`),
        switch: true,
        number: false,
        on,
        off: !on,
        yesCls: on ? "on" : "",
        noCls: on ? "" : "on",
        setYes: () => !on && set(key, key === "names_hold" ? 1 : true, name),
        setNo: () => on && set(key, key === "names_hold" ? 0 : false, name),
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
        min: String(min),
        max: String(max),
        value: String(st?.thresholds[key] ?? ""),
        change: (e: { value: string; currentTarget: Element }) => {
          const n = Math.round(Number(e.value));
          if (!Number.isFinite(n) || n < min || n > max) {
            this.say(t("go.suivi.error.bounds"), true);
            (e.currentTarget as HTMLInputElement).value = String(st?.thresholds[key] ?? "");
            return;
          }
          set(key, n, name);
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
const PARTS = parseParts([regarder, journal, comptes, reglages, matin].join("\n"));

/** The suivi into `root` (the page's app element). */
export function mountSuivi(root: HTMLElement, props: SuiviProps): Mounted<Suivi> {
  const m = mount(root, Suivi, props, TEMPLATE, { parts: PARTS });
  m.view.root = root;
  m.view.componentDidUpdate();
  return m;
}
