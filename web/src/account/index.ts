// The account's screen as it was before Surveillance Go (lot « comptes »): signed in, the
// leaderboard of board 26a in the camera sheet's place (profile/leaderboard.ts), until the
// account's lot draws G-Compte as a full page. Signing in is go/connexion/ (C-Connexion,
// C-Pseudo), which also reads the way back from OpenStreetMap (go/connexion/land.ts).

import { t } from "../i18n";
import { openLeaderboard } from "../profile/leaderboard";
import type { Why } from "./back";
import { forgetSync } from "./osm";
import { logout, onSession, type Session } from "./session";

/** What main.ts lends the account's sheet: the camera sheet's panel (#sheet), opened in
 * place of whatever it showed (the camera, the area, the focus let go). */
export type SheetHost = {
  /** #sheet: a sheet renders into it, then calls `show`. */
  sheet: HTMLElement;
  /** Show what was rendered, at that height on a phone (bottomsheet.ts). */
  show(state?: "peek" | "half" | "full"): void;
  /** Close the sheet (as its × does). */
  close(): void;
  /** The phone's handle: peek → half → full. */
  step(): void;
  /** « Mes caméras » (lot U): a camera's sheet by id in this panel (profile/context.ts). */
  openCamera?: (id: string, at: [number, number] | null) => Promise<boolean>;
};

/** A line said at the top of the account's screen (its catalogue key). */
export type Notice = {
  key: string;
  params?: Record<string, string>;
  warn?: boolean;
  why?: Why | null;
};

export class Account {
  private state: Session = { state: "unknown" };

  constructor(private host: SheetHost) {
    onSession((s) => {
      this.state = s;
      // Another account, or none: the OSM synchronisation's answer kept for the page was the
      // previous one's.
      forgetSync();
    });
  }

  /** The account's screen once signed in (26a's leaderboard); false when signed out (the
   * caller opens the sign-in). */
  open(notice?: Notice | null): boolean {
    if (this.state.state !== "signed") return false;
    const host = this.host;
    openLeaderboard({
      sheet: host.sheet,
      show: () => {
        host.show("half");
        host.sheet.querySelector(".sheet-paper")?.setAttribute("data-account", "profile");
      },
      close: () => host.close(),
      grab: () => host.step(),
      me: this.state.me,
      // The screen has asked DELETE /api/session (or deleted the account): the page forgets
      // the account (logout's request again is harmless).
      signedOut: () => void logout(),
      notice: notice ? t(notice.key, notice.params) : undefined,
      why: notice?.why ?? null,
      openCamera: host.openCamera,
    });
    return true;
  }
}
