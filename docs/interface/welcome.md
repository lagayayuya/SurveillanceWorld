# Welcome, loading and the legal pages

The welcome, « Chargement », « le projet », the legal pages, and what the site says of itself.

## In force

### The welcome and « Chargement » of Surveillance Go (2026-12-18)

- The welcome is the `accueil` route (`?accueil`) in the shell's modal host (`src/go/accueil/`):
  shown once per device (`lacarte.welcome`), not over a return from OpenStreetMap; its search
  goes to `?q=`, « autour de moi » to the shell's locate, « + ajouter une caméra » to the add,
  « créer un compte » to `?compte=connexion`, « kesako ? » to `?projet`; it is the first
  visit's only (the visit kept on the device, `visit.ts`, `lacarte.welcome`; storage refused, it
  shows at each visit), never over a return from OpenStreetMap (`?osm=`) nor over the account's own
  address (`?compte=`), and any time at `?accueil`. The add and the account are absent while
  contributions are closed or the API does not answer (the map withdraws its own add then), the
  account while signed in. « + ajouter une caméra » presses the map's own (`go/addbutton.ts`): signed
  out it opens the sign-in; over the country, where it says « zoomez pour ajouter », the focus
  goes to it. Counted once shown
  (`hit.ts`, `{"event":"welcome"}`). Hooks `data-go="accueil.*"`; benches `smoke-welcome.mjs`,
  `smoke-launch.mjs`.
- « Chargement »: one component (index.html's template, `public/carte-chargement.js`,
  `go/chargement/chargement.css`, `web/src/loading.ts`): the logo hung under the bar, « CHARGEMENT »
  swept letter by letter, the line « de la carte » or « de votre compte » under it; the first load
  (over the page until the map's first display; the page is blank until the scripts have run,
  measured by `bench/loading-timeline.mjs`) and the sign-in window's wait on a return from
  OpenStreetMap. `role="status"`. Benches `smoke-loading.mjs`, `shots-loading.mjs`.
- The map's data not read (`tiles/meta.json`, `loading.ts` failFirstLoad): the site's bar and its
  logo, « pas de réponse », one sentence, « réessayer », which asks for the file again and loads
  the page once it comes (by itself when the connection is back). Bench `smoke-welcome.mjs`.
- « le projet » is the `projet` route (`?projet`, the bar's « (?) », the welcome's « kesako ? ») in
  the shell's page host (`src/go/projet/`): the boards' texts as written (`go.projet.*`, their
  underlined words between brackets, `go/projet/text.ts`), the points of an add and of a detail
  from the game's rules, the contact link the build's address (the bare word without one). On a
  phone sections 02–04 and the three questions fold, each title a button with `aria-expanded`
  (its whole 56 px row the target), section 01 open. « Le code public → » and « licence ODbL »
  open « Sources et licences »; the three others their legal page. Its drawings are pictograms, each
  told from its card by 3:1 at least in both modes (`web/tests/projet-drawings.test.ts`). No word of
  the site's catalogue speaks of the index in a build without it (`web/scripts/index-keys.ts`, read
  by `web/tests/index-words.test.ts`).
- The legal pages are the `legal` route (`?page=<slug>`) in the shell's page host
  (`src/go/pages/legal.ts`): no board, « le projet »'s vocabulary (breadcrumb, title, the four
  pages' links, each section a frame). Their texts and conditions stay `legal/pages.ts`'s;
  `legal/index.ts` keeps the links other screens use and sends every `?page=` link to the router.
  « Sources et licences » ends with the coats of arms: five fixed sentences, a sixth on Armorial de
  France only while some of its drawings are on the site, a search field and the count, then one row
  per file (« {commune} ({dép}) — {file} — {author} — {licence} ↗ — page Commons ↗ — image
  modifiée », « {name} (département) » for a département, the author only below CC 4.0;
  « {commune} ({dép}) — Armorial de France ↗ — dessin réduit et pixellisé, usage non commercial » for
  that source's), read once the page is shown from `/data/blasons/attributions.json`, a hundred at a
  time (« afficher la suite »); a sentence says when they did not come. The search keeps the rows
  holding every word, whatever the accents, ligatures and dashes (place, file, author, licence, code).

### What the site says of itself, and the legal pages (the launch lot, 2026-10-13)

- **`GET /api/config`** (`web/src/config.ts`, `loadConfig`, `parseConfig`), asked once as the page
  starts: `contributions` open or not, `signups` open or not, `publish` offered or not, `sync` (the
  OpenStreetMap synchronisation's setting), `publisher` (the publisher's identity, shown when set).
  Offline, a failure, a malformed answer or more than 2.5 s: contributions open, no publishing, no
  publisher (the API's own refusals stay the guard). A change of the server's setting is followed at
  the next page load, without a rebuild. `?debug=1` shows what the page read.
- **Contributions closed** (`contributions: false`): the welcome offers no add and no account
  (`accueil.ts`), the camera's sheet has no queue and so no « toujours là ? » nor « modifier »
  (`CameraMap.queue()` is null), the legal pages leave out the parts that speak of accounts and say
  that the device keeps display settings only (`legal/pages.ts`, the `open` and `closed` conditions).
- **Publishing offered or hidden**: the settings' « publier sur OSM » row shows only when `sync` is on
  and GET /api/osm/sync says `offered` (accounts.md).
- **The legal pages** (`?page=<slug>`, `go/pages/legal.ts`, texts in `legal/pages.ts`, strings
  `legal.*`): « Mentions légales », « Vos données », « Conditions d'utilisation et de
  contribution », « Sources et licences » (`mentions-legales`, `confidentialite`, `conditions`,
  `sources`), indexable text. A section shows only when its condition holds: contributions open or
  closed, the publisher given (`publisher`), publishing offered (`publish`), a build with the index
  (`index`); the contact address comes from `VITE_CONTACT_EMAIL` (a `mailto:` link), never the
  repository. « Sources et licences » names the basemap's sources and licences, read from Protomaps'
  own files, and the coats of arms' credits (above); `legal.test.ts` holds the texts.
  « Vos données » (2026-12-31, board G-Donnees-tel) says the whole in five short sections, then
  « tout le détail », folded, one title per subject. What concerns the team alone is told on /revue,
  « réglages » (« ce que le site garde de l’équipe »). A counter added to the site's statistics
  (`rules/stats.yaml`) is named there: `tests/test_stats.py` reads both. Benches
  `smoke-launch.mjs`, `shots-legal.mjs`.
- **« exporter ↓ »** (the settings, `GET /api/me/export` fetched as bytes and saved by the browser)
  and account deletion: accounts.md; benches `smoke-export.mjs`, `smoke-delete.mjs`.

## Deviations from the mockup (« Écarts à la maquette »)

### Welcome (V-Accueil)

Boards V-Accueil (1440 × 900) and V-Accueil-tel (390 × 844), light and dark, ported as drawn
(`src/go/accueil/`).

| Mockup | Code | Reason |
|---|---|---|
| The count « 76 987 » | the cameras' count of the build's tables (`go/data.ts`), « non lu » without them | sample data on the boards is never text (the common brief) |
| On a phone, the field's placeholder centred on two lines, about 14 px | one line at 16 px, cut with an ellipsis | phone inputs at 16 px at least (no zoom on focus); an input's placeholder cannot wrap |
| « la carte → » on the cameras' frame only under the mouse | always | the frame is a link that nothing told, and a finger has no hover; on a wide screen its hidden line left 30 px empty |
| The old welcome's credit line | none | the boards draw no credit; no person's name in the product |
| The bare map's legend: five classes drawn (V-Accueil) | six classes | the sixth is « 0 » (no street filmed), a real class of the data |
| The bare map's legend: the board's last sentence (« Sur cette maquette… ») | not taken | it speaks of the mockup, not of the site |

### Loading (G-Chargement)

Boards G-Chargement (1440 × 900) and G-Chargement-tel (390 × 844), light and dark; one SVG laid
out by `public/carte-chargement.js` from the boards' measures (held by `tests/loading.test.ts`).

| Mockup | Code | Reason |
|---|---|---|
| VT323 from the first frame | VT323 once the device has it (`lacarte.fonts`); a first visit on the system's monospace, each letter and the line held to VT323's cells | the screen shows before any script of the page has run; the face is fetched once the map is drawn, not to compete with the first tiles (theme/fonts.ts) |
| One screen size per board | laid out for the screen it covers (the word's size bounded by the width and the height, the baseline at the boards' share of the height); in the account's sheet (a return from OpenStreetMap) the phone's layout without its bar, « de votre compte » | the author's request of 2026-10-12, point 1 (one component for both uses) |

### The project (V-Projet-carte)

| Mockup | Code | Reason |
|---|---|---|
| The dark and light boards differ in four sentences of 02–03 (« rues filmées », the add's and the detail's lines) and the light ones add « le code ↗ · nous écrire » under the title | the dark boards' sentences in both modes, no « le code ↗ · nous écrire » | one catalogue for both modes; the light sentence names a town (sample data on the boards is never text, the common brief); the owner chooses afterwards |
| The signature at the end of section 01 | none | no person's name or handle in the product or the repository (CLAUDE.md); the owner decides |
| The palest range (« détecter ») in the light mode, its colour alone | the same colour within the first range's edge | 2:1 alone on the card, 3:1 needed (WCAG 1.4.11) |
| « La France »: a map of the departments coloured by count | the map's five ramp swatches (the kit's `.sw`) | no department outlines nor counts are served to the page; sample data on the boards is never drawn as data |
| « 21 % » over the gauge; « 6 m · 12 m · 56 m » beside the ranges | the gauge and the ranges without figures, as pictograms | no national share of filmed streets nor a camera's ranges are served to the page; figures never hard-coded |
| « +100 » for an add (dark board) | « +20 », an empty line's points from the game's rules (`rules.json`), as the light board; the detail's « +5 » a surveyed line's | figures from the rules, never written in the catalogue |
| « Le code public → », « licence ODbL » | links to « Sources et licences » (`?page=sources`), which names the code's and the data's licences | the code's public address names a person's account; the → of the board is an inside destination |
| « mail » always a link | a link to the build's contact address, the bare word in a build without one | the address comes from the deploy (`VITE_CONTACT_EMAIL`), never the repository |

### Legal pages, « introuvable », the first load's failure, the icons (lot E, no board)

G-Donnees-tel draws « Vos données »; no board draws the others: « le projet »'s vocabulary
(V-Projet-carte), tokens only.

| Mockup | Code | Reason |
|---|---|---|
| G-Donnees-tel: a phone's board, no wide one | the same sections in one column on a wide screen | a text to read, not a table |
| — (no board for the three other legal pages) | « le projet »'s breadcrumb, title and section frames; the four pages' links under the title | meet a rule with the mockup's own vocabulary before inventing a component (CLAUDE.md) |
| — | the coats of arms' credits searched (the search panel's « > » field), a hundred at a time, « afficher la suite » | several thousand rows in one page would be slow on a phone, and unreadable without a search |
| — (no board for not found) | « introuvable »: one sentence per kind, « la carte → » | the brief: one screen, one sentence each, a way back to the map |
| — | a screen whose code did not come (`missing.ts`, kind `offline`): « pas de réponse », « réessayer » (the lost files asked for again; the page loaded again only once they answer) | a tap that did nothing, for as long as the page lived; without a network a reload would lose the page |
| — | the first load's failure: the site's bar, then « introuvable »'s page (« pas de réponse », a framed sentence, « réessayer ») | without the map's data nothing else can be built; a sentence alone on an empty page did not look like the site |
| G-Logo's images (white or black ground) | the logo's SVG on nothing (2026-12-22); the favicons, Apple icon, 192 / 512 and `og.jpg` drawn from them by `web/scripts/icons.mjs`; `og.jpg` adds the name in VT323 | the share image needs the name; the old SVG favicon (logo L3) goes |
