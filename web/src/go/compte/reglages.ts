// « réglages » (board G-Reglages), inside the account page's dialog (compte.ts, ?compte=reglages):
// the pseudonym, public or private, sign my cameras, in the leaderboard (GET and POST
// /api/me/settings, drawn from the answer, never ahead of it), the theme (theme.ts, kept on
// the device), the OpenStreetMap link (account/osm.ts: link with the password asked again,
// unlink), the export (GET /api/me/export), signing out, and deleting the account (POST
// /api/me/delete: the password, or the pseudonym retyped for an account without one), the
// password's change (POST /api/me/password) and the publication on OpenStreetMap (GET and
// POST /api/osm/sync: the consent, its start with the password asked again, its stop and the
// states OSM leaves it in; nothing of it when /api/config or the API does not offer it).

import {
  readSync,
  type Sync,
  type SyncItem,
  startLink,
  startSync,
  stopSync,
  unlink,
} from "../../account/osm";
import { loadSession, logout, type Me, pseudonym } from "../../account/session";
import { cameraName, stateWords } from "../../account/syncline";
import { loadConfig, siteConfig } from "../../config";
import { t } from "../../i18n";
import { ApiError } from "../../participate/api";
import { Queue } from "../../participate/queue";
import { deleteAccount, EXPORT_FILE, exportData } from "../../profile/api";
import { forgetVisit } from "../../profile/context";
import { canUseKeys, Held, KeyError, stopAsking, useKey } from "../../review/passkey";
import { chooseMode, type ModeChoice, modeChoice, onTheme } from "../../theme";
import { sayNext } from "../connexion/land.ts";
import { type DcEvent, type Mounted as DcMounted, mount as mountView, View } from "../dc.ts";
import { forgetKept } from "../modifier/kept.ts";
import type { Ctx } from "../views.ts";
import template from "./reglages.html?raw";
import "./reglages.css";

/** GET /api/me/settings (pipeline/lacarte/api/game.py settings_of). */
export type Settings = {
  pseudonym: string;
  public: boolean;
  history_pseudonym: boolean;
  leaderboard: boolean;
  /** A public profile says where the cameras stand: chosen having been told. An older API says
   * nothing of it. */
  places?: boolean;
};
type Flag = "public" | "history_pseudonym" | "leaderboard";

/** What a pseudonym's change gave, as the API says it (game.py: 422, 409). */
export function nameError(status: number, code: string | null): string {
  if (status === 422 || code === "pseudonym_invalid") return "account.signup.invalid";
  if (status === 409) return "account.signup.taken";
  return "go.reglages.failed";
}

/** What « supprimer » gave (the older sheet's words, profile/leaderboard.ts). */
export function deleteError(status: number, code: string | null, byName: boolean): string {
  if (status === 401) return "board.delete.wrong";
  if (status === 400 && byName) return "board.delete.pseudonym_wrong";
  if (status === 422 && code === "key") return "board.delete.key_wrong";
  if (status === 422) return "board.delete.key_again";
  if (status === 409 && code === "last_admin") return "board.delete.last_admin";
  if (status === 409) return "board.delete.test";
  if (status === 503 && code === "busy") return "board.delete.busy";
  return "board.delete.failed";
}

/** One camera sent to OpenStreetMap (or waiting to be): its name, what became of it there in
 * words, and once published its changeset's link on the write server `url` (none without it). */
function sentRows(history: SyncItem[], url: string | null) {
  return history.map((item) => {
    const { words, changeset } = stateWords(item);
    const link =
      changeset !== null && url
        ? {
            href: `${url}/changeset/${changeset}`,
            text: t("sync.changeset", { n: String(changeset) }),
          }
        : null;
    return {
      uuid: item.uuid,
      name: cameraName(item.label),
      state: link ? `${words} · ` : words,
      link,
    };
  });
}

/** What leaves, in rules/publish.yaml's order: go.reglages.publish_leaves.*. */
const LEAVES = ["add", "shape", "direction", "operator", "verify"];

/** "2026-10" -> "octobre 2026" (months only: never a day or an hour). */
const monthYear = (m: string) =>
  new Date(`${m}-15T12:00:00`).toLocaleDateString("fr", { month: "long", year: "numeric" });

/** The letters the field shows beside « modifier » (reglages.css .nmf): on a phone, wide. */
const NAME_BESIDE = [9, 18];

type Props = { ctx: Ctx; me: Me; changed: () => void };
type State = {
  s: Settings | null;
  loading: boolean;
  error: string | null;
  name: string;
  nameLine: string | null;
  nameOk: boolean;
  busy: Flag | null;
  /** The setting that was not kept: its line is under it. */
  failed: Flag | null;
  mode: ModeChoice;
  osm: boolean;
  linkOpen: boolean;
  linkPassword: string;
  osmLine: string | null;
  osmBad: boolean;
  exporting: boolean;
  exportLine: string | null;
  delOpen: boolean;
  delValue: string;
  delBusy: boolean;
  delError: string | null;
  /** The device is asked for the access key: nothing is sent yet, « annuler » still can. */
  delAsking: boolean;
  pwOpen: boolean;
  pwCurrent: string;
  pwNew: string;
  pwBad: "current" | "new" | null;
  pwBusy: boolean;
  pwError: string | null;
  pwLine: string | null;
  sync: Sync | null;
  pubOpen: "enable" | "stop" | null;
  pubPassword: string;
  pubBad: boolean;
  pubBusy: boolean;
  pubError: string | null;
  pubLine: string | null;
};

class Reglages extends View<Props, State> {
  live = true;
  constructor(props: Props) {
    super(props);
    this.state = {
      s: null,
      loading: true,
      error: null,
      name: "",
      nameLine: null,
      nameOk: false,
      busy: null,
      failed: null,
      mode: modeChoice(),
      osm: props.me.osm === true,
      linkOpen: false,
      linkPassword: "",
      osmLine: null,
      osmBad: false,
      exporting: false,
      exportLine: null,
      delOpen: false,
      delValue: "",
      delBusy: false,
      delError: null,
      delAsking: false,
      pwOpen: false,
      pwCurrent: "",
      pwNew: "",
      pwBad: null,
      pwBusy: false,
      pwError: null,
      pwLine: null,
      sync: null,
      pubOpen: null,
      pubPassword: "",
      pubBad: false,
      pubBusy: false,
      pubError: null,
      pubLine: null,
    };
  }

  /** A pseudonym longer than its field beside the button has its own line: once it had one it
   * keeps it, the field does not move back under the fingers. */
  private long = 0;

  /** The dialog's body, and the control to focus after the next draw (data-go). */
  box: Element | null = null;
  private focus: string | null = null;
  componentDidUpdate(): void {
    const hook = this.focus;
    if (!hook || !this.box) return;
    this.focus = null;
    const el = this.box.querySelector<HTMLElement>(`[data-go='${hook}']`);
    if (!el) return;
    el.focus({ preventScroll: true });
    // Its whole form in view, the button and the refusal under the field with it.
    (el.closest("li") ?? el).scrollIntoView({ block: "nearest" });
  }

  /** The session ended meanwhile (the API's 401 « session », not a wrong password's
   * « credentials »): the sign-in window says why. True when it did. */
  private expired(e: unknown): boolean {
    if (!(e instanceof ApiError) || e.status !== 401 || e.code !== "session") return false;
    if (!this.live) return true;
    sayNext({ key: "go.reglages.expired", warn: true, why: null });
    void loadSession().then(() => this.props.ctx.go({ compte: "connexion" }, { replace: true }));
    return true;
  }

  /** The publication's state: nothing unless the site offers it and the API says `offered`. */
  private async loadSync(): Promise<void> {
    await loadConfig();
    if (!siteConfig().sync) return;
    const sync = await readSync();
    if (this.live && sync?.offered) this.setState({ sync });
  }

  async load(): Promise<void> {
    void this.loadSync();
    this.setState({ loading: true, error: null });
    try {
      const s = await this.props.ctx.call<Settings>("GET", "/api/me/settings");
      if (this.live) this.setState({ s, name: s.pseudonym, loading: false });
    } catch (e) {
      if (!this.live) return;
      if (e instanceof ApiError && e.status === 401) {
        void this.props.ctx.go({ compte: "connexion" }, { replace: true });
        return;
      }
      this.setState({ loading: false, error: t("go.reglages.error") });
    }
  }

  /** One setting sent; the buttons follow the answer. */
  private async set(flag: Flag, on: boolean): Promise<void> {
    if (this.state.busy || this.state.s?.[flag] === on) return;
    this.setState({ busy: flag, failed: null });
    try {
      // « public » chosen under its sentence (renderVals' note): the profile may say where.
      const said = flag === "public" && on && { places_said: true };
      const s = await this.props.ctx.call<Settings>("POST", "/api/me/settings", {
        [flag]: on,
        ...said,
      });
      if (this.live) this.setState({ s, busy: null });
    } catch (e) {
      if (this.live && !this.expired(e)) this.setState({ busy: null, failed: flag });
    }
  }

  /** « montrer le plan »: the plan shown without going private. */
  private async showPlaces(): Promise<void> {
    if (this.state.busy) return;
    this.setState({ busy: "public", failed: null });
    try {
      const s = await this.props.ctx.call<Settings>("POST", "/api/me/settings", {
        show_places: true,
      });
      if (!this.live) return;
      // Its button goes: the focus on the choice it was beside.
      this.focus = "reglages.public";
      this.setState({ s, busy: null });
    } catch (e) {
      if (this.live && !this.expired(e)) this.setState({ busy: null, failed: "public" });
    }
  }

  private async saveName(): Promise<void> {
    const s = this.state.s;
    const name = this.state.name.trim();
    if (!s || name === s.pseudonym) return;
    if (!/^[A-Za-z0-9._-]{2,32}$/.test(name)) {
      this.setState({ nameLine: t("account.signup.invalid"), nameOk: false });
      return;
    }
    try {
      const next = await this.props.ctx.call<Settings>("POST", "/api/me/settings", {
        pseudonym: name,
      });
      if (!this.live) return;
      forgetVisit(s.pseudonym);
      this.setState({
        s: next,
        name: next.pseudonym,
        nameLine: t("go.reglages.saved"),
        nameOk: true,
      });
      // The top bar and the page's big name follow the account's new name.
      void loadSession();
      this.props.changed();
    } catch (err) {
      if (!this.live || this.expired(err)) return;
      const st = err instanceof ApiError ? err.status : 0;
      const code = err instanceof ApiError ? err.code : null;
      this.setState({ nameLine: t(nameError(st, code)), nameOk: false });
    }
  }

  private async sendLink(): Promise<void> {
    if (!this.state.linkPassword) {
      this.focus = "reglages.osm-password";
      this.setState({ osmBad: true, osmLine: t("board.osm.link_empty") });
      return;
    }
    try {
      const { url } = await startLink(this.state.linkPassword);
      window.location.assign(url);
    } catch (err) {
      if (!this.live || this.expired(err)) return;
      const wrong = err instanceof ApiError && err.status === 401;
      if (wrong) this.focus = "reglages.osm-password";
      this.setState({
        osmBad: true,
        osmLine: t(wrong ? "board.osm.link_wrong" : "board.osm.link_failed"),
      });
    }
  }

  private async unlinkOsm(): Promise<void> {
    this.setState({ osmLine: null });
    const r = await unlink();
    if (!this.live) return;
    if (r === "ok") {
      this.props.me.osm = false;
      this.setState({ osm: false, osmBad: false, osmLine: t("board.osm.unlinked") });
      return;
    }
    this.setState({
      osmBad: true,
      osmLine: t(r === "no_password" ? "board.osm.no_password" : "board.osm.unlink_failed"),
    });
  }

  private async exportAll(): Promise<void> {
    this.setState({ exporting: true, exportLine: null });
    let file: Blob;
    try {
      file = await exportData();
    } catch (err) {
      const expired = err instanceof ApiError && err.status === 401;
      this.setState({
        exporting: false,
        exportLine: t(expired ? "board.export.session" : "board.export.failed"),
      });
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = EXPORT_FILE;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    this.setState({ exporting: false });
  }

  /** « Autoriser sur OpenStreetMap »: the password asked again for an account that has one,
   * then OSM's page (scope write_api). */
  private async sendPublish(): Promise<void> {
    const ask = this.props.me.password !== false;
    if (ask && !this.state.pubPassword) {
      this.focus = "reglages.publish-password";
      this.setState({ pubBad: true, pubError: t("go.reglages.publish_empty") });
      return;
    }
    this.setState({ pubBusy: true, pubError: null, pubBad: false });
    try {
      const { url } = await startSync(ask ? this.state.pubPassword : null);
      window.location.assign(url);
    } catch (err) {
      if (!this.live || this.expired(err)) return;
      const st = err instanceof ApiError ? err.status : 0;
      const code = err instanceof ApiError ? err.code : null;
      const wrong = ask && st === 401;
      if (wrong) this.focus = "reglages.publish-password";
      this.setState({
        pubBusy: false,
        pubBad: wrong,
        pubError: t(
          st === 401
            ? "go.reglages.publish_wrong"
            : code === "test_account"
              ? "go.reglages.publish_test_account"
              : code === "closed"
                ? "go.reglages.publish_closed"
                : "go.reglages.publish_failed",
        ),
      });
    }
  }

  /** « Rester sur … »: POST /api/osm/sync {on: false}; what is published stays on OSM. */
  private async sendStop(): Promise<void> {
    this.setState({ pubBusy: true, pubError: null });
    let sync: Sync;
    try {
      sync = await stopSync();
    } catch (err) {
      if (this.live && !this.expired(err))
        this.setState({ pubBusy: false, pubError: t("go.reglages.publish_stop_failed") });
      return;
    }
    if (!this.live) return;
    this.props.me.publish = false;
    this.focus = "reglages.publish";
    this.setState({
      sync,
      pubBusy: false,
      pubOpen: null,
      pubLine: t("go.reglages.publish_stopped"),
    });
  }

  /** The password's change (POST /api/me/password): the other sessions end; 401 a wrong
   * current password, 400 a new one under 12 characters (the server's rule). */
  private async sendPassword(): Promise<void> {
    const { pwCurrent, pwNew } = this.state;
    const refuse = (bad: "current" | "new", key: string) => {
      this.focus = `reglages.password-${bad}`;
      this.setState({ pwBad: bad, pwError: t(key) });
    };
    if (!pwCurrent || !pwNew)
      return refuse(pwCurrent ? "new" : "current", "go.reglages.password_empty");
    if (pwNew.length < 12) return refuse("new", "go.reglages.password_short");
    this.setState({ pwBusy: true, pwError: null, pwBad: null });
    try {
      await this.props.ctx.call<null>("POST", "/api/me/password", {
        current: pwCurrent,
        new: pwNew,
      });
    } catch (err) {
      if (!this.live || this.expired(err)) return;
      const st = err instanceof ApiError ? err.status : 0;
      const bad = st === 401 ? "current" : st === 400 ? "new" : null;
      if (bad) this.focus = `reglages.password-${bad}`;
      this.setState({
        pwBusy: false,
        pwBad: bad,
        pwError: t(
          st === 401
            ? "go.reglages.password_wrong"
            : st === 400
              ? "go.reglages.password_short"
              : "go.reglages.password_failed",
        ),
      });
      return;
    }
    if (!this.live) return;
    this.focus = "reglages.password";
    this.setState({
      pwOpen: false,
      pwBusy: false,
      pwCurrent: "",
      pwNew: "",
      pwBad: null,
      pwError: null,
      pwLine: t("go.reglages.password_done"),
    });
  }

  private delKey = new Held();

  /** Where a refused deletion leaves the keyboard: at `hook`, unless she went to another control
   * while she waited. What she types there must never reach the button. */
  private refused(hook: string): void {
    const at = document.activeElement;
    const elsewhere =
      at?.matches("a, button, input, select, summary, textarea") &&
      !at.closest("[data-go='reglages.delete-form']");
    if (!elsewhere) this.focus = hook;
  }

  private async sendDelete(): Promise<void> {
    if (this.state.delBusy) return;
    const byName = this.props.me.password === false;
    const value = this.state.delValue;
    if (!value) {
      this.focus = "reglages.delete-input";
      this.setState({
        delError: t(byName ? "board.delete.pseudonym_empty" : "board.delete.empty"),
      });
      return;
    }
    this.setState({ delBusy: true, delError: null });
    try {
      const proof = byName ? { pseudonym: value } : { password: value };
      // The access key, for an account of the team's that has one: held until the device
      // answers, so that the button asks it again in its own click (passkey.ts Held).
      let key = this.delKey.get();
      if (!key) {
        key = (await deleteAccount(proof))?.key ?? null;
        this.delKey.set(key);
      }
      if (key) {
        if (!canUseKeys()) throw new KeyError("other");
        this.setState({ delAsking: true });
        const credential = await useKey(key);
        // Left meanwhile (« annuler », the settings closed): a key given after that sends nothing.
        if (!this.live) return;
        this.setState({ delAsking: false });
        if (this.state.delValue !== value) return this.setState({ delBusy: false });
        this.delKey.set(null);
        await deleteAccount({ ...proof, credential });
      }
    } catch (err) {
      if (!this.live || this.expired(err)) return;
      if (err instanceof KeyError) {
        this.refused("reglages.delete-confirm");
        const line = err.why === "silent" ? "board.delete.key_silent" : "board.delete.key_unable";
        this.setState({ delBusy: false, delAsking: false, delError: t(line) });
        return;
      }
      const st = err instanceof ApiError ? err.status : 0;
      const code = err instanceof ApiError ? err.code : null;
      // What would pass if it were sent again asks for the password again: the page has just moved to
      // the line that refuses, and a key or a finger meant for something else can fall on the button.
      const passable = st !== 401 && st !== 400 && st !== 422;
      this.refused("reglages.delete-input");
      this.setState({
        delBusy: false,
        ...(passable && { delValue: "" }),
        delError: t(deleteError(st, code, byName)),
      });
      return;
    }
    forgetVisit(this.state.s?.pseudonym ?? this.props.me.pseudonym);
    const gone = this.state.s?.pseudonym ?? pseudonym(this.props.me);
    forgetKept(gone);
    await Queue.forgetAccount(gone.toLowerCase());
    await logout();
    // Said where she lands: the sign-in window, whose « continuer sans compte » is the map.
    sayNext({ key: "go.reglages.deleted", warn: false, why: null });
    void this.props.ctx.go({ compte: "connexion" }, { replace: true });
  }

  renderVals() {
    const s = this.state;
    const ctx = this.props.ctx;
    const me = this.props.me;
    // Listed only when public: a private account's choice would do nothing (game.py
    // leaderboard asks both), so it cannot be made, and the row says why.
    const off = s.s?.public === false;
    const value = (f: Flag) => (f === "leaderboard" && off ? false : s.s?.[f]);
    // What the choice shows is said beside it, before it is made: what « public » would do, what
    // it does, or that it does not yet (public from before the sentence), with « montrer le plan ».
    // An older API says nothing of the places: no word of a public profile's.
    const unshown = s.s?.public === true && s.s.places === false;
    const where = !s.s?.public
      ? "go.reglages.public_would"
      : unshown
        ? "go.reglages.public_unshown"
        : s.s.places
          ? "go.reglages.public_where"
          : null;
    const notes: Partial<Record<Flag, string>> = {
      ...(where && { public: t(where) }),
      ...(off && { leaderboard: t("go.reglages.board_private") }),
    };
    const flag = (
      f: Flag,
      name: string,
      group: string,
      words: [string, string],
      info?: string,
    ) => ({
      name: t(name),
      info: info ? t(`${info}`) : null,
      infoText: info ? t(`${info}_text`) : null,
      group: t(group),
      choices: [true, false].map((on, i) => ({
        text: t(words[i]),
        on: value(f) === on ? "on" : "",
        pressed: String(value(f) === on),
        busy: s.busy === f || (f === "leaderboard" && off),
        pick: () => void this.set(f, on),
        hook: `reglages.${f}`,
      })),
      note: notes[f] ?? null,
      noteId: notes[f] ? `go-rg-note-${f}` : null,
      show:
        f === "public" && unshown
          ? {
              text: t("go.reglages.show_places"),
              busy: s.busy === f,
              run: () => void this.showPlaces(),
            }
          : null,
      error: s.failed === f ? t("go.reglages.failed") : null,
    });
    const modes: ModeChoice[] = ["sombre", "clair", "auto"];
    const byName = me.password === false;
    this.long = Math.max(this.long, NAME_BESIDE.filter((n) => s.name.length > n).length);
    return {
      t: {
        loading: t("go.reglages.loading"),
        retry: t("go.reglages.retry"),
        pseudonym: t("go.reglages.pseudonym"),
        modify: t("go.reglages.modify"),
        osm: t("go.reglages.osm"),
        unlink: t("go.reglages.unlink"),
        link: t("go.reglages.link"),
        linkPassword: t("board.osm.link_password"),
        linkSubmit: t("board.osm.link_submit"),
        password: t("go.reglages.password"),
        passwordChange: t("go.reglages.password_change"),
        passwordCurrent: t("go.reglages.password_current"),
        passwordNew: t("go.reglages.password_new"),
        passwordSubmit: t("go.reglages.password_submit"),
        passwordCancel: t("go.reglages.password_cancel"),
        publish: t("go.reglages.publish"),
        publishAgain: t("go.reglages.publish_again"),
        pubInfo: t("go.reglages.publish_info"),
        pubLeaves: t("go.reglages.publish_leaves"),
        pubNever: t("go.reglages.publish_never"),
        pubPublic: t("go.reglages.publish_public"),
        pubPassword: t("go.reglages.publish_password"),
        pubAuthorise: t("go.reglages.publish_authorise"),
        pubCancel: t("go.reglages.publish_cancel"),
        pubStopWarn: t("go.reglages.publish_stop_warn"),
        pubStay: t("go.reglages.publish_stay"),
        sentTitle: t("go.reglages.sent_title"),
        newWindow: t("go.reglages.new_window"),
        data: t("go.reglages.data"),
        export: t("go.reglages.export"),
        session: t("go.reglages.session"),
        signout: t("go.reglages.signout"),
        mine: t("go.reglages.mine"),
        deleteInfo: t("go.reglages.delete_info"),
        deleteInfoText: t("go.reglages.delete_info_text"),
        delete: t("go.reglages.delete"),
        deleteWarn: t("board.delete.warn"),
        deleteConfirm: t("board.delete.confirm"),
        deleteCancel: t("board.delete.cancel"),
      },
      busy: String(s.loading),
      loading: s.loading,
      error: s.error,
      retry: () => void this.load(),
      s: s.s,
      // What was typed, a refusal under it (the account's own name came back over it).
      name: s.name,
      nameLong: ["", "lg", "lg xl"][this.long],
      nameBad: s.nameLine !== null && !s.nameOk ? "true" : null,
      nameLine: s.nameLine,
      nameCls: s.nameOk ? "ok" : "er",
      typeName: (e: DcEvent) => this.setState({ name: e.value, nameLine: null }),
      toggles: [
        flag(
          "public",
          "go.reglages.account",
          "go.reglages.account_group",
          ["go.reglages.public", "go.reglages.private"],
          "go.reglages.account_info",
        ),
        flag("history_pseudonym", "go.reglages.sign", "go.reglages.sign_group", [
          "go.reglages.yes",
          "go.reglages.no",
        ]),
        flag("leaderboard", "go.reglages.board", "go.reglages.board_group", [
          "go.reglages.yes",
          "go.reglages.no",
        ]),
        {
          name: t("go.reglages.theme"),
          info: null,
          infoText: null,
          group: t("go.reglages.theme_group"),
          note: null,
          noteId: null,
          show: null,
          error: null,
          choices: modes.map((m) => ({
            text: t(`go.reglages.mode.${m}`),
            on: s.mode === m ? "on" : "",
            pressed: String(s.mode === m),
            busy: false,
            pick: () => {
              chooseMode(m);
              this.setState({ mode: m });
            },
            hook: "reglages.theme",
          })),
        },
      ],
      // An older API says nothing of the link: no row.
      osm:
        typeof me.osm === "boolean"
          ? {
              state: t(s.osm ? "go.reglages.osm_linked" : "go.reglages.osm_none"),
              unlink: s.osm && !byName ? () => void this.unlinkOsm() : null,
              link: s.osm
                ? null
                : () => {
                    this.focus = s.linkOpen ? "reglages.osm-link" : "reglages.osm-password";
                    this.setState({
                      linkOpen: !s.linkOpen,
                      linkPassword: "",
                      osmBad: false,
                      osmLine: null,
                    });
                  },
              open: String(s.linkOpen),
              form: !s.osm && s.linkOpen,
              value: s.linkPassword,
              type: (e: DcEvent) => this.setState({ linkPassword: e.value }),
              line: s.osmLine,
              cls: s.osmBad ? "er" : "ok",
              role: s.osmBad ? "alert" : "status",
              bad: s.osmBad && s.linkOpen ? "true" : null,
              described: s.osmBad ? "go-rg-osm-line" : null,
            }
          : null,
      // An account made with OpenStreetMap has no password to change.
      pw:
        me.password === false
          ? null
          : {
              open: String(s.pwOpen),
              form: s.pwOpen,
              toggle: () => {
                this.focus = s.pwOpen ? "reglages.password" : "reglages.password-current";
                this.setState({
                  pwOpen: !s.pwOpen,
                  pwCurrent: "",
                  pwNew: "",
                  pwBad: null,
                  pwError: null,
                  pwLine: null,
                });
              },
              current: s.pwCurrent,
              next: s.pwNew,
              typeCurrent: (e: DcEvent) => this.setState({ pwCurrent: e.value }),
              typeNew: (e: DcEvent) => this.setState({ pwNew: e.value }),
              badCurrent: s.pwBad === "current" ? "true" : null,
              badNew: s.pwBad === "new" ? "true" : null,
              described: s.pwError ? "go-rg-pw-error" : null,
              busy: s.pwBusy,
              error: s.pwError,
              line: s.pwLine,
            },
      pub: this.publication(),
      exporting: s.exporting,
      exportData: () => void this.exportAll(),
      exportLine: s.exportLine,
      signOut: async () => {
        await logout();
        void ctx.go({ compte: null }, { replace: true });
      },
      del: {
        open: String(s.delOpen),
        form: s.delOpen,
        toggle: () => {
          this.focus = s.delOpen ? "reglages.delete" : "reglages.delete-input";
          this.delKey.set(null);
          stopAsking();
          this.setState({ delOpen: !s.delOpen, delValue: "", delError: null });
        },
        bad: s.delError ? "true" : null,
        described: s.delError ? "go-rg-del-error" : null,
        label: t(byName ? "board.delete.pseudonym" : "board.delete.password"),
        type: byName ? "text" : "password",
        auto: byName ? "off" : "current-password",
        value: s.delValue,
        typeIn: (e: DcEvent) => this.setState({ delValue: e.value }),
        busy: s.delBusy,
        // Once sent, the deletion is not called back: « annuler » would only hide it.
        sent: s.delBusy && !s.delAsking,
        error: s.delError,
      },
    };
  }

  /** The publication's rows; null when the site or the API does not offer it. */
  private publication() {
    const s = this.state;
    const sync = s.sync;
    if (!sync) return null;
    const on = sync.on;
    const open = (which: "enable" | "stop" | null) => {
      const next = s.pubOpen === which ? null : which;
      this.focus =
        next === "enable"
          ? this.props.me.password === false
            ? "reglages.publish-send"
            : "reglages.publish-password"
          : next === "stop"
            ? "reglages.publish-stop-send"
            : "reglages.publish";
      this.setState({
        pubOpen: next,
        pubPassword: "",
        pubBad: false,
        pubError: null,
        pubLine: null,
      });
    };
    const states: { hook: string; text: string }[] = [];
    const state = (key: string, text = key) =>
      states.push({
        hook: `reglages.publish-state-${key}`,
        text: t(`go.reglages.publish_${text}`),
      });
    if (sync.suspended) state("suspended");
    if (sync.last_error === "revoked" && !on) state("revoked");
    if (on && sync.last_error && sync.last_error !== "revoked") state(sync.last_error);
    if (sync.server === "dev") state("dev");
    const blocked = on && sync.last_error === "blocked";
    const ask = this.props.me.password !== false;
    return {
      state: on
        ? sync.since
          ? t("go.reglages.publish_on_since", { month: monthYear(sync.since) })
          : t("go.reglages.publish_on")
        : t("go.reglages.publish_off"),
      main: () => open(on ? "stop" : "enable"),
      mainText: t(on ? "go.reglages.publish_stop" : "go.reglages.publish_start"),
      openMain: String(s.pubOpen === (on ? "stop" : "enable")),
      mainForm: on ? "go-rg-pub-off" : "go-rg-pub-on",
      again: blocked ? () => open("enable") : null,
      openAgain: String(s.pubOpen === "enable"),
      states,
      sent: sync.history.length ? sentRows(sync.history, sync.url) : null,
      enable: s.pubOpen === "enable",
      stop: s.pubOpen === "stop",
      leaves: LEAVES.map((k) => ({ text: t(`go.reglages.publish_leaves.${k}`) })),
      ask,
      value: s.pubPassword,
      type: (e: DcEvent) => this.setState({ pubPassword: e.value }),
      bad: s.pubBad ? "true" : null,
      described: s.pubError ? "go-rg-pub-error" : null,
      busy: s.pubBusy,
      error: s.pubError,
      cancel: () => open(s.pubOpen),
      line: s.pubLine,
    };
  }

  /** A form sent (Enter or its button): the one its hook names. */
  submit(form: string | undefined): void {
    if (form === "reglages.pseudonym-form") void this.saveName();
    else if (form === "reglages.osm-form") void this.sendLink();
    else if (form === "reglages.publish-form") void this.sendPublish();
    else if (form === "reglages.publish-stop-form") void this.sendStop();
    else if (form === "reglages.password-form") void this.sendPassword();
    else if (form === "reglages.delete-form") void this.sendDelete();
  }

  componentWillUnmount(): void {
    this.live = false;
    stopAsking();
  }
}

/** The settings drawn into `box` (the dialog's body); its unmount. */
export function mountReglages(
  box: Element,
  ctx: Ctx,
  me: Me,
  changed: () => void,
): DcMounted<Reglages> {
  const m = mountView(box, Reglages, { ctx, me, changed }, template);
  m.view.box = box;
  // The forms' submit (dc.ts binds no submit): read here, the page never reloads.
  const submit = (e: Event) => {
    e.preventDefault();
    m.view.submit((e.target as HTMLElement | null)?.dataset.go);
  };
  box.addEventListener("submit", submit);
  // Enter held down sends a form once: its refusal is not answered by the same press.
  const heldKey = (e: KeyboardEvent) => {
    if (e.repeat && e.key === "Enter" && (e.target as Element | null)?.closest("form"))
      e.preventDefault();
  };
  box.addEventListener("keydown", heldKey as EventListener);
  // The bar's own switch, while the settings are open.
  onTheme(
    () => m.view.setState({ mode: modeChoice() }),
    () => m.view.live,
  );
  void m.view.load();
  return {
    ...m,
    unmount() {
      box.removeEventListener("submit", submit);
      box.removeEventListener("keydown", heldKey as EventListener);
      m.unmount();
    },
  };
}
