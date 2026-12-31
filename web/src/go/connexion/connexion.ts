// Signing in (boards C-Connexion, C-Pseudo; the phone's -tel the same markup under the phone
// query): a window over the map, in the shell's modal host (?compte=connexion). Signed out:
// « Un compte OpenStreetMap suffit… », « se connecter avec OpenStreetMap ↗ » (the API's flow,
// account/osm.ts loginHref: back to this page, or to the camera whose sheet asked), « continuer
// sans compte », « rien n'est publié sur OpenStreetMap sans votre accord » (true: nothing leaves
// to OpenStreetMap but by the person's own choice in her settings, and nothing unreviewed
// leaves at all), « vos données → » (the privacy page). Back from OpenStreetMap the first time
// (?osm=signup, go/connexion/land.ts): « Bienvenue », the pseudonym the API suggests, « ↻ un
// autre », private or public, « c'est parti » (POST /api/osm/signup, then the visibility by
// POST /api/me/settings). The other returns land here with their line when signed out. The
// password form (?compte=motdepasse, an address nothing links to: the team's and the test
// accounts) is the same window. Signed in, this address opens the account.
// With a visitor's sends waiting here (publier.ts), it is the window that publishes them (G-Publier,
// G-Bienvenue): their camera shown, « plus tard » back to it; a first sign-in publishes what it has
// been shown by « publier ma caméra » alone, an account that exists by the sign-in itself.

import {
  cameraAddress,
  comeBackTo,
  forgetSync,
  loginHref,
  osmStatus,
  osmTestServer,
  type SignupRead,
  sendSignup,
  validPseudonym,
} from "../../account/osm";
import { loadSession, login } from "../../account/session";
import { siteConfig } from "../../config";
import { DEBUG } from "../../debug";
import { t } from "../../i18n";
import type { Kind } from "../../icons.ts";
import { CONTACT } from "../../legal/contact";
import { endFirstLoad } from "../../loading";
import { Queue } from "../../participate/queue.ts";
import { elsewhere, type Handler, mount as mountView, type Rich, View } from "../dc.ts";
import type { Params } from "../router.ts";
import { stickerSvg } from "../stickers.ts";
import type { Ctx, Mounted } from "../views.ts";
import template from "./connexion.html?raw";
import {
  endPseudonym,
  landing,
  landingOnAccount,
  type Notice,
  pendingPseudonym,
  sayNext,
  takeNotice,
  takePassword,
} from "./land.ts";
import { another } from "./landing.ts";
import { type Pending, pendings, staysKey } from "./publier.ts";
import "./connexion.css";

/** The privacy page (legal/pages.ts), « vos données → ». */
const PRIVACY = { page: "confidentialite" };

/** « Me contacter » (no OpenStreetMap sign-in offered) and « Mot de passe oublié ? »: a
 * mailto to the address the deploy gives the build, with a subject and a body to fill in. */
export function mailto(kind: "ask" | "forgot"): string {
  const subject = encodeURIComponent(t(`account.mail.${kind}.subject`));
  const body = encodeURIComponent(t(`account.mail.${kind}.body`));
  return `mailto:${CONTACT}?subject=${subject}&body=${body}`;
}

type Step = "waiting" | "signin" | "pseudo" | "password";
type Props = {
  ctx: Ctx;
  root: HTMLElement;
};
type State = {
  step: Step;
  osm: boolean;
  notice: Notice | null;
  busy: boolean;
  pseudoMsg: string | null;
  formMsg: string | null;
  public: boolean;
  /** The fields (go/dc.ts keeps an unfocused field to the value it renders). */
  typed: string;
  user: string;
  secret: string;
  /** What waits on the device for somebody to publish it. */
  cams: Pending[];
};

class Connexion extends View<Props, State> {
  suggestion = "";
  tries = 1;
  constructor(props: Props) {
    super(props);
    this.state = {
      step: "waiting",
      osm: false,
      notice: null,
      busy: false,
      pseudoMsg: null,
      formMsg: null,
      public: false,
      typed: "",
      user: "",
      secret: "",
      cams: [],
    };
  }

  renderVals() {
    const { ctx } = this.props;
    const s = this.state;
    const go =
      (change: Record<string, string | null>): Handler =>
      (e) => {
        e.preventDefault();
        void ctx.go(change);
      };
    const close: Handler = (e) => {
      e.preventDefault();
      void ctx.close(this.under);
    };
    // The window that publishes: a camera's own, or whatever waits here.
    const { cams } = s;
    const n = s.notice;
    const [before, after] = t("legal.accept", { conditions: "{conditions}" }).split("{conditions}");
    const accept: Rich = [
      before,
      { a: { href: ctx.href({ page: "conditions" }), text: t("legal.accept.link") } },
      after ?? "",
    ];
    return {
      t: {
        close: t("go.connexion.close"),
        waiting: t("loading.said.account"),
        test: t("account.osm_test"),
        contact: t("account.contact"),
        leave: t("go.publier.later"),
        data: t("go.connexion.data"),
        pseudonym: t("go.connexion.pseudonym"),
        another: t("go.connexion.another"),
        account: t("go.connexion.account"),
        private: t("go.connexion.private"),
        privateSub: t("go.connexion.private_sub"),
        public: t("go.connexion.public"),
        publicSub: t("go.connexion.public_sub"),
        later: t("go.connexion.later"),
        user: t("account.form.pseudonym"),
        secret: t("account.form.password"),
        enter: t("account.form.submit"),
        forgot: t("account.form.forgot"),
      },
      step: s.step,
      title: t(
        s.step === "pseudo"
          ? "go.connexion.welcome"
          : !cams.length || s.step === "password"
            ? "go.connexion.title"
            : cams.some((c) => c.add)
              ? "go.publier.title.add"
              : "go.publier.title.edit",
      ),
      cams:
        s.step === "password" || s.step === "waiting"
          ? []
          : cams.map((c) => ({ ...c, points: c.points ? `+${c.points}` : null })),
      osmWords: t(cams.length ? "go.publier.osm" : "go.connexion.osm"),
      without: t(cams.length ? "go.publier.later" : "go.connexion.without"),
      kept: t(cams.length ? "go.publier.only" : "go.connexion.kept"),
      stays: cams.length ? t(staysKey()) : null,
      goWords: t(
        !cams.length
          ? "go.connexion.go"
          : cams.length > 1
            ? "go.publier.mine.all"
            : cams[0].add
              ? "go.publier.mine.add"
              : "go.publier.mine.edit",
      ),
      later: () => void this.sendPseudo(false),
      // The first sign-in is the end of a way in: no ✕ on its board.
      closable: s.step !== "pseudo",
      busy: s.busy,
      waiting: s.step === "waiting",
      signin: s.step === "signin",
      pseudo: s.step === "pseudo",
      password: s.step === "password",
      notice: n
        ? {
            text: t(n.key, n.params),
            role: n.warn ? "alert" : "status",
            cls: n.warn ? "l nt warn" : "l nt",
          }
        : null,
      // The server's reason for a failure, under ?debug=1 only.
      why: DEBUG && n?.why ? t("account.osm.why", { code: n.why }) : null,
      lead: t(
        !s.osm
          ? "account.lead"
          : siteConfig().signups
            ? cams.length
              ? "go.publier.lead"
              : "go.connexion.lead"
            : "account.osm_lead_closed",
      ),
      osm: s.osm,
      test: s.osm && osmTestServer(),
      contact: !s.osm,
      contactHref: mailto("ask"),
      osmHref: this.keyHref(),
      leave: (e: Parameters<Handler>[0]) => this.leave(e),
      homeHref: ctx.href({}),
      close,
      dataHref: ctx.href(PRIVACY),
      data: go(PRIVACY),
      another: () => this.another(),
      typed: s.typed,
      type: (e: Parameters<Handler>[0]) => {
        this.setState({ typed: e.value });
        const p = pendingPseudonym();
        if (p) p.typed = e.value;
      },
      user: s.user,
      secret: s.secret,
      typeUser: (e: Parameters<Handler>[0]) => this.setState({ user: e.value }),
      typeSecret: (e: Parameters<Handler>[0]) => this.setState({ secret: e.value }),
      pseudoInvalid: s.pseudoMsg !== null,
      pseudoDescribed: s.pseudoMsg ? "go-connexion-msg" : null,
      pseudoMsg: s.pseudoMsg,
      priv: !s.public,
      pub: s.public,
      privCls: s.public ? "" : "on",
      pubCls: s.public ? "on" : "",
      pickPrivate: () => this.pick(false),
      pickPublic: () => this.pick(true),
      accept,
      formInvalid: s.formMsg !== null,
      formDescribed: s.formMsg ? "go-connexion-form-error" : null,
      formMsg: s.formMsg,
      forgotHref: mailto("forgot"),
    };
  }

  /** The camera this window was opened for: what ✕ and « plus tard » come back to. */
  camera: string | null = null;
  private get under(): Record<string, string> {
    return this.camera ? { cam: this.camera } : {};
  }

  /** The key's address: back to the camera to publish, or to the page as it is. */
  private keyHref(): string {
    const back = this.camera ?? this.state.cams[0]?.camera;
    if (!back || !this.state.cams.length) return loginHref();
    const at = new URL(cameraAddress(back), window.location.href);
    at.searchParams.delete("compte");
    return loginHref(at.pathname + at.search + at.hash);
  }

  /** The stickers of the cameras shown, drawn once their boxes are there. */
  componentDidUpdate(): void {
    for (const slot of this.props.root.querySelectorAll<HTMLElement>("[data-sticker]")) {
      const kind = slot.dataset.sticker ?? "";
      if (slot.dataset.drawn === kind) continue;
      slot.dataset.drawn = kind;
      slot.replaceChildren(stickerSvg(kind as Kind, { size: Number(slot.dataset.size) }));
    }
  }

  private el<T extends HTMLElement>(hook: string): T | null {
    return this.props.root.querySelector<T>(`[data-go='${hook}']`);
  }

  /** The key to OpenStreetMap: the page as it is when it is used. Leaving, the window says
   * « Chargement de votre compte » (the browser keeps this page until the next one paints,
   * through OpenStreetMap's redirects). Not for a new tab or window. */
  private leave(e: Parameters<Handler>[0]): void {
    const a = e.currentTarget as HTMLAnchorElement;
    a.href = this.keyHref();
    const m = e.nativeEvent as MouseEvent;
    if (m.button !== 0 || m.ctrlKey || m.metaKey || m.shiftKey || m.altKey) return;
    e.preventDefault();
    const href = a.href;
    this.setState({ step: "waiting", notice: null });
    window.location.assign(href);
  }

  private pick(pub: boolean): void {
    this.setState({ public: pub });
    const p = pendingPseudonym();
    if (p) p.public = pub;
  }

  /** « ↻ un autre »: the suggestion with the next number, as the API numbers a taken one. */
  private another(): void {
    this.tries += 1;
    const typed = another(this.suggestion, this.tries);
    this.setState({ pseudoMsg: null, typed });
    const p = pendingPseudonym();
    if (p) p.typed = typed;
  }

  /** Where to start: a return still read (« Chargement »), a first sign-in's pseudonym, the
   * password form, or the sign-in with its line. */
  async start(params: Params): Promise<void> {
    this.camera = params.compte === "connexion" ? (params.cam ?? null) : null;
    const reading = landing();
    if (reading) {
      endFirstLoad();
      const l = await reading;
      // Landed signed in: main.ts opens the account, which says the line (not taken here).
      if (l.to === "account" || l.to === "nothing") return;
    }
    if (!this.live) return;
    const p = pendingPseudonym();
    if (p) {
      const [read, cams] = await Promise.all([p.read, pendings()]);
      if (!this.live) return;
      if (read.ok) {
        this.setState({ cams });
        this.showPseudo(read, p.typed, p.public);
        return;
      }
      endPseudonym();
      const key =
        read.why === "expired"
          ? "account.signup.expired"
          : read.why === "closed"
            ? "account.signup.closed"
            : "account.signup.unreadable";
      await this.showSignin({ key, warn: true, why: null });
      return;
    }
    if (takePassword() || params.compte === "motdepasse") {
      this.setState({ step: "password", notice: takeNotice() });
      this.focus("connexion.user");
      return;
    }
    await this.showSignin(takeNotice());
  }

  live = true;

  private async showSignin(notice: Notice | null): Promise<void> {
    const [status, all] = await Promise.all([osmStatus(), pendings()]);
    if (!this.live) return;
    const own = all.filter((c) => c.camera === this.camera);
    const cams = this.camera ? own : all;
    this.setState({ step: "signin", osm: status.login, notice, busy: false, cams });
    this.focus("connexion.title");
  }

  private showPseudo(read: SignupRead & { ok: true }, typed: string | null, pub: boolean): void {
    this.suggestion = read.signup.suggestion;
    this.setState({
      step: "pseudo",
      public: pub,
      notice: null,
      typed: typed ?? read.signup.suggestion,
    });
    this.focus("connexion.pseudonym");
  }

  private focus(hook: string): void {
    queueMicrotask(() => this.el<HTMLElement>(hook)?.focus({ preventScroll: true }));
  }

  /** « c'est parti »: the account made and signed in (POST /api/osm/signup), then public if
   * so chosen (POST /api/me/settings; refused or offline, it stays private, the default),
   * then the account's page, or the camera it publishes. `publish`: what waits here and is shown
   * is its own; else it stays on the device, for somebody to publish from its sheet. Set aside
   * before the account exists, whatever becomes of this page nothing leaves unsaid. */
  async sendPseudo(publish = true): Promise<void> {
    if (this.state.busy) return;
    const input = this.el<HTMLInputElement>("connexion.pseudonym");
    if (!input) return;
    const value = this.state.typed.trim();
    if (!validPseudonym(value)) {
      this.setState({ pseudoMsg: t("account.signup.invalid") });
      input.focus();
      return;
    }
    this.setState({ busy: true });
    const { cams } = this.state;
    const aside = await Queue.leaveAside().catch((): string[] => []);
    const result = await sendSignup(value);
    if (result === "ok" && publish)
      await Queue.putBack(
        cams.flatMap((c) => c.uuids),
        value,
      ).catch(() => undefined);
    else if (result !== "ok") await Queue.putBack(aside).catch(() => undefined);
    if (!this.live) return;
    this.setState({ busy: false });
    if (result === "ok") {
      const pub = this.state.public;
      endPseudonym();
      if (pub)
        await this.props.ctx
          // Chosen under its sentence (go.connexion.public_sub): the profile may say where.
          .call("POST", "/api/me/settings", { public: true, places_said: true })
          .catch(() => undefined);
      forgetSync();
      await loadSession();
      if (publish && cams.length) {
        const shown = cams.find((c) => c.camera === this.camera) ?? cams[0];
        void this.props.ctx.go({ cam: shown.camera }, { replace: true });
        return;
      }
      sayNext({ key: "account.signup.done", params: { name: value }, warn: false, why: null });
      void this.props.ctx.go({ compte: "" }, { replace: true });
      return;
    }
    if (result === "expired" || result === "osm_taken" || result === "closed") {
      endPseudonym();
      await this.showSignin({ key: `account.signup.${result}`, warn: true, why: null });
      return;
    }
    const key =
      result === "taken"
        ? "account.signup.taken"
        : result === "invalid"
          ? "account.signup.invalid"
          : result === "offline"
            ? "account.signup.offline"
            : "account.signup.failed";
    this.setState({ pseudoMsg: t(key) });
    if (result === "taken" || result === "invalid") input.select();
  }

  /** « Entrer » (the password form): signed in, the account's page; a refusal said, the
   * password emptied. The server answers a refusal after a delay that doubles: the key stays
   * held meanwhile. */
  async sendPassword(): Promise<void> {
    if (this.state.busy) return;
    this.setState({ busy: true });
    const result = await login(this.state.user.trim(), this.state.secret);
    if (!this.live) return;
    this.setState({ busy: false });
    if (result === "ok") {
      forgetSync();
      void this.props.ctx.go({ compte: "" }, { replace: true });
      return;
    }
    this.setState({
      secret: result === "credentials" ? "" : this.state.secret,
      formMsg: t(
        result === "credentials"
          ? "account.form.error"
          : result === "offline"
            ? "account.form.offline"
            : "account.form.failed",
      ),
    });
    if (result === "credentials") this.focus("connexion.secret");
  }

  componentWillUnmount(): void {
    this.live = false;
  }
}

export function mount(host: HTMLElement, params: Params, ctx: Ctx): Mounted {
  // Signed in: this address is the account's (a return already read goes there by itself).
  if (ctx.session().state === "signed" && !landing() && !pendingPseudonym()) {
    const to: Record<string, string> = params.cam ? { cam: params.cam } : { compte: "" };
    if (!landingOnAccount()) queueMicrotask(() => void ctx.go(to, { replace: true }));
    return { unmount() {} };
  }
  ctx.host.label(t("go.connexion.title"));
  const m = mountView(host, Connexion, { ctx, root: host }, template);
  const view = m.view;
  const submit = (e: Event) => {
    e.preventDefault();
    const form = e.target as HTMLElement;
    if (form.dataset.go === "connexion.pseudo-form") void view.sendPseudo();
    else if (form.dataset.go === "connexion.password-form") void view.sendPassword();
  };
  host.addEventListener("submit", submit);
  // « conditions d'utilisation… » in its sentence: the legal page through the router (Back
  // brings the pseudonym's screen again, what was typed kept).
  const follow = (e: MouseEvent) => {
    const a = (e.target as Element).closest("a");
    if (!a?.closest(".acc") || e.button !== 0 || elsewhere(e, a)) return;
    e.preventDefault();
    void ctx.go({ page: "conditions" });
  };
  host.addEventListener("click", follow);
  // Back from the browser's history to a page that had left for OpenStreetMap: the window
  // again, not its « Chargement ».
  const shown = (e: PageTransitionEvent) => {
    if (e.persisted && view.state.step === "waiting" && !landing()) void view.start(params);
  };
  window.addEventListener("pageshow", shown);
  void view.start(params);
  return {
    unmount() {
      host.removeEventListener("submit", submit);
      host.removeEventListener("click", follow);
      window.removeEventListener("pageshow", shown);
      // Gone without a sign-in: the next one comes back where it is opened.
      comeBackTo(null);
      m.unmount();
    },
  };
}
