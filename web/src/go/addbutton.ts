// The map's own « ＋ Ajouter » (participate/index.ts, #fab-add), pressed from a screen that offers
// an add: the welcome, the account.

/** Not there yet when the page was opened from its address and the map's participation is still
 * loading: waited for (up to 8 s) rather than missed. */
function addButton(): Promise<HTMLElement | null> {
  const find = () => document.getElementById("fab-add");
  const there = find();
  if (there) return Promise.resolve(there);
  return new Promise((done) => {
    const watch = new MutationObserver(() => {
      const fab = find();
      if (!fab) return;
      watch.disconnect();
      clearTimeout(late);
      done(fab);
    });
    const late = setTimeout(() => {
      watch.disconnect();
      done(null);
    }, 8000);
    watch.observe(document.body, { childList: true, subtree: true });
  });
}

/** Press it; zoomed out it opens nothing and says « zoomez pour ajouter »: the focus goes there. */
export async function pressAdd(): Promise<void> {
  const fab = await addButton();
  if (fab?.getAttribute("aria-disabled") === "true") fab.focus({ preventScroll: true });
  else fab?.click();
}
