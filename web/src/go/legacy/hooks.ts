// What main.ts lends the old screens' adapters (go/legacy/*.ts): the openers and closers the
// map page had before the shell. Each adapter is one old screen in its punk skin, mounted by a
// route of the registry (go/views.ts, host "legacy"); a lot that redraws the screen deletes its
// adapter and the hooks only it used. This file goes with the last adapter.
import type { Account } from "../../account";
import type { FilterPanel } from "../../filters";
import type * as LegalKit from "../../legal";
import type { Welcome } from "../../welcome";
import type { Ctx } from "../views.ts";

export type LegacyHooks = {
  /** A camera's sheet in #sheet (punk), by id: its tile's feature, or a pending add's, waiting
   * for the map to load it (a link). False when neither is found. */
  openCamera(id: string): Promise<boolean>;
  /** A commune's or a département's sheet in #sheet, by code (?insee=, ?dep=). */
  openArea(code: string): Promise<void>;
  /** The account's sheet in #sheet (its sign-in when signed out). */
  account: Account | null;
  /** The filters' machine (#filters): open or closed, told when it closes by itself. */
  filters: FilterPanel;
  welcome: Welcome | null;
  legal: typeof LegalKit | null;
  /** The route showing `what` in #sheet is gone: #sheet closed if it still shows it once the
   * next screen is mounted (a camera's id, an area's code, "account"). */
  release(what: string): void;
};

/** The context an adapter reads: the views' context and the hooks. */
export type LegacyCtx = Ctx & { legacy: LegacyHooks };
