// What the register's reports (registre.ts, the suivi's fifth tab in a build with the index)
// take from the page: their place (a container of the suivi, its punk skin: review.css), the
// frame they draw (one heading focused, a line said at its top) and a small button.
import type { Who } from "./auth";
import { el } from "./rows";

export type AdminNav = {
  readonly who: Who;
  /** A head above the view (the suivi draws its own: an empty element). */
  head(current: string): HTMLElement;
  /** The address of a view (the interface and mode kept). */
  href(params: Record<string, string>): string;
  /** Open a view (`params`), `note` said at its top. */
  go(params: Record<string, string>, how: "push" | "replace", note?: string | null): void;
  /** A link that opens its view in place on a plain click. */
  inPlace(a: HTMLAnchorElement, go: () => void): HTMLAnchorElement;
  /** A refused call that ends the view (401: the sign-in; the API down). */
  fail(e: unknown): void;
};

/** A view's frame into `app`: `top`, its main with one heading and, under it, `note` (a line
 * said at the top). The heading takes the focus once the caller has filled the view. */
export function frame(
  app: HTMLElement,
  top: HTMLElement,
  id: string,
  title: string,
  note: string | null,
  h1InTop = false,
): { main: HTMLElement; h1: HTMLHeadingElement; note: HTMLElement; focus(): void } {
  const main = el("div", "", "review-main review-admin");
  main.id = id;
  // The suivi's page has its h1 (« Suivi »): the register's title is the tab's heading.
  const h1 = el("h2", title) as unknown as HTMLHeadingElement;
  h1.tabIndex = -1;
  const line = el("p", "", "review-note");
  line.setAttribute("role", "status");
  line.hidden = !note;
  // Written once the line is in the page: a status present at insertion is not reliably
  // read aloud.
  if (note) window.setTimeout(() => (line.textContent = note), 50);
  if (h1InTop) top.append(h1);
  else main.append(h1);
  main.append(line);
  app.replaceChildren(top, main);
  return {
    main,
    h1,
    note: line,
    focus() {
      if (!main.isConnected) return;
      h1.focus({ preventScroll: true });
    },
  };
}

/** A small button. */
export function button(text: string, cls = "review-button small"): HTMLButtonElement {
  const b = el("button", text, cls);
  b.type = "button";
  return b;
}
