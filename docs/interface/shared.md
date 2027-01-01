# Shared: one interface and its bricks

The interface as a whole and what every screen shares: Surveillance Go. Each screen's own
page is its zone's file (README).

## In force

### 1.1 One interface

- **Surveillance Go** is the only interface: the page is `html[data-ui="go"]` (`theme.ts`
  initTheme, called first by `main.ts`). The older choices are gone: `?ui=classique`,
  `?ui=classic`, `?ui=punk` and a choice kept on the device (`lacarte.ui`) change nothing
  (`web/tests/loading.test.ts`, `web/bench/smoke-theme.mjs`). Punk's rules (`theme/punk/`) apply
  only inside an element that carries `data-ui="punk"`: the register's frame, its reports'
  tab in /revue, the `#sheet` and `#estimate` elements of `index.html`.
- **Light or dark**: following the phone on a first visit, then the mode button's choice,
  kept on the device (`lacarte.mode`) and written in the link as `?mode=clair|sombre|auto`
  (`theme.ts` modeChoice). A change of the phone's mode repaints the open map in place
  (`main.ts` restyle). The browser's own band (an iPhone's, behind the hour) takes the page's
  ground in the mode shown (`theme-color`, theme.ts paintBrowser).
- **The product's name** is « Surveillance Go » (`app.name`). It is written at build time
  from `fr.json` into `index.html` by `web/vite.config.ts`'s head-strings plugin (`%t:key%`;
  an unknown key stops the build): the title, the description, the Open Graph tags
  (`share.*`, `twitter:card`, `og:url` and `og:image` `/og.jpg` 1200×630, absolute from the
  deploy's host `VITE_SITE_URL`, left out of a build without it), the favicons (PNG 16 / 32
  on nothing, light and dark by the system's mode), the Apple icon and the manifest's icons, all made by
  `web/scripts/icons.mjs`, with a `/favicon.ico` for what names no icon. Their addresses, and the
  manifest's, carry the print of what they hold (`?v=`, `vite.config.ts`): a browser keeps an icon by
  its address for months. The manifest is named by `public/carte-prepaint.js`, and not on an iPhone,
  where an icon opens the page it was made from (map.md 1.11). Checked by `web/bench/smoke-launch.mjs`.

### 1.2 What every screen keeps

- **No zoom of the page** (`gestures.ts`, `style.css`): every element says
  `touch-action: pan-x pan-y` (scrolling and taps; no pinch nor double-tap zoom), WebKit's
  `gesturestart` and `gesturechange` are cancelled wherever they start but on the map, which
  keeps its own zoom. Every text field is 16 px on a phone (under it an iPhone zooms the
  page on the focused field). The viewport has no `maximum-scale` nor `user-scalable`. If the
  page is zoomed all the same (`visualViewport.scale` over 1.01), the root carries
  `data-page-zoomed` and every gesture is allowed again so that two fingers or a double tap
  zoom it back. Checked by `web/bench/smoke-formats.mjs` on every touch format; only a real
  iPhone shows WebKit's focus zoom.
- **Nothing written in a page runs or styles it**: every answer carries one strict
  Content-Security-Policy (`deploy/site.py` `CSP`: scripts, styles, fonts and API of the site
  alone; `/licences.txt`, a plain text, has `TEXT_CSP`: the style Safari writes to fold its lines, and
  nothing else). No `<script>` nor `on…=` with code in it, no `style` attribute set from a string of
  markup: a screen's templates go through `go/dc.ts` (nodes made one by one, styles by the
  CSSOM), a pre-paint is a file of `public/`. Checked by `web/bench/smoke-policy.mjs` (the gate's steps « policy-… »): every screen,
  signing in with OpenStreetMap and `/revue` behind a real Caddy, and a camera's name that is
  markup.
- **One sentence per case** (`fr.json`, `messages.ts`): a number goes through the plural, given
  as a number or as it is written (« 1 234 »); a gender or an elision has its own key. No
  sentence is glued from pieces.
- **Reduced motion**: nothing moves and nothing waits — what a send animates is there whole at
  once. The rule that stops an animation wins over the one that starts it (`theme-go.test.ts`).
- **The text alone grown** (a browser's text-only zoom): the footers of the sheet, of « ajouter »,
  of « modifier » and of the filters put their buttons on a second line, on screen still; at the
  normal size nothing moves. At 200 % by `smoke-fiche.mjs`, `-ajouter`, `-modifier`, `-territoires`.
- **A phone's keyboard** (`keyboard.ts`, `bottomsheet.ts`): `data-keyboard="open"` on the
  root while a field is focused over a keyboard; the sheet stands on the keyboard, the
  focused field and its form's submit button are scrolled into the visible part of their
  panel, and the dialogs and pages keep their content above the keyboard (`--kb-cover`) while their
  ground goes down to the end of the screen, behind it: iOS lets the page show around and under its
  keyboard, and the map is never what shows. Checked in WebKit
  at a phone's size by `web/bench/smoke-keyboard.mjs` (the viewport shrunk, and
  `visualViewport` alone shrunk as on iOS); the real keyboard only on an iPhone.
- **The page back in its place** (`keyboard.ts` `adrift`): the page never scrolls, yet iOS may
  leave it shifted once a keyboard has gone, black where it was. At the end of every typing, when a
  window closes and on coming back to the tab (`focusout`, `click`, `visibilitychange`, `pageshow`,
  the visual viewport's size; then again 350 ms and 1 s later), the document's top and
  `visualViewport.offsetTop` are read, not `scrollY` alone, and the page put back. Never under
  someone typing: a focused field over a keyboard moves nothing, and one scrolled up to show it is
  left; pushed down with no keyboard, it is put back. `?debug=1` says `page top`, `offsetTop` and
  each time it was put back. That these readings see iOS's shift is proven on no iPhone.
- **Stickers** (`go/stickers.ts`, drawn from `stickers.ts`): the map's pictograms are
  several-colour images, not signed distance fields, one per state chosen by `icon-image`
  (`layers.ts` stickerImage): `-full`, `-dim` for the others while one camera is in focus,
  `-gone` for a camera verified gone; the views draw the same shapes as inline SVG
  (`stickerSvg`, colours from `theme/go/map.css`). A change of mode draws them again; the map
  as it was stays whole over the new one until that one is drawn (`modeswap.ts`).

### 1.3 Surveillance Go: tokens and kit


The theme of the design « Surveillance Go » (2026-12-17), the map page's.

- **One entry**, `web/src/theme/go/go.css`: `tokens.css`, `fonts.css`, `base.css`,
  `kit.css`, in that order; each screen adds its own rules after them.
- **Tokens** (`tokens.css`), light on `:root[data-ui="go"]`, dark on
  `:root[data-ui="go"][data-mode="dark"]`, as punk's. Eleven colours: `--bg`, `--surface`,
  `--tile`, `--field`, `--line`, `--text`, `--text-2`, `--text-3` (never a text to read),
  `--action` (what clicks), `--on-action`, `--cam` (what counts); then one token per other
  dark | light pair the boards use (rules, tints, veils, the drawn map's green ramp
  `--map-ramp-1…5`); and `--field-edge`, the edge of a field and of the window one types in, the
  boards' dark literal in both modes. No colour is written elsewhere. Families `--font-text` (JetBrains Mono),
  `--font-display` (VT323), `--font-svg`; seven sizes, nothing between: `--size-title` 56,
  `--size-name` 40, `--size-section` 26, `--size-control` 20, `--size-label` 15 (VT323),
  `--size-text` 13, `--size-small` 12 px (JetBrains Mono); measures `--bar-h` (40 px, 48 on a
  phone), `--panel-w` (500 px, 46 % of a window narrower than 1087 px, 384 at least), `--button-h` (40 px, 44 on a phone), `--touch-min` 44 px.
- **Fonts** (`fonts.css`), self-hosted (`theme/fonts/`, cut by `web/scripts/fonts.sh`):
  JetBrains Mono 400 and 700, VT323 with `size-adjust: 125%`, and « VT323 SVG », the same
  file without it, for SVG `<text>`. ↻ ⋯ ○ are in neither font (the system's face draws them).
- **`:where(.go)`**: every selector of `base.css` and `kit.css` starts with `:where(.go)`
  (no specificity added), so that no rule touches a screen outside an element of class
  `go`. A screen's root class (`.v3`, `.x3`) is matched inside `.go` or on the same element.
  The phone's overrides sit in the site's phone query (`layout.ts` PHONE_QUERY) as `.go X`,
  one class more than `X`, as the boards' `.tel9 X`.
- **The kit** holds a rule only when the boards write it the same way wherever it shows,
  desktop and phone (or the same on desktop with one same phone override), in two groups of
  screens at least. What they write differently (the root `.v3`, `.bk`, `.x`, `.ib`,
  `.brand`, `.seg button`, `details.i`…) each screen carries, scoped to its view.
- `web/tests/theme-go.test.ts`: the entry's imports, every variable read defined (colours in
  light and dark), text 4.5:1 on the four grounds in both modes, no colour literal in
  `base.css` and `kit.css`, the `:where(.go)` prefix, the faces; in every Go sheet, every animation
  stopped under reduced motion, one edge for every field, a tab's count at 4.5:1.

### 1.4 Surveillance Go: the shell, the router, the registry

- **The shell** (`go/shell.ts`, `shell.html` rendered by `go/dc.ts`, `shell.css`; root
  `#go.go.v3`, hooks `data-go="shell.*"`): the top bar `.osd3` (the blinking logo, hung from the
  bar's top with its ball on the name's line, one drawing per bar height, `go/brand.ts`; the
  name, « chercher », « filtres », « ? » which opens the welcome, the register's door when
  the site has the index, the mode, the account), the map's controls `.mctl` (+, −; none on a phone, which pinches), `.madd` (« me localiser », « + ajouter »), the attribution `.attr` (the build's day,
  IGN, Protomaps, OpenStreetMap ODbL, « pages légales → », « hors ligne »; one line, what does not fit behind
  its « i »), the legend's frame `.feed.legb`
  (its title, the Standard / Prudent switch, its body a slot for the screen; a « légende »
  button that unfolds it where a panel leaves it no room, `data-fold`; none on a phone, below), the vignette
  `.map-vignette`, and `.mlost` (`shell.map-lost`): some of the map's tiles do not come, asked
  for again by themselves and with « réessayer » (`tilewatch.ts`; without network, map.md 1.11; the small files it draws from too, map.md). Its hosts: the 500 px panel `aside.pan` (on a phone the sheet,
  `bottomsheet.ts`'s gestures under the bar), `side`, `window`, `page` (under the bar, the
  rest inert), `modal` (`.o3dim`, its veil starting under the bar, which stays as lit as on the
  boards; focus kept inside and given back, the rest inert); Escape
  and ✕ close the top one. Closed with no control to give the focus back to (the first visit's
  welcome, a link), it goes to the bar itself, without a ring. The bar's « filtres · n » says the
  active filters; « filtres » and « chercher » are filled while their screen is open. « me localiser » refused: the button says « position
  refusée », and a box in `.mlost`'s frame why and what to do (`locate.ts` explain).
- **On a phone** (2026-12-31) the bar is the same over the map and over every page: the logo and
  the name (15 px under 340 px wide), then three buttons of 44 px, « légende et filtres » (an icon,
  the number of filters set on it), « mon compte » and « ⋯ ». The open screen's button is
  underlined in the action's colour. « ⋯ » holds « chercher », « le projet », « hors ligne »
  (map.md 1.11), two switches, « mode léger » and « thème sombre », which leave the menu open, and
  « pages légales ». « filtres » pressed over a page closes it and opens the map's filters. The
  legend and the Standard / Prudent choice are at the head of the filters, in the colours of the view
  on screen (France, a commune, the street, the light mode): the map has no « légende » button. At
  the bottom one row, « + ajouter » at the left and « me localiser » at the right, at the same place
  whatever is said above. Over a sheet or a page what waits to be sent is a line under the bar, not
  a box over the content. Checked by journey 22.
- **The router** (`go/router.ts`): query parameters only, each screen one step of the history
  (`history.state.go`), none for the address she is at already (a tap on the open camera); a deep
  link mounts its screen at start. **Two ways back.** The browser's Back gives the screen before and
  the map's place there. ✕, Escape and a tap beside never move the map, not by a pixel, even in
  flight: it stops there, and no step is added to the history:
  - on a camera, a commune, a département: everything is closed, however many were opened one from
    another. The bare map takes the closed screen's own step: Back then gives the screen before it,
    at its place, never the one just closed;
  - on what covers one of those (the filters, an add, a dialog, a page): what it covered comes back,
    unframed, its step taking the map's present place. An add under the filters comes back whole.

  At the address she came by, ✕ leaves the bare map, or the screen's parent. A step left
  while the map flew to its subject, by Back, ✕ or a reload, is framed again when it is given back
  (`go.loose`, taken off once the map has come: `router.settled`), and so is one without a place. A
  link (pasted, shared, opened in a tab) frames its subject, even with a place at its end; the page
  loaded again, or come back to from another site, gives the view she had (`url.ts` resumed: the
  step has a state of ours). The address says where the map is as soon as it is at rest, stopped by
  ✕ too. A screen knows how it comes up:
  `ctx.arrival`, « opened », « back », « closed »; only the first moves the map. A screen's parameters are cleared when another screen opens; every other
  parameter (`est`, `qui`, `forme`, `f`, `op`, `mode`…) stays. A link pressed with ⌘, ctrl or maj
  is the browser's (`go/dc.ts` elsewhere), and opens there what a click opens here: the
  breadcrumb's steps, the logo and « pages légales » take their address from the router as the
  mouse, a finger or the keyboard comes on them, with the filters and the map's place. While the register holds the address (`url.ts`
  aside) the router writes the map's aside; a `/registre` path is the register's. A link that
  changes only the end of the address (`#zoom/lat/lng`), followed in the page, moves the map, and
  Back over it brings the map back; no other step moves it (`url.ts` onArrival). Safari refuses
  more than 100 writes of the address in 10 s, by an exception: the map's place is written at most
  every 400 ms, the last always; a refused write is kept and made later, the page reading it
  meanwhile, and nothing after it is cut short.
- **The registry** (`go/views.ts` ROUTES, read it for the list): one route per line, in
  precedence order, each loading its module lazily and naming its host. The screens by
  address: `?compte=connexion|motdepasse`, `?page=`, `?accueil`, `?projet`, `?q=`,
  `?classement`, `?profil=`, `?compte` (with `droits`, `reglages`, `badges`, `noms`),
  `?ajouter`, `?filtres`, `?cam=` (`onglet`), `?insee=`, `?dep=`. A route without a module
  opens nothing (`compte=noms`). A screen exports `mount(host, params, ctx)` →
  `{ update?, unmount }`; `ctx.live` is the map's living layer (map.md 1.7): `refresh()` after
  a send, an undo or a « Rétablir », `cameraFeature(id)` (the camera as drawn: the living
  layer's, the tiles', or from `GET /api/camera`; null when removed), `liveState(id)`,
  `on(listener)`. `go/legacy/` holds the seam that mounted the old screens in their punk skin
  (no route uses it any more). Tests: `web/tests/go-router.test.ts`; benches
  `smoke-shell.mjs`, `smoke-zoom.mjs` (every route of the registry on a phone).

### 1.5 Without network

`/sw.js` (`web/sw/sw.js`, filled at build time by `web/scripts/offline-shell.mjs`) opens the site
when nothing answers. It is a program that **stays installed in people's browsers**, so it does as
little as it can, without a library:

- **who has it**: a browser that keeps a commune (map.md 1.11), and no other; the last « retirer »
  takes it away (`offline/program.ts`); a commune is said kept only once it is registered and
  active; a visit with network puts it back where it is gone and a commune is still kept, never while
  it is stopped. Put back under the page that took it away, it is written to the disk twice: Safari
  erases the second with the first;
- **what it holds**: the shell alone (the map's page, its code, styles, fonts, icons), each file
  checked against its SHA-256 before it is kept, the page last. Never an error, a part, a redirect,
  a cut answer, a page of another build or of a network that asks to sign in;
- **what it never touches**: `/api/*`, `/revue*`, `/registre*`, the tiles, the data. Those requests go
  past it, and so does any request but a plain GET;
- **a new version at the next visit**: the page is asked of the network first, every time. The kept
  one answers when the network fails or says nothing for 4 s; the mute request is then let go, or it
  would hold the next visit's. `sw.js` is served `no-cache` and registered past the browser's cache.
  A new shell serves once whole; the one before leaves when no page needs it, three at most. A page
  open during a deploy goes on with its own files.

**Emergency stop**: `deploy/offline.sh stop` puts `web/sw/off.js` at `/sw.js` in one command,
without a build nor a deploy, once the server has checked that it came whole. At its next visit with
network a browser empties the shell and the communes it kept and removes the program; what waits to
be sent and the settings are not opened. The page does the same on its side when it reads that very
version (its line `self.stopped = true;`): a file missing, or the page of a portal or of a site in
repair, erases nothing. `deploy/offline.sh start` gives it back, `status` says which is served; a
deploy changes nothing to it.

Benches `smoke-horsligne.mjs` (a server really cut, mute for 20 s, deployed over, stopped, in
browser profiles kept on the disk); tests `tests/offline-worker.test.ts`, `tests/test_deploy.py`.

### 1.6 Addresses, written pages and sharing

- **An address of its own** (`go/paths.ts`): a commune `/commune/villeurbanne-69266`, a département
  `/departement/rhone-69`, a camera `/camera/<id>`, and `/projet`, `/vos-donnees`,
  `/mentions-legales`, `/conditions`, `/sources`. The code decides; the name before it is put right in
  the bar once it is read. Behind it the router reads the same parameters as ever (`url.ts` turns one
  form into the other), so `?insee=`, `?dep=`, `?cam=`, `?page=` and `?projet` open the same screens,
  alone or with the filters, which stay in the query. `sw/sw.js` answers these addresses with the kept
  page when there is no network.
- **What is served there** (`pipeline/lacarte_pages/`, run by each deploy after the site's build):
  the map's page with the place's title, description, canonical address, picture and place in the site
  (`application/ld+json`, data that no browser runs), and its text in `<main id="texte">`. A page per
  département and per commune of five cameras or more; under that the map's page, whose canonical
  address is the welcome's; a code of nothing, 404. `sitemap.xml` and `robots.txt` go with them. An
  operator that reads as a person's name is written nowhere. The figures are the panels' own, the
  streets those that most cameras film in the cautious estimate, the share's own.
- **The text and the map** (`go/texte.ts`, `texte.css`, `public/carte-chargement.js`): the text is
  read at once in place of « Chargement »; when the map is there it leaves the screen, and stays for
  a screen reader as long as the address is its own. Without scripts it reads whole, with its links.
- **A camera's page and picture** (`api/camera_page.py`, `/camera/<id>` and
  `/camera/<id>/image.png`): written by the API from what the sheet says to a stranger; « ajoutée
  par » only when she signs; the reach of the standard estimate, none where the sheet says none. Off
  the map 410, unknown 404. No engine lists it. Two are worked on at a time, a few wait, the
  others get 503 and « come back »; the pictures are kept in memory. That 503, and the server's
  while the API starts again, hold the map's page all the same: its sheet asks again.
- **« Partager »** (`go/share.ts`), at the left of ✕ on a camera, a commune and a département: the
  phone's own menu, elsewhere the link copied and « lien copié ». The link is the canonical address:
  no filter, no tab, no place of the map.

Tests `test_pages.py`, `test_camera_page.py`, `go-paths.test.ts`, `loading.test.ts`; journey 24
(`web/bench/parcours/p24-address.mjs`); the policy with these pages, `smoke-policy.mjs`.

## Deviations from the mockup (« Écarts à la maquette »)

### Sharing pictures (boards 2.34, 2.35)

| Board | Code | Reason |
|---|---|---|
| 2.34: a commune in part, two pills on it | the commune framed whole, without the pills | data that does not fit: an outline of any shape and size in one frame |
| 2.34: every street in grey | the largest cities without their smallest unfilmed streets | data that does not fit: 60 KB a picture |
| 2.35: the buildings round the camera | none | `draw.camera` reads the streets alone; the field's outline shows where walls stop it |

### All screens

| Mockup | Code | Reason |
|---|---|---|
| Fonts loaded from a font service | self-hosted (`theme/fonts/`: JetBrains Mono, VT323, and Archivo and Special Elite for the register's frame) | CLAUDE.md (no third-party runtime service) |
| Surveillance Go: → ↔ ↗ ▾ ▸ ✕ and the box characters drawn by the system's face (the boards' JetBrains Mono lacks them), ‹ › − by JetBrains Mono (their VT323 lacks them) | JetBrains Mono's own glyphs, VT323's own ‹ › − | the boards' embedded fonts are cut to a smaller set than the characters they show; the fonts are cut to every character the boards show (`web/scripts/fonts.sh`) |
| Surveillance Go: « 3D » in the map's controls, alone on a phone (G-Fiche, G-Fiche-tel) | absent, the map always flat (`go/flat.ts`); it turns, the compass of board 2.30 in the controls (alone on a phone) while it does | DECISIONS 2026-12-26: raised, the buildings hid the fields |
| « filtres » over a page (G-Menu-tel draws it over the map alone) | the page closes, then the filters open: two steps of the history | Back from the filters gives the bare map, not a page under them |
| What waits to be sent, over a sheet or a page on a phone (no board) | a line under the bar, 44 px | a box over the content hid the first line of the sheet |
| Surveillance Go: the credit hidden on a phone (G-Commune-tel, .tel9 .attr) | one line at the bottom, or on the sheet: « © les contributeurs d’OpenStreetMap, ODbL » and an « i » that says the day, IGN, Protomaps and « pages légales » | ODbL: the OpenStreetMap credit stays visible (DECISIONS 2026-12-18) |
| Surveillance Go, the legend beside a panel (the boards are 1440 px wide) | a « légende [+] » button that unfolds the same box when the panel leaves less than 720 px to the map | the box would cover what the panel speaks of; [+] / [−] are V-Projet's |
| No board for a refused position (the button's words alone, for four seconds) | why and what to do, in the same frame, until closed | « position indisponible » said neither who refused nor how to change it |
| No board for a map that does not come (it stayed white without a word) | one sentence (without its reason on a half sheet) and « réessayer », which says « … » then « Toujours pas de réponse » in the legend's frame (`.feed`, its corners, a `.bk`), under the bar | a failure is said, with a way on; the kit's vocabulary |
| Surveillance Go, the map's credit on one line, cut by the panel (G-Commune, 1440 px) | one line, never cut: where it does not fit, the sources, then the day, then the legal link go behind the « i » | the notices must be readable (ODbL, Licence Ouverte), and two or three lines cover the map |
| Surveillance Go, the credit's « pages légales → » by its colour alone (.attr a) | underlined | a link in a line of text told by more than its colour (WCAG 1.4.1), as the history's |
| Surveillance Go, the legend's box and the credit let the map through (`--veil`) | on the ground, opaque (`--bg`) | the hatching and the place names read through the classes' squares and words |
| Surveillance Go, the breadcrumb of a panel whole (G-Commune-tel, G-Fiche-tel) | on a phone, too long for its line, it is cut from the middle, the longest step first, at a letter (`crumbfit.ts`), « carte » (the camera's sheet has none there, as its board: the département gives way with the others) and the last step whole as long as they fit (beside « partager », a name of 16 letters at 390 px); each link 44 px to touch without taking the room | one line before the ✕; the panel's title says the place whole |
| No board between a phone and 1440 px | beside a panel, from 601 to 760 px wide, the folded legend stands over « + ajouter » and « me localiser », not beside them | the strip of map left is 217 px: one covered the other |
| Surveillance Go, a tab's count at 0.7 opacity (« historique · 1 ») | 0.9 | at 0.7 it read at 3.3 to 4.2:1, under the 4.5:1 its size needs (WCAG 1.4.3) |
| Surveillance Go, the panel 500 px wide (boards drawn at 1440 px) | `--panel-w`: 46 % of the window between 384 and 500 px; under 440 px the filters' seven shapes take two rows | at 768 px it left 268 px of map, the legend over « + ajouter » |
