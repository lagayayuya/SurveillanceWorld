# State catalogue

What the web interface shows today and every state its code can be in, each with the data
that produces it on the CI extract and the name of its capture. The redesign lots keep it
up to date: a change that adds, alters or removes a state updates its row here and its
entry in `web/bench/states/catalogue.mjs` in the same commit.

The states of the screens redrawn by Surveillance Go (the shell, the new sheets, the
search, the account, the add and edit screens) are cut from this version: the rows below are
those of the catalogue that predate them, and seven catalogue states (`map-legend-*`,
`filters-mine`, `filters-remain*`, `filters-kind-pressed`) have no row yet.

Captures: `node bench/shots-states.mjs --out DIR` (from `web/`, after `npm run build` on
the CI extract built with `tests/fixtures/contrib-ci.jsonl`; DIR, required, outside the
repository or in a folder git ignores) writes, for every row whose Capture cell holds its
own name, `<state>-<clair|sombre>-<phone|desktop>.png` (four files, two when the cell
names one kind of screen), and an `index.md`; `--only PREFIX`, `--device`, `--mode`,
`--list`; `--cnil` when the build served
(`LACARTE_DIST`) was made with `VITE_CNIL_SIGNAL=true`, as the preview's is: the rows
marked « (`--cnil`) » are captured only then, every other one as the preview shows it, and
whether the build shows the CNIL box is checked against the option before any capture (it
fails, exit 1, when they disagree, or when the camera it opens has lost the signal in the
tiles). Before anything runs, `--list` included, it fails (exit 1) when this catalogue and
its registry (`web/bench/states/catalogue.mjs`) disagree (a captured row without its entry
or the reverse, other screens) or when the counts below are no longer
those of the rows. After the captures it fails (exit 1) when a capture fails, when a file
the run's options ask for is missing, or when the folder holds a file no row of this
catalogue names whatever the options (a short run into the folder of a full one passes). A
browser, the API or its database killed by another process mid-way is started again and
the capture tried once more. It needs the ports 4460, 4461 and 8799, on 127.0.0.1 only,
and refuses to start (exit 2) when one is taken; Ctrl-C, SIGTERM, SIGHUP or an uncaught
error stop its browsers, servers and database and remove its temporary folder before it
exits (128 + the signal's number, or 1); a second signal meanwhile kills the servers and
stops the database at once. A full run on the CI extract wrote 682 files (`sheet-cnil` was
not captured yet) in 48 min (2026-10-06, on the author's Mac with the local gate running
beside it).

One table per screen; in each, the improvised states (Mockup cell holding **IMPROVISED**)
come first, then those the mockup draws, the unreachable ones last within each group.

### Counts

| Screen | States | Improvised | Reachable | Captured | Files | Not reachable |
|---|---|---|---|---|---|---|
| Map | 39 | 27 | 38 | 36 | 128 | 1 |
| Filters and legend | 13 | 9 | 13 | 13 | 48 | 0 |
| Camera sheet | 51 | 35 | 41 | 40 | 144 | 10 |
| Proposals in the camera sheet | 18 | 18 | 18 | 17 | 68 | 0 |
| A pending add's sheet | 7 | 7 | 7 | 7 | 28 | 0 |
| Commune, arrondissement, département | 16 | 7 | 13 | 9 | 34 | 3 |
| Participation: « Toujours là ? » | 6 | 5 | 6 | 6 | 24 | 0 |
| Participation: « Déplacer » | 2 | 2 | 2 | 2 | 8 | 0 |
| Participation: « Modifier » | 24 | 11 | 24 | 24 | 96 | 0 |
| Participation: « ＋ Ajouter » | 2 | 2 | 2 | 2 | 8 | 0 |
| « Vos contributions » and the send queue | 8 | 8 | 8 | 8 | 32 | 0 |
| Account (lot « comptes ») | 2 | 1 | 2 | 2 | 8 | 0 |
| /revue | 24 | 16 | 24 | 20 | 80 | 0 |
| Errors | 7 | 7 | 7 | 7 | 28 | 0 |
| « Mes caméras » (lot U) | 3 | 2 | 3 | 3 | 12 | 0 |
| Welcome (V-Accueil) | 2 | 0 | 2 | 1 | 4 | 0 |
| The register (lots R0 and R1a) | 22 | 19 | 21 | 0 | 0 | 1 |
| The register (lot R1b) | 40 | 26 | 40 | 0 | 0 | 0 |
| The register v2 (2026-10-30) | 25 | 10 | 22 | 0 | 0 | 3 |
| The register v2.3 (2026-10-31) | 9 | 0 | 7 | 0 | 0 | 2 |
| The register v2.4 (2026-10-31) | 6 | 0 | 2 | 0 | 0 | 4 |
| The register (lot R3) | 2 | 0 | 1 | 0 | 0 | 1 |
| **Total** | 328 | 212 | 303 | 197 | 750 | 25 |

`shots-states.mjs` checks this table against the rows below. The catalogue's history
(the states added lot by lot, the punk interface's, the classique's, the old account sheet's,
the leaderboard's, the old editor's) is no longer kept here: a row is a state the code can
still be in, or one the register's own screens draw.

### Improvised states against the 2026-10-06 rules

The rules improvised states must keep are those of the 2026-10-06 line « Every state the
code can produce is catalogued in docs/interface.md… ». Today these break them:

- « the month, never the day »: the day is written by every `mine-*` row (« 2026-10-05 · … », a panel of lot 3.4) and /revue (the review account only: lines, contributions,
  decisions « rev, 16/10/2026 », « reçue le … »), which DECISIONS 2026-10-13 keeps to the day for
  the person and the reviewers (the `prop-*` and `add-pending-*` rows, public, write the
  month since then);
- « never colour alone »: /revue's legend named colours (« Cercle blanc », « rouge ») until
  lot 1 « Modérer » (2026-10-16), which names the shapes drawn instead (« rond cerclé »,
  « rond plein », « contour pointillé », « zone pleine », « losange », « carré »);
- « the month, never the day », by decision: `board-sync-off` says that a « toujours là »
  leaves for OSM with the day of the passage (`check_date` is a day, 2026-10-10; the person
  is told before choosing);
- and, beside those rules, a decided proposal or add still asks for opinions
  (`prop-validated`, `add-pending-validated`).

### Columns

- **State**: the id.
- **Description**: what the screen shows in that state, read on its captures.
- **Code**: `file:line function` under `web/src/` as merged with main at d96dd7b (lines
  move: the function name holds; a function name after a line number is the function the
  line is in).
- **Mockup**: the screen of the product owner's mockup (v2, not in the repository) that
  draws the state, with what differs; **IMPROVISED** when no screen does. References: 17a
  camera sheet (desktop, light and dark), 20a filters (desktop) and 18a (phone), 16a
  stickers, 24a commune sheet (dark, desktop); older screens still in the mockup: 1a six
  views, 2b and 4b camera sheets, 3a and 4a add and correct, 8a send; 7b, the accessible
  camera sheet, for its dashed focus outline only. 9a, 11a, 12a are left aside. A row
  counts as improvised whenever its Mockup cell holds IMPROVISED, « partly … » included:
  what the mockup does not draw of it is invented.
- **Test data**: on the CI extract (`tests/fixtures/ci.osm.pbf`, contributions of
  `tests/fixtures/contrib-ci.jsonl` applied by the CI build). A link is `?query#zoom/lat/lon`.
  `who=` is the account (ana by default; rev is the review account; tess a test account;
  bob and cara contribute in the seed; dan, eve, fay and gil, outside the seed, each send
  in one state only: `verify-sent`, `move-sent`, `add-sent`, `add-pending-sent`).
  **seed** is the participation data (`web/bench/states/seed.mjs`): *empty*, or *full*:
  ana's move of n1925222793 (m1); ana's move of n1925222796 with bob agreeing and cara not
  (m2); bob's « introuvable » on n1988182438; cara's move of n1925180682, validated; ana's
  move and bob's « introuvable » on n2001233184; bob's move of n1879237395, rejected; cara's
  « introuvable » on n1945922096, withdrawn; adds by ana (c5eed0a010000, pending), bob
  (c5eed0a020000, on site) and cara (c5eed0a030000, validated); answers: direction 120 on
  n5442645358, « Commerce » and « Je ne sais pas » on n9622344410, height on n13610509865;
  tess's « Elle est là » on n1879237460; then the fixture's history posted with its own ids
  where they are uuids (a1, b1, b2, c1, c2, d1, d2, 91, e1, add00003), validated and settled
  with the CI build's outcome as a deploy does (applied, superseded, two conflicts).
  **offline**: the browser goes offline once the page is in. **route**: the server's answer
  is simulated by the script. **fake send**: the script answers the contribution POSTs
  itself, nothing is stored. **geo**: the position the browser gives. **fx.camera**: the
  first outdoor camera 3 – 30 m from a facade (`tests/apiserver.py`: n10181637847), with
  fx.target 2 m off that facade and fx.inside 2 m inside it.
- **Capture**: the state's own name when the script captures it, as
  `<id>-<clair|sombre>-<phone|desktop>.png`; « (phone) » or « (desktop) » when the state
  exists on that kind of screen only, or is captured there only (two files: a press, which
  a phone's touch cannot hold, the cell saying so); « (punk) » when it exists in that
  interface only; « (`--cnil`) » when it needs a preview build (`VITE_CNIL_SIGNAL=true`);
  another state's name when it is that state's screen (no capture of its own); « — » when
  it is not reachable.
- **Reachable**: yes (with the CI extract and the API), or no and what is missing.

### Map

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|
| `map-no-data` | The opening view without a position in the URL (z13 on Châtelet); outside the built region nothing but the empty basemap, and nothing says so | main.ts:95 (default centre) | IMPROVISED | `/` (Châtelet is outside the CI extract) | `map-no-data` | yes |
| `map-z7-departements` | Départements by quantile class (punk: by fixed class), hatched without camera; on CI one département (Hauts-de-Seine, cut to the extract), so two classes in the legend and nothing hatched | layers.ts:333 areaLayers (deps) | IMPROVISED (1a draws communes, streets, street: no département view) | `#7.60/48.89/2.23` | `map-z7-departements` | yes |
| `map-filtered-public` | « Caméras publiques seules » below z15 (here z13.2, the communes faded out): only the streets public cameras film, « Filtres (1) »; punk: chosen in the machine (« Publiques seules », one of its two keys below the street level), the machine closed by its ×: the ticket's link reads « Filtres et légende (1) » | filters.ts:447 render (radios), 219 apply, 401 (button); punk machine.ts:604 render | IMPROVISED (no screen shows a filtered map) | `#13.2/48.8965/2.2385`, Filtres, « Caméras publiques seules » (punk: « Filtres et légende », « Publiques seules », ×) | `map-filtered-public` | yes |
| `map-filtered-advanced` | An advanced filter at street zoom: the other cameras, their fields and streets hidden; punk: the ticket's link reads « Filtres et légende (1) » | filters.ts:269 apply, advanced.ts:114 expression | IMPROVISED | `?f=fresh_never#16.5/48.8963/2.2382` | `map-filtered-advanced` | yes |
| `map-filtered-empty` | An operator search matching nobody: no camera, field nor filmed street, the streets grey (« Non filmé »), « Filtres (1) » (punk: « Filtres et légende (1) », and under the header ticket « Les filtres cachent toutes les caméras de la vue. Tout réafficher », role status, 2026-10-09) | advanced.ts:99 operatorIds | IMPROVISED | `?op=zzz#16.5/48.8963/2.2382` | `map-filtered-empty` | yes |
| `map-filtered-empty-streets` | Punk, z14.5, the same search: no camera is loaded below z15, every filmed street of the view hidden: « Les filtres cachent toutes les rues filmées de la vue. Tout réafficher » (by the filter bits below z15, by the marks from z15 since 2026-10-17); « Tout réafficher » clears every filter, the keyboard focus to « Filtres et légende » | filters.ts hiddenWhole; machine.ts render, resetLink; theme/punk/map.css .filters-empty | IMPROVISED (DECISIONS 2026-10-09; no board) | `?f=ptz#14.5/48.8963/2.2382` (an operator search no longer hides streets below z15) | `map-filtered-empty-streets` (punk) | yes |
| `shell-menu-open` | Surveillance Go, a phone: the top bar's « ⋯ » open: the kit's frame under the bar at the right, one key per line: « chercher », « filtres », « mon compte », « le projet », « thème », « pages légales » (and « le registre » with the index); Escape or a tap elsewhere closes it, the focus back on « ⋯ » | go/shell.ts, shell.html, shell.css .go-menu | IMPROVISED (the boards draw « ⋯ », not its menu: shared.md « Écarts ») | `#16.5/48.8963/2.2382`, a tap on « ⋯ » | `shell-menu-open` (phone) | yes |
| `map-focus-labels` | Wide screen, the mouse over the focused field: every level's reach written; punk: each as 17a's yellow tag cut as an arrow on its left, ink in the typewriter face, tilted -4°, one image per text drawn when the map asks for it and again once the punk fonts are in | main.ts:336, filters.ts:285 setAllLabels; layers.ts:638 focus-labels; icons.ts:137 putTag; stickers.ts:580 tagLabel | IMPROVISED (17a writes the chosen level only, as its yellow tag) | `?cam=n1879237466#18/48.896425/2.239968`, mouse 6 m south of it | `map-focus-labels` (desktop) | yes |
| `map-focus-far` | Punk: the camera in focus, the map zoomed out below z15: its marker, its full sticker on a paper disc ringed in the field colour; « Revenir à la caméra » in the sheet | main.ts:313 markFar, 458 selectAt; layers.ts:419 focusMarkerLayers; sheet.ts:455 | IMPROVISED | sheet of n1879237466, then z13.5, the camera in the middle of the part of the map the panels leave free | `map-focus-far` (punk) | yes |
| `map-focus-far-filtered` | Punk: the same, the camera hidden by a filter: no marker, no « Revenir à la caméra » | main.ts:316, filters.ts:306 refreshFocus | IMPROVISED | `?cam=n1879237466&f=fresh_lt1#18/48.896425/2.239968`, then z13.5 as above | `map-focus-far-filtered` (punk) | yes |
| `map-proposals-street` | z15+: the pending badge (top left) on proposed cameras, a pale pictogram at each proposed position linked by a dotted line (a pending add: `map-proposal-add`); in punk 20a's yellow tape « correction en attente » across the proposed camera's sticker instead of the badge, and the ghost sticker (every ink at 0.4 over the outline) taped too, so that a ghost never looks like a dimmed camera in dark; the dotted link 3 px wide on a 7 px halo of the map's paper, above the fields (2026-10-08, « The more vivid… ») | participate/proposals.ts:78 ensure; stickers.ts:98 variantInks, 371 paintSticker, 555 tape; layers.ts:805 proposalTapeLayers, proposalLinkHalo; main.ts:288 | partly 20a (the pending mark, as yellow tape); the ghost (16a draws none), its tape (DECISIONS 2026-10-07, « The stickers as delivered are accepted… ») and the dotted link IMPROVISED | seed full, `#17.4/48.8962/2.238` | `map-proposals-street` | yes |
| `map-proposal-add` | A pending add: pale pictogram with its badge, tappable (punk: the ghost sticker with 20a's tape across it, no badge) | proposals.ts:257 draw; stickers.ts:371 paintSticker | IMPROVISED (16a draws no ghost) | seed full, `#18.6/48.8981364/2.2403746` (ana's add) | `map-proposal-add` | yes |
| `map-gone-filter` | A camera verified gone: hidden, grey with the filter « Disparue (vérifiée) »; in punk its gone sticker (grey body, no pink, crossed-out eyes) | layers.ts:170 pictoColour, 180, 200 stickerImage; filters.ts:276 | IMPROVISED (20a lists « disparue » in the drawer only; 16a has no gone sticker) | `?f=gone#18.5/48.895771/2.239842` (n1923568277, fixture d2) | `map-gone-filter` | yes |
| `map-locate-follow` | « Me localiser » on: dot and accuracy circle, the map follows, « Suivi » | locate.ts:71 tap, 137 recentre | IMPROVISED (1a, 20a draw the button at rest) | geo 48.8962, 2.2385 ±15 m; `#15/48.8963/2.2382`, the button | `map-locate-follow` | yes |
| `map-locate-free` | After a gesture on the map (a drag, a pinch, the wheel, the keyboard, a tap; lot U): the dot stays, « Recentrer » | locate.ts:82 | IMPROVISED | the same, then a drag | `map-locate-free` | yes |
| `map-locate-error` | Position refused or unavailable: « Position indisponible » on the button for 4 s | locate.ts:168 failed | IMPROVISED | no geolocation permission | `map-locate-error` | yes |
| `map-locate-waiting` | From the tap to the first position: « Localisation… » on the button, `aria-busy`, its name « Localisation en cours : toucher pour annuler » | locate.ts tap | IMPROVISED (no board: lot M, 2026-10-17) | a geolocation that never answers | not captured by the catalogue | yes |
| `map-locate-timeout` | No position 15 s after permission: « Pas de position : réessayez » for 4 s, then off | locate.ts, tracker.ts timeout | IMPROVISED (no board: lot M, 2026-10-17) | a geolocation that never answers, 15 s | not captured by the catalogue (lot M captures) | yes |
| `map-add-zoom` | Below z17 (punk: below z15, where no sticker shows) « ＋ Ajouter » greyed; a tap says « Zoomez pour ajouter » for 3 s | participate/index.ts (the add button's label and click) | IMPROVISED (1a, 20a draw it enabled) | `#16.4/48.8981364/2.2403746` (punk `#14.6/…`), a tap | `map-add-zoom` | yes |
| `map-add-zooms-in` | Punk: « ＋ Ajouter » tapped between z15 and z17: the sheet closes, the add opens (its position view) and brings the map to its zoom in one glide of 300 ms (a jump under reduced motion) | participate/index.ts (the add button's click) | IMPROVISED (DECISIONS 2026-10-09) | `#16.4/48.8981364/2.2403746`, a tap | `map-add-zooms-in` (punk) | yes |
| `map-queue-counter` | Something waits on the phone: « 1 en attente d'envoi » bottom left; in the top bar on a phone while a sheet is open, and over the account's pages; on a phone and in the bar, the short word of a sentence too long (« se reconnecter », « envoi refusé »), the sentence for a reader; without network it gives way to the « hors ligne » bar, which counts the cameras (map.md 1.11) | participate/index.ts:75-93, 270 renderCounter | IMPROVISED | n1879237466's sheet, offline, « introuvable » confirmed, Escape | `map-queue-counter` | yes |
| `map-debug` | `?debug=1`: the band (camera, sheet box, viewport, queue, position, events) | debug.ts, main.ts:781 | IMPROVISED (developer tool) | `?cam=n1879237466&debug=1#18/48.896425/2.239968` | `map-debug` | yes |
| `map-landscape` | A phone held in landscape: the sheet at its tallest is 60 % of the height | bottomsheet.ts:39 max | IMPROVISED | iPhone 14 in landscape (750 × 340), `sheet-full` | `map-landscape` (phone, held in landscape) | yes |
| `button-estimate-press` | Punk, wide screen: the mouse button held on « Prudent »: it sinks 3 px down and right, its hover's ×1.06 and 8° kept, nothing selected until the button is released | theme/punk/buttons.css:136 (press) | IMPROVISED (17a draws no press; the 3 px sink is the mockup's press() of 20a's filter keys) | `#16.5/48.8963/2.2382`, the mouse held on « Prudent » | `button-estimate-press` (desktop) (punk); phone: not captured (pointer state: a touch cannot be held, Playwright's touchscreen only taps) | yes |
| `button-fab-hover` | Punk, wide screen: the mouse over « Me localiser »: up 2 px and tilted -2° (+2° on every second button of the column), never recoloured; the queue counter lifts alike; « ＋ Ajouter », disabled below z15 (2026-10-09), does not move; no hover on a phone | theme/punk/buttons.css:75 (lift), 88, 101 | partly 17a (« Compléter »'s lift); on the floating buttons IMPROVISED | `#16.5/48.8963/2.2382`, the mouse over « Me localiser » | `button-fab-hover` (desktop) (punk) | yes |
| `button-fab-press` | Punk, wide screen: the mouse button held on « Me localiser »: it sinks 3 px down and right onto its offset shadow, which shrinks to none meanwhile (pink in light, light blue in dark), its hover's tilt kept; nothing asked until it is released; the queue counter alike | theme/punk/buttons.css:136, 141, 144 | IMPROVISED (17a draws no press; the 3 px sink is the mockup's press() of 20a's filter keys) | as `button-fab-hover`, the mouse held | `button-fab-press` (desktop) (punk); phone: not captured (pointer state: a touch cannot be held, Playwright's touchscreen only taps) | yes |
| `button-fab-press-reduced` | Punk, less motion asked (`prefers-reduced-motion: reduce`): « Me localiser » held neither lifts nor sinks, only its shadow goes; the floating buttons and the queue counter are the only ones with a shadow rule, so every other button shows nothing at all when pressed | theme/punk/buttons.css:141, 144 | IMPROVISED | `button-fab-press` with less motion emulated | `button-fab-press-reduced` (desktop) (punk); phone: not captured (pointer state: a touch cannot be held, Playwright's touchscreen only taps) | yes |
| `map-z10-communes` | Communes by quantile class of Y (punk: by fixed class, < 5 % … ≥ 50 %) | layers.ts:333 areaLayers | 1a (Ville, z11); 24a (dark) | `#10.30/48.895/2.23` | `map-z10-communes` | yes |
| `map-z12-streets` | Filmed streets, merged axes, by level reached | layers.ts:518 portions | 1a (Quartier, z13) | `#12.60/48.8977/2.2377` | `map-z12-streets` | yes |
| `map-z14-portions` | Filmed portions, unfilmed segments grey (since 2026-10-17 the z14 portions are the merged intervals of z12-13, without their cameras, which start at z15; punk since 2026-10-16: as wide as the basemap's road of their class, as the filmed ones; the unfilmed tracks, paths, bridleways, motorways and motorway links are not in the tiles, the basemap draws them, rules/streets.yaml unfilmed_not_drawn; since 2026-10-22 no unfilmed segment of a commune without a camera either, its streets are the basemap's alone, unfilmed_only_where_cameras) | layers.ts:504 streets | 1a (Quartier: unfilmed streets drawn) | `#14.50/48.8977/2.2377` | `map-z14-portions` | yes |
| `map-z16-street` | Fields, no hatching without direction (a full circle like the others), pictograms (punk: 16a's full stickers, only the dome, fixed and unknown kinds on CI), sidewalks; punk: the one palette's fields (each level an opaque halftone on its pale ground, pink dots in both modes, two, four or eight per 8 px, its outline dotted, dashed or solid; overlaps of one level alike, the highest level on top), the buildings over them, the filmed ones one pink stroke of their level, wider past z17 (`map-street-wide`); 20a's light blue dot screen over the whole map, under our layers; the header ticket « Surveillance World » with « Filtres et légende → » and « Liste des caméras → », the round pastilles beside it, 20a's floating buttons (« ＋ Ajouter » enabled from z15, « Me localiser » on the ink, the zoom buttons ink squares) | layers.ts punkFields (field-1..3, field-1..3-line), streetLayers (portions), stacked (buildings), paper-dots, cameras; stickers.ts fieldPattern, paperDots; machine.ts:226 buildTicket | 1a (Rue, z16.8), 16a (street view), 17a and 20a (the halftone, the ticket, the pastilles, the floating buttons); the mockup dots an unknown direction: the classique hatches it, punk leaves no trace (2026-10-08); its halftone discs are our exact fields (§3) | `#16.5/48.8963/2.2382` | `map-z16-street` | yes |
| `map-z18-street` | Close up: a dome's hatched disc (punk: its plain full disc), the pictograms' shapes (punk: the stickers' eyes and plates readable); punk: the halftone over the outermost band | the same; layers.ts:200 stickerImage | 16a | `#18.2/48.8979/2.2378` | `map-z18-street` | yes |
| `map-prudent` | « Prudent » chosen: larger fields, its button pressed, `?est=prudent`; punk: the round « Prudent » pastille pink with its ✓, a solid edge and an ink offset, « Standard » paper, dashed and smaller | filters.ts:588 renderEstimateBar, 93 initialEstimate | 17a (Prudent pastille pressed) | `?est=prudent#16.5/48.8963/2.2382` | `map-prudent` | yes |
| `map-focus` | A camera in focus: the others dimmed (punk: their dim sticker, the body half-way to the outline, never an opacity), it larger (punk: its big sticker), its outlines and reach, its streets highlighted; a phone's sheet at its top only; punk: the camera's whole zone over the other fields in one dimmed colour, its « identifie » level on top (pattern and a wider solid outline) and its reach as 17a's yellow tag (« identification 6 m », rounded up), on a phone too | filters.ts:219 apply; layers.ts:200 stickerImage, 604 bands-fan, 589 focus-streets, 618 focus-labels, 692 camera-selected; layers.ts:638 focus-labels (punk: icons.ts:137 putTag) | 17a, 4b (focus map); 16a (the « version atténuée ») | `?cam=n1879237466#18/48.896425/2.239968`, phone: the handle twice | `map-focus` | yes |
| `map-add-enabled` | From z17 (punk: from z15): « ＋ Ajouter » enabled | participate/index.ts:146 | 1a, 20a | `#17.6/48.8981364/2.2403746` | `map-add-enabled` | yes |
| `button-estimate-hover` | Punk, wide screen: the mouse over « Prudent »: ×1.06 and tilted 8°, its colours unchanged (a hover never selects); the pressed « Standard » would grow keeping the tilt it rests at (-8°); no hover on a phone | theme/punk/buttons.css:104-109 (toggle); theme/punk/map.css:357 | 17a (the pastilles' hover) | `#16.5/48.8963/2.2382`, the mouse over « Prudent » | `button-estimate-hover` (desktop) (punk) | yes |
| `button-estimate-focus` | Punk: the keyboard on the estimate bar: a 3 px dashed outline 3 px off the pastille (ink in light, yellow in dark), whole, the bar no longer clipping it | theme/punk/base.css:11; theme/punk/map.css:6 | 7b (the accessible sheet's dashed focus) | `#16.5/48.8963/2.2382`, Tab (Option+Tab in WebKit) to it | `button-estimate-focus` (punk) | yes |
| `button-fab-focus` | Punk: the keyboard on « Me localiser »: the dashed outline around it | theme/punk/base.css:11 | 7b | `#16.5/48.8963/2.2382`, Tab (Option+Tab in WebKit) to « Me localiser » | `button-fab-focus` (punk) | yes |
| `map-maybe-gone-badge` | A camera flagged maybe gone (fixme): a grey badge at the pictogram's top right; in punk 20a's « peut-être disparue » without its hatching: a dashed ring (ink in light, cream in dark) around the full sticker, edged with the map's paper, and a « ? » on a disc hooked at its top right (the mockup's yellow on ink in light; ink on cream in dark, the yellow on cream being 1.2:1) | layers.ts:159 MAYBE_GONE, 707 camera-gone; stickers.ts:532 maybeGone | 20a (a hatched dashed ring with « ? »; the hatching dropped: DECISIONS 2026-10-06, « Hatching keeps one meaning… ») | — | — | no: no CI camera has fixme « plus présente » (IDF: n12657479946); needs one in `ci.osm.pbf` |

### Filters and legend

On a phone the legend is folded until « Légende » is tapped (`filters-legend`): the phone
captures of the other rows show the panel without it. In punk the panel is the machine of
20a (wide screen) and 18a (phone), closed until the ticket's « Filtres et légende » opens it
on either screen; the legend is printed on the ticket by « Légende ↑ »
(`filters-ticket-legend`), and the captures of the other rows show the machine open without
it.

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|
| `filters-z7` | Département zoom: classes « Jusqu'à … % des rues, par département », « Aucune caméra recensée », quantiles note; « Qui filme » as two radios with « ≈ » counts; advanced counts « — », « Zoomez au niveau de la rue… »; punk: the machine: the counter « N caméras dans la vue · ≈ : par commune », « Qui filme » as two keys « Toutes » / « Publiques seules » with « ≈ » counts, « Types et état de la fiche : au zoom de la rue. », « Plus de filtres » (counts « — »), the notes; the classes printed by « Légende ↑ » (`filters-ticket-legend-areas`) | filters.ts:613 areaScale, 447 render (radios), 501, 583; punk filters.ts:786 machineView, machine.ts:604 render | partly 1a (its five-class legend strip); the panel at this zoom IMPROVISED | `#7.60/48.89/2.23`, phone: « Filtres » | `filters-z7` | yes |
| `filters-z10` | Commune zoom: the same, by commune; punk: the machine as at `filters-z7`, by commune | the same | partly 1a; the panel IMPROVISED | `#10.30/48.895/2.23` | `filters-z10` | yes |
| `filters-z13` | z12.5 – 14: street levels, « Seul ce qui est filmé est coloré », the proposals' dot row (from z13), radios; punk: the machine's two keys; the street lines in the ticket's legend | filters.ts:631 streetScale, 690 proposalRows | partly 20a (street legend); radios at this zoom IMPROVISED | `#13.2/48.8965/2.2385` | `filters-z13` | yes |
| `filters-z14` | z14 – 15: « Non filmé » added; punk: in the ticket's legend, « rue non filmée » | filters.ts:637 | partly 20a; the panel at this zoom IMPROVISED | `#14.50/48.8977/2.2377` | `filters-z14` | yes |
| `filters-z13-active` | Filters below z15 (z14 until 2026-10-17): « Tronçons concernés : comptés à partir du zoom rue (15) », « …les filtres combinés sont approximatifs… », « La recherche par exploitant… (15) »; punk: the same notes at the machine's foot, « Plus de filtres (3) », « Filtres et légende (3) » | filters.ts:502-514 | IMPROVISED | `?f=fresh_never,direction_unknown&op=Courbevoie#13.2/48.8965/2.2385` | `filters-z13-active` | yes |
| `filters-street-active` | Punk, below the street level with a filter set in the street view (here an operator search): the machine's first line « 1 filtre actif en vue rue · Tout réafficher », at every zoom while such filters are on (all but « Publiques seules », which every zoom shows); « Filtres et légende (1) » | filters.ts streetActiveCount; machine.ts render, resetLink; theme/punk/machine.css .street-active | IMPROVISED (DECISIONS 2026-10-09; 20a and 18a draw no such line) | `?op=zzz#13.2/48.8963/2.2382`, « Filtres et légende » | `filters-street-active` (punk) | yes |
| `filters-operator-none` | An operator search with no match: count 0, « Aucun tronçon concerné dans la vue », « Filtres avancés (1 actifs) » (the plural kept for one: `adv.title_n`); punk: « Plus de filtres (1) », « Filtres et légende (1) » | filters.ts:536 advancedDrawer, 506 | IMPROVISED | `?op=zzz#16.5/48.8963/2.2382` | `filters-operator-none` | yes |
| `button-panel-hover` | Punk, wide screen: the mouse over the machine's ×: ×1.1 and tilted -12° (the close norm, as the sheet's); no hover on a phone | theme/punk/buttons.css:116 (close) | partly 17a (the ×'s hover on the sheet); on the machine IMPROVISED | `#16.5/48.8963/2.2382`, « Filtres et légende », the mouse over the machine's × | `button-panel-hover` (desktop) (punk) | yes |
| `button-panel-press` | Punk, wide screen: the mouse button held on « Tout réafficher » with a filter on: it sinks 3 px down and right; nothing is reset until it is released | theme/punk/buttons.css:136 | IMPROVISED (17a draws no press; the 3 px sink is the mockup's press() of 20a's filter keys) | `?f=fresh_never#16.5/48.8963/2.2382`, « Filtres et légende », the mouse held on « Tout réafficher » | `button-panel-press` (desktop) (punk); phone: not captured (pointer state: a touch cannot be held, Playwright's touchscreen only taps) | yes |
| `filters-z16` | Street zoom: level samples, hatching, maybe gone, verified gone, proposals; « Qui filme » and « Type de caméra » checkboxes with counts, rows absent from the view omitted; drawer closed. Punk: 20a's machine (18a's on a phone, across the width under the ticket's title, the pastilles gone meanwhile) risen in 300 ms under the ticket's title, usable from its first frame: the cut-out title « FILTRES », « Légende ↑ », the counter's drums « 90 caméras affichées sur 90 dans la vue » and « Tout réafficher » (the mushroom, inert until a filter is on), « Qui filme » as four keys with their counts (pressed: pink with a ✓), « Type de caméra » as round stickers with yellow count labels (types absent from the view omitted), « État de la fiche » (« Peut-être disparue », « Correction en attente »), « Plus de filtres »; the case, its handle, tray, crank and screws a decoration | filters.ts:642 levelScale, 464-500, 672; icons.ts:127 cameraCanvas; punk machine.ts:282 buildMachine, 604 render, 694 drumsTo; theme/punk/machine.css | 20a (desktop), 18a (phone), 16a (the stickers); the machine's 1.7 s opening shortened (DECISIONS 2026-10-06, « Animations: at most 400 ms… ») | `#16.5/48.8963/2.2382`, phone: « Filtres » | `filters-z16` | yes |
| `filters-reset` | Punk « Tout réafficher » with a filter on: every filter off at once, the keys pressed again; « BOUM ! » played once over the button (1.2 s, a decoration that blocks nothing; none under reduced motion), caught 250 ms in | machine.ts:590 boom; filters.ts:248 reset | 20a (its reset, taken from 18a) | `?f=fresh_never#16.5/48.8963/2.2382`, « Filtres et légende », « Tout réafficher » | `filters-reset` (punk) | yes |
| `filters-operator` | An operator search with matches: its count, the streets line; punk: in « Exploitant précis », its count as a yellow label | filters.ts:536-559 | 20a (« Rechercher un exploitant ») | `?op=Vinci#16.5/48.8963/2.2382` | `filters-operator` | yes |
| `button-panel-focus` | Punk: the keyboard on the ticket's « Filtres et légende »: the dashed outline | theme/punk/base.css:11; machine.ts:226 buildTicket | 7b | `#16.5/48.8963/2.2382`; Tab (Option+Tab in WebKit) to « Filtres et légende » | `button-panel-focus` (punk) | yes |

### Camera sheet

The sheet is 17a's on a wide screen and 4b's on a phone (lot 3.2, 1.4); a row's « punk: »
says what the sheet shows where its first words, older, describe the classique's (removed
on 2026-10-23).

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|
| `sheet-peek` | Phone: the sheet at its lowest (handle, line, headline; punk: 4b's « réduite », the sticker, the title in letters with the operator under it, « ↑ » and ×, the three tickets and their note; the dates come when it rises, as in 4b's « étendue »); the same screen as `map-focus` on a phone | bottomsheet.ts:52 visible; chips.ts:539 punkSheet (`.sheet-top`) | IMPROVISED (4b « réduite » is our peek) | `sheet-fixed`, the handle twice | `sheet-peek` (phone) | yes |
| `sheet-half-scrolled` | Punk, phone: the sheet half open, its paper scrolled 120 px: the head alone stays, folded to one bar (lot U2: the sticker, the title on one line in plain letters cut short with « … », « ↑ » and ×, an ink rule under it), the dates, the tickets and the facts went under it; back at its start at the peek (2026-10-09, « Punk sheets on a phone… ») | chips.ts:197 pinHead; theme/punk/sheet.css (a phone) | IMPROVISED (4b draws no scrolled sheet) | `sheet-fixed`, the paper scrolled 120 px | `sheet-half-scrolled` (phone) (punk) | yes |
| `sheet-how` | « Comment c'est calculé ? » open (punk: « Calcul ? » opened under the links: certainty in 17a's language, the tickets and the two estimates, then each row's meaning with its certainty's word, aria-expanded) | sheet.ts:451 renderSheet; chips.ts:460 how | IMPROVISED (17a, 4b: the « Calcul ? » link only) | `sheet-fixed`, full, the summary (punk: « Calcul ? ») | `sheet-how` | yes |
| `sheet-share` | Wide screen: « Partager » copied the link, « Lien copié » for 3 s (punk: a link of 17a's) | sheet.ts:652 shareButton | IMPROVISED (4b: a « Partager » link) | `sheet-fixed`, Partager (clipboard allowed, no share sheet) | `sheet-share` (desktop) | yes |
| `sheet-history` | Lot U: the sheet ends with « Historique », the contributions the review accepted (validated, applied, superseded), newest first: what each changed (« Ajoutée », « Vérifiée », « Introuvable », « Position corrigée », « Forme précisée », « Direction relevée », « Hauteur précisée », « Inclinaison précisée », « Exploitant précisé »), its month and « par un contributeur ». Lot U2: two lines an entry at most, even 320 px wide, « Position corrigée · octobre 2026 » then, smaller, « par un contributeur » on one line (a long pseudonym cut short with « … »); under the « Supposé » box's ink tile, no tag nor dotted leader. Asked at each opening (GET /api/history, no-store), never awaited: it comes in last in the body, under every button and link; nothing at all when the list is empty or the API unreachable | history.ts historySlot, section; historytext.ts; sheet.ts renderSheet (`history`); chips.ts punkSheet (`parts.history`); main.ts historyOf | IMPROVISED (no board draws a camera's history; 17a's rows and its box's title tile) | n1925180682 (cara's move, validated), seed full, the sheet full, the section in view | `sheet-history` | yes |
| `sheet-history-signed` | The same once its author chose « Afficher mon pseudonyme sur les caméras que j'ai relevées »: « par cara » (punk « PAR CARA »), at the next opening of the sheet; taken back, « par un contributeur » again | history.ts; pipeline/lacarte/api/app.py camera_history (HISTORY_WHO) | IMPROVISED | as `sheet-history`, cara's choice on (PUT /api/me/history-pseudonym) | `sheet-history-signed` | yes |
| `sheet-history-osm` | A contribution published on OpenStreetMap's live server: « Son historique sur OpenStreetMap ↗ » under the history (punk: a link of 17a's), to the node's history there; never a test server's object | history.ts outLink; historytext.ts osmLinks, parseHistory (OSM_LIVE) | IMPROVISED | route: GET /api/history with a live publication (bench/smoke-profile.mjs, the dome n998633844 opened from « Mes caméras ») | — | yes, route: no live publication on the CI data |
| `sheet-household` | « Caméra fixe · de particulier » (a validated answer; punk: the title « Caméra fixe de particulier », the Statut row tagged « réponse · 10/26 », « ~UN PARTICULIER ») | sheet.ts:79 headLine, 211 chips; chips.ts:285 shortTitle, 300 rows | IMPROVISED | n1864927349 (fixture k3), `#18/48.897241/2.239254` | `sheet-household` | yes |
| `sheet-no-field` | A field under 10 m² or drawn inside a building (tiles `pv`): « Position ou direction à vérifier », no ruler, the OSM edit link under the headline, « Déplacer » first and filled, chip « À vérifier : champ dessiné presque nul » (punk: no tickets, the yellow band « Position ou direction à vérifier : champ dessiné presque nul », « Corriger sur OpenStreetMap ↗ », « Modifier » pink (`primary`, as « Déplacer » was before lot 3.4) first in the buttons' line, then « Toujours là ? ») | sheet.ts:451 renderSheet; chips.ts:539 punkSheet (band); participate/index.ts actions | IMPROVISED | n1925222794, `#18/48.8960185/2.23791` | `sheet-no-field` | yes |
| `sheet-private-indoor` | « Caméra fixe · privée (intérieur) »: an indoor camera has no field at all, so the headline reads « Position ou direction à vérifier » with the OSM edit link, while nothing is to check (no chip says why; « Déplacer » not first): the no-field branch does not tell an indoor camera apart (punk: the same band, without its reason; Statut « ~PRIVÉ (INTÉRIEUR) ») | sheet.ts:451 renderSheet (noField) | IMPROVISED | n2001235418 (also n2001231961), `#18/48.896392/2.238238` | `sheet-private-indoor` | yes |
| `sheet-too-high` | Height and tilt known (OSM height 6 m, camera:angle 45): « Filme, mais trop haute ou trop inclinée pour identifier (~X en prudent) » (punk: the identify ticket « — », « reconnaît » on pink, the note « trop haute ou trop inclinée pour identifier · Prudent : ~10 · ~13 · ~37 m », the sentence the tickets' name; in a preview build the CNIL box below the chips too, as in `sheet-cnil`) | sheet.ts:160 headline; chips.ts:370 tickets | IMPROVISED (no tilt in the mockup) | n1925222792, `#18/48.895987/2.237501` | `sheet-too-high` | yes |
| `sheet-too-high-prudent` | The same under Prudent: « Peut identifier jusqu'à ~X (en standard, trop haute ou trop inclinée pour identifier) » (punk: the Prudent tickets, the note « Standard : — · ~9,2 · ~19 m »; in a preview build the CNIL box below the chips too, as in `sheet-cnil`) | sheet.ts:160 headline; chips.ts:370 tickets | IMPROVISED | n1925222792 with `&est=prudent` | `sheet-too-high-prudent` | yes |
| `sheet-height-tilt-answered` | Height and tilt from validated answers: « Hauteur : 1er étage (≈ 4 m) (punk, the editor's metres since the lot of 2026-10-12: « ~4 m »), d'après une réponse sur place (octobre 2026) », « Inclinaison : un peu vers le bas, d'après une réponse (octobre 2026) », « Vérifiée sur place (octobre 2026) » (the on-site answer); the note under the links still says « Aucune date de vérification ; dernière modification OpenStreetMap le … » (sheet.ts reads OpenStreetMap's survey date only). Punk: Hauteur tagged « sur place · 10/26 », « ~1ER ÉTAGE (≈ 5 M) », Inclinaison « réponse · 10/26 », the dates line « Vérifiée sur place : octobre 2026 · Modif. OSM : juillet 2024 » (no stamp since 2026-10-08): no contradiction | sheet.ts:211 chips; chips.ts:342 dates | IMPROVISED (17a: « Hauteur ~3 m », no tilt) | n12035135119 (fixture l1 – l4), `#18/48.897946/2.233871` | `sheet-height-tilt-answered` | yes |
| `sheet-gone` | Verified gone: grey pictogram (punk: the gone sticker), « Disparue : introuvable sur place (septembre 2026) », the OSM link, no ruler, chip « Disparue » (punk: no tickets, the stamp « Disparue / introuvable sur place · septembre 2026 » in their place, « Corriger sur OpenStreetMap ↗ », no « Vérifié » stamp) | sheet.ts:451 renderSheet; chips.ts:539 punkSheet (stamp) | IMPROVISED (20a: a filter « disparue » only; the stamp is 17a's « Toujours là ») | `?cam=n1923568277&f=gone` (fixture d2) | `sheet-gone` | yes |
| `sheet-position-corrected` | A validated move made on site: « Position : corrigée sur place (septembre 2026) », « Vérifiée sur place (septembre 2026) » (punk: the Position row tagged « sur place · 09/26 », « CORRIGÉE », the dates line, no stamp) | sheet.ts:211 chips; chips.ts:300 rows | IMPROVISED (3a, 4a draw the correction form, not its result) | n1925222790 (fixture a1), `#18/48.896031/2.237693` | `sheet-position-corrected` | yes |
| `sheet-position-corrected-off` | The same not on site: « corrigée (septembre 2026) », « Vérifiée (septembre 2026) » (punk: tagged « contribution · 09/26 », « Vérifiée : septembre 2026 ») | sheet.ts:211 chips | IMPROVISED | n1923568246 (fixture b1, b2) | `sheet-position-corrected-off` | yes |
| `sheet-verified-off` | Seen by a validated « Elle est là » not made on site: « Vérifiée (octobre 2026) » (punk: the dates line « Vérifiée : octobre 2026 », no stamp) | sheet.ts:211 chips; chips.ts:342 dates | IMPROVISED (17a has « sur place » only) | n1925180657 (fixture c1, c2) | `sheet-verified-off` | yes |
| `sheet-never-verified` | No check date: « Jamais vérifiée », and « Aucune date de vérification ; dernière modification OpenStreetMap le … » (punk: the dates line « Jamais vérifiée · Modif. OSM : <mois> », by the month, no stamp) | sheet.ts:425 freshness, 451; chips.ts:342 dates | IMPROVISED (17a always has dates) | n1835838252, `#18/48.896952/2.239633` | `sheet-never-verified` | yes |
| `sheet-added` | An add a build applied, made on site: « ? » pictogram (punk: the unknown sticker), « Position : ajoutée sur place (octobre 2026) » (punk: the Position row tagged « sur place · 10/26 », « AJOUTÉE »), no OSM link | sheet.ts:211 chips, 451; chips.ts:300 rows | IMPROVISED | cadd000010000 (fixture add00001) | `sheet-added` | yes |
| `sheet-added-answered` | An applied add with its answers (shape, direction, who films), not on site (punk: tagged « contribution » and « réponse », each « · 10/26 »; its own add is its only sighting: no « Vérifiée », no stamp) | sheet.ts:211 chips; chips.ts:342 dates | IMPROVISED | cadd000020000 (fixture add00002, a2…21 – 23) | `sheet-added-answered` | yes |
| `sheet-reviewer-conflict` | The review account: « 1 contribution en conflit avec OpenStreetMap sur cette caméra », « Voir dans la revue » (punk: a yellow band under the tickets) | participate/index.ts:439 renderConflicts | IMPROVISED | seed full, who=rev, n1891366478 (fixture e1, settled in conflict) | `sheet-reviewer-conflict` | yes |
| `sheet-multidome` | A multi-dome's sheet (DECISIONS 2026-10-23): its sticker (three domes under one housing), the title « Caméra multi-boules … » in letters, smaller on a phone; « Boules · 3 boules » (its source: OSM's camera:count, or the answer and its month; « inconnu » in the « Supposé » box when no one gave it); « Direction · toutes (plusieurs boules) » whatever OSM's direction (the field is the full circle); « Angle de champ · N° par boule, 360° en tout » | sheet.ts chips (`multi`, `around`); chips.ts rows (`domes`); stickers.ts STICKERS.multidome | IMPROVISED (no board draws a multi-dome; 17a's rows) | the public dome n5442645358, its tile read as a multi-dome by the bench (`k` multidome, `dn` 3, `dnc` 1, `km` 2026-10: the CI extract has none) | `sheet-multidome` | yes, its attributes injected |
| `chip-no-certainty` | Punk: what has a source but no certainty: the dates line (« Vérifiée (OSM) : <mois> », OpenStreetMap's check date) and the no-field band (« champ dessiné presque nul », computed, neither tag nor certainty); beside them « Type », « Direction », « Hauteur », « Inclinaison » tagged « OSM », « ~ » (estimated), and « Angle de champ », « Vision de nuit » in the box « Supposé d'après le type », no « ? » (default, never asked) | chips.ts:342 dates, 539 punkSheet (band) | IMPROVISED (17a draws the check date as a stamp) | n1932117216, `#18/48.896421/2.239843`, full, rows | `chip-no-certainty` (punk) | yes |
| `button-sheet-hover` | Punk, wide screen: the mouse over « Toujours là ? »: it lifts 2 px and tilts +2°, the second of its line after « Modifier » (« Modifier » -2°: the participation's norm); the links (« Partager », « OpenStreetMap », « Calcul ? », « Revenir à la caméra ») never move, as 17a's; no hover on a phone | theme/punk/buttons.css (lift; links) | 17a (« Compléter » / « Toujours là ? »'s lift) | `?cam=n1879237466#18/48.896425/2.239968`, the mouse over « Toujours là ? » | `button-sheet-hover` (desktop) (punk) | yes |
| `button-sheet-press` | Punk, wide screen: the mouse button held on « Toujours là ? »: 3 px down and right in place of the hover's lift; its question opens only on release | theme/punk/buttons.css (press) | IMPROVISED (17a draws no press; the 3 px sink is the mockup's press() of 20a's filter keys) | as `button-sheet-hover`, the mouse held | `button-sheet-press` (desktop) (punk); phone: not captured (pointer state: a touch cannot be held, Playwright's touchscreen only taps) | yes |
| `button-close-press` | Punk, wide screen: the mouse button held on the sheet's ×: 3 px down and right, its hover's ×1.1 and -12° kept; the sheet closes only on release | theme/punk/buttons.css:136 | IMPROVISED (17a draws no press; the 3 px sink is the mockup's press() of 20a's filter keys) | `?cam=n1879237466#18/48.896425/2.239968`, the mouse held on the × | `button-close-press` (desktop) (punk); phone: not captured (pointer state: a touch cannot be held, Playwright's touchscreen only taps) | yes |
| `sheet-ptz` | Motorised, its sticker (a globe under a rod) on the map and in the sheet: « Direction : toutes (motorisée) », « ~58° grand angle, orientable sur 360° », « Zoom : orientable jusqu'à ~300 m », no direction question (punk: Direction « ~TOUTES (MOTORISÉE) »; Angle de champ and Zoom in the box) | sheet.ts:211 chips | IMPROVISED (16a: its sticker only) | — | — | no: no PTZ in the CI extract (IDF n6229035257); a validated shape « ptz » in `contrib-ci.jsonl` (on n9622344411, say) would make one |
| `sheet-panorama` | A panoramic camera's sheet, its sticker on the map and in the sheet (punk: the title « Caméra panoramique … », smaller letters on a phone) | sheet.ts:79 headLine | IMPROVISED (16a sticker) | — | — | no: none in CI; a validated shape « multi » in `contrib-ci.jsonl` would make one |
| `sheet-alpr` | « Lecteur de plaques · … », its sticker on the map and in the sheet | sheet.ts:79 headLine | IMPROVISED (16a sticker) | — | — | no: no plate reader in CI (IDF n14140601101); needs one in `ci.osm.pbf` |
| `sheet-doorbell` | « Sonnette connectée · … », its sticker on the map and in the sheet | sheet.ts:79 headLine | IMPROVISED (16a sticker) | — | — | no: no doorbell in CI; needs one in `ci.osm.pbf` |
| `sheet-maybe-gone` | Chip « À vérifier : Signalée comme peut-être disparue » (punk: a yellow band with its « OSM » tag, first in the body) | sheet.ts:211 chips; chips.ts:539 punkSheet | IMPROVISED (20a: the map marker only) | — | — | no: no fixme in CI (IDF n12657479946) |
| `sheet-legacy-import` | Chip « Issue d'un ancien import, jamais revérifiée » (punk: a band as `sheet-maybe-gone`) | sheet.ts:211 chips | IMPROVISED | — | — | no: needs a camera with source sous-surveillance and no check date after 2012 in `ci.osm.pbf` |
| `sheet-gone-off` | « Disparue : introuvable (mois) », not on site (punk: the stamp « Disparue / introuvable · <mois> ») | sheet.ts:451 renderSheet; chips.ts:539 | IMPROVISED | — | — | no: the fixture's « introuvable » (d2) is on site; needs one without `on_site` in `contrib-ci.jsonl` |
| `sheet-detect-only` | « N'identifie probablement pas ; détecte jusqu'à ~X » (punk: the tickets « — », « — », « X m », the last on pink) | sheet.ts:160 headline | IMPROVISED | — | — | no: every CI camera without an identification band has a known mount |
| `sheet-high-only` | « Ne peut identifier qu'en prudent : jusqu'à ~X » | sheet.ts:160 headline | IMPROVISED | — | — | no: same reason |
| `sheet-too-high-both` | « Filme, mais trop haute ou trop inclinée pour identifier », nothing in Prudent either | sheet.ts:160 headline | IMPROVISED | — | — | no: no CI camera lacks identification in both estimates |
| `sheet-fixed` | Half (phone) or panel: line, headline (Standard first), « Toujours là ? / Déplacer / Compléter », « Vos contributions », ruler, chips with their certainty (here ◐ and ○), « Vérifiée il y a 4 ans », how, Partager, OSM links. Punk (17a, 4b): the title « Caméra fixe publique » in letters, the dates line, the tickets « ~5,5 m identifie / ~11 m reconnaît / ~55 m détecte » and « Prudent : ~13 · ~25 · ~126 m », the stamp « Vérifié ✓ 07/22 », the rows tagged « OSM » with « ~ », the box « Supposé d'après le type » (Angle de champ, Vision de nuit: never asked, no « ? »), « Modifier » without its « ? » (nothing it asks is assumed) and « Toujours là ? », the links | sheet.ts:451 renderSheet; chips.ts:539 punkSheet; participate/index.ts:382 actions | 17a (desktop), 4b (phone) | `?cam=n1879237466#18/48.896425/2.239968` | `sheet-fixed` | yes |
| `sheet-prudent` | « Prudent » chosen: the headline turned round, « … (~X en standard) » (punk: the Prudent tickets, the note « Standard : … ») | sheet.ts:160 headline; chips.ts:370 tickets | 17a (Prudent pastille) | the same with `&est=prudent` | `sheet-prudent` | yes |
| `sheet-full` | Phone: the whole sheet (punk: 4b's « étendue », the buttons in the body's flow) | bottomsheet.ts:99 step | 4b (étendue) | `sheet-fixed`, the handle | `sheet-full` (phone) | yes |
| `sheet-no-direction` | Dome without a surveyed direction: « Peut identifier jusqu'à ~X si elle est tournée vers vous (~Y en prudent) », a full hatched disc (punk: the note « Prudent : … » under the tickets, without « si elle est tournée vers vous » since 2026-10-11, as 4b; on the map a full disc drawn like every other field, no hatching) | sheet.ts:160 headline; chips.ts:370 tickets; filters.ts:100 withoutDirection | 2b, 4b (« tournée vers vous » as a note; not in 17a); the mockup's dots: nothing (DECISIONS 2026-10-08) | n5442645358, `#18/48.898154/2.237327` | `sheet-no-direction` | yes |
| `sheet-no-direction-prudent` | The same under Prudent | sheet.ts:160 headline | as above | with `&est=prudent` | `sheet-no-direction-prudent` | yes |
| `sheet-no-direction-chips` | Its chips: « Direction : non relevée » ○, « Angle de champ : 360° (direction non relevée) », « Hauteur : 5 m » ○ (punk: the « Supposé · à compléter » box, « Direction » and « Hauteur » with their « ? » (« Modifier » asks a dome's height), « Angle de champ » « 360° » and « Vision de nuit » without: never asked) | sheet.ts:211 chips; chips.ts punkSheet; participate/questions.ts editorAnswerable | 17a (box « Supposé · à compléter ») | n5442645358, full, rows | `sheet-no-direction-chips` | yes |
| `sheet-unknown` | Type and operator unknown: « ? » pictogram (punk: the unknown sticker, a star with a big « ? »), « Caméra de type inconnu · d'exploitant inconnu », « Type : inconnu » ○ (punk: the title « Caméra » in letters, Type and Statut « INCONNU » in the « Supposé · à compléter » box with their « ? », Direction and Hauteur too, Angle de champ and Vision de nuit without) | sheet.ts:79 headLine, 211 chips; chips.ts:285 shortTitle | 17a (« ? » values, « Compléter » with its « ? »), 16a (unknown sticker) | n9622344410, `#18/48.897761/2.239971` | `sheet-unknown` | yes |
| `sheet-height-default` | Height by default (○; punk: in the box, « 4 M ? »); a validated tilt without height is not shown | sheet.ts:211 chips | 17a (« Hauteur ~3 m » in the « Supposé » box) | n13610509865 (fixture l6, l7), `#18/48.900309/2.241589` | `sheet-height-default` | yes |
| `sheet-level-chosen` | Punk: « reconnaît » chosen among the tickets (a radiogroup « Niveau montré sur la carte », one tab stop, the arrows among the levels reached, a tap, Enter or the space bar): its ticket pink, lifted, with 17a's round ✓; on the map the camera's recognise field alone (its pattern, its dashed outline) and its label « reconnaissance 11 m » | chips.ts tickets; filters.ts setLevel; layers.ts focus-field, bands-fan | 17a (the tickets a choice with a ✓; DECISIONS 2026-10-08, « Punk focus… ») | n998633844, `#18/48.897281/2.238583`, « reconnaît » | `sheet-level-chosen` (punk) | yes |
| `sheet-direction-answered` | Direction from a validated answer: « au sud, d'après une réponse (octobre 2026) » (punk: tagged « réponse · 10/26 », « ~AU SUD »; the 17a twin: a public dome, « Ville de Courbevoie », verified) | sheet.ts:211 chips | 17a (a source tag per value) | n998633844 (fixture k2) | `sheet-direction-answered` | yes |
| `sheet-operator-answered` | Who films from a validated answer: « Qui filme : public, d'après une réponse (octobre 2026) » (punk: the Statut row tagged « réponse · 10/26 », « ~PUBLIC ») | sheet.ts:211 chips; chips.ts:300 rows | 17a (the Statut row with its source) | n9622344411 (fixture k4) | `sheet-operator-answered` | yes |
| `sheet-verified-on-site` | A validated sighting made on site: « Vérifiée sur place (mois) »; the same camera and screen as `sheet-position-corrected` (also on n12035135119, `sheet-height-tilt-answered`, through its on-site answer) (punk: the dates line « Vérifiée sur place : <mois> », no stamp) | sheet.ts:211 chips; chips.ts:342 dates | 17a (« Vérifiée sur place : … » drawn unconditionally there; its « Vérifié ✓ » stamp removed, DECISIONS 2026-10-08) | n1925222790 (fixture a1) | `sheet-verified-on-site` | yes |
| `button-close-hover` | Punk, wide screen: the mouse over the sheet's ×: ×1.1 and tilted -12° (« Vos contributions »'s × and the participation's alike); no hover on a phone | theme/punk/buttons.css:111-114 (close) | 17a (the ×'s hover) | `?cam=n1879237466#18/48.896425/2.239968`, the mouse over the × | `button-close-hover` (desktop) (punk) | yes |
| `button-close-focus` | Punk: the keyboard on the sheet's ×: the dashed outline | theme/punk/base.css:11 | 7b | `?cam=n1879237466#18/48.896425/2.239968`, Tab (Option+Tab in WebKit) to the × | `button-close-focus` (punk) | yes |
| `button-sheet-focus` | Punk: the keyboard on « Calcul ? »: the dashed outline around the link (a link's focus, 7b's) | theme/punk/base.css:11; chips.ts:460 how | 7b | `?cam=n1879237466#18/48.896425/2.239968`, full, Tab (Option+Tab in WebKit) to « Calcul ? » | `button-sheet-focus` (punk) | yes |

### Proposals in the camera sheet

In punk (lot 3.2) the proposal block sits under the distance tickets, without a frame: its
line on 20a's yellow tape (« correction en attente »), its counts and notes on the paper, its
buttons the participation's (1.4). The words are participate/index.ts's; it dates the
proposal by its month (« déplacée de 7,2 m en octobre 2026 », « signalée
introuvable en octobre 2026 »; DECISIONS 2026-09-30, « Dates of contributions on the map
are months… »): `GET /api/proposals` gives the public `month`, never the day (DECISIONS
2026-10-13, « The public API dates a pending proposal by its month… »).

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|
| `prop-move-mine` | One's own pending move: « Proposition en attente : déplacée de 7,2 m en octobre 2026 », « C'est votre proposition. », « Retirer ma proposition »; the proposed field drawn | participate/index.ts:239 renderProposal; proposals.ts:275 select | IMPROVISED (20a: the map's tape only) | seed full, n1925222793 (m1) | `prop-move-mine` | yes |
| `prop-move-other` | Another account: « Je confirme » / « Ce n'est pas ça » | participate/index.ts:316-323 | IMPROVISED | seed full, who=bob, m1 | `prop-move-other` | yes |
| `prop-answered-agree` | « confirmée par 1 contributeur · contestée par 1 contributeur », « Vous avez répondu : je confirme. », « Retirer mon avis » | participate/index.ts:282-292, 313 | IMPROVISED | who=bob, n1925222796 (m2) | `prop-answered-agree` | yes |
| `prop-answered-disagree` | « Vous avez répondu : ce n'est pas ça. » | the same | IMPROVISED | who=cara, m2 | `prop-answered-disagree` | yes |
| `prop-counts-mine` | The author sees the counts | participate/index.ts:282-305 | IMPROVISED | who=ana, m2 | `prop-counts-mine` | yes |
| `prop-withdraw-opinion-armed` | « Retirer mon avis : confirmer » | participate/index.ts:341 withdrawButton | IMPROVISED | who=bob, m2, once | `prop-withdraw-opinion-armed` | yes |
| `prop-not-found` | Reported not found, waiting for the review: « Proposition en attente : signalée introuvable en octobre 2026 » | participate/index.ts:265 | IMPROVISED (20a draws OSM's maybe-gone, not this) | seed full, n1988182438 (bob's) | `prop-not-found` | yes |
| `prop-validated` | « Proposition validée, pas encore appliquée à la carte : déplacée de 5,2 m en octobre 2026 »; « Je confirme » / « Ce n'est pas ça » still offered on a decided proposal (in a preview build the CNIL box below the chips too, as in `sheet-cnil`) | participate/index.ts:274 | IMPROVISED | n1925180682 (cara's move, validated) | `prop-validated` | yes |
| `prop-more` | Two proposals on one camera: « et 1 autre proposition » (in a preview build the CNIL box below the chips too, as in `sheet-cnil`) | participate/index.ts:293-298 | IMPROVISED | n2001233184 (ana's move, bob's « introuvable ») | `prop-more` | yes |
| `prop-withdraw-armed` | « Retirer ma proposition : confirmer » | participate/index.ts:341 | IMPROVISED | m1, once | `prop-withdraw-armed` | yes |
| `prop-withdraw-offline` | « Hors ligne : retrait impossible pour l'instant, réessayez avec du réseau. » | participate/index.ts:343-352 | IMPROVISED | m1, offline, twice | `prop-withdraw-offline` | yes |
| `prop-withdraw-busy` | « Trop de demandes en une minute : réessayez dans un instant. » | participate/index.ts:349-351 | IMPROVISED | m1, route withdraw → 429 | `prop-withdraw-busy` | yes |
| `prop-withdrawn` | Withdrawn: the box and the proposed field gone | participate/index.ts:329 withdraw | IMPROVISED | m1, twice (writes) | `prop-withdrawn` | yes |
| `prop-queued` | Offline, an « introuvable » still on the phone: « Votre proposition, en attente d'envoi : signalée introuvable en … » (the month of the day it was made on the phone), « Retirer ma proposition » | proposals.ts:197 queued; participate/index.ts:301 | IMPROVISED | seed empty, n1879237466, offline, « introuvable » confirmed, sheet closed and opened again | `prop-queued` | yes |
| `prop-sent` | Left the phone, no refresh of the proposals back yet: the same words and screen as pending (« prop.status.sent » is « Proposition en attente : ») | proposals.ts:231 draw | IMPROVISED | a move sent while the proposals' refresh is answered late, as for `add-pending-sent` | `prop-move-mine` (the same screen) | yes, without a capture of its own: `prop-move-mine`'s screen |

### A pending add's sheet

In punk (lot 3.2): « Caméra proposée » in cut-out letters (smaller on a phone, a word longer
than « PUBLIC »), the pale sticker before it on a phone, its status on 20a's yellow tape, then
the proposal block, its line on the paper (chips.ts punkPendingSheet), dated by the month
(« Ajoutée en octobre 2026 », « Ajoutée sur place en octobre 2026 »), since the public API
gives no day (DECISIONS 2026-10-13). Under that line punk lists the answers its field is computed from
(DECISIONS 2026-10-08; participate/index.ts addAnswers, the API's add_answers): Forme,
Direction, Hauteur (Inclinaison when one is kept), Qui filme, « pas de réponse » where none
is; and the map outlines that field in the ink, dashed (proposals.ts `proposal-field-line`),
while the sheet is open. The seed's adds carry no answer: on their captures every row says
« pas de réponse ».

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|

### Commune, arrondissement, département

Without the index (`SITE_INDEX` off, the public default; register.md's opening, sheets.md
§1.4) the sheets ask no register file: `area-commune` and `area-departement` are drawn without
what it feeds (as « Without the register's file » below says, and without the « manque »
block, the doors and the register's links either), and `gap-non-lu`, `gap-plus`,
`camera-gap` and `area-parent` are reached only in a build with the index.

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|
| `area-half-scrolled` | Phone: the commune sheet half open, its paper scrolled 120 px: the title alone stays, folded to one bar (lot U2), the figures and the rest went under it (2026-10-09, « Punk sheets on a phone… ») | areapunk.ts punkAreaSheet; chips.ts pinHead | Carte3-Commune-tel (board 12) | `?insee=92026`, the paper scrolled 120 px | `area-half-scrolled` (phone) (punk) | yes |
| `area-how` | « Calcul ? » open under « Partager »: « À portée », a maximum, the street length, the rounding (the fraction never above Y, the percentage when it falls more than 2 points below), « Qui filme ? » counts cameras and ends with the classes, the fixed classes, the area's reliability, « Standard / Prudent… », the source | areapunk.ts how | board 12 (the « Calcul ? » link); its text IMPROVISED | `?insee=92026`, full, « Calcul ? » | `area-how` | yes |
| `area-departement` | Board 12: « Hauts-de-Seine », « Département (92) · N hab. · N communes dans le registre »; three figures (cameras on the map · per 1 000 hab., camera acts read since the collection's year or « non lu », drone acts flying in its communes or « signés par ses autorités »); « Où sont-elles ? »: its six communes with the most cameras (a bar, the count, per 1 000), « X en porte N % », each name a link that opens its sheet and centres the map, « Les N communes, dans le registre → »; the « manque » block; the two doors; the map framed at the communes' level, the département outlined over them, the legend « Couleur d'une commune … Le Rhône : contour bleu »; the block « Dans le Rhône ». Without the register's file (CI): the figures from the tiles, « non lu » for the acts, no list, no doors; without the index: the tiles' line, the cameras' figure alone, no « manque » block, list, link nor door | areapunk.ts departementBody; placedata.ts tops; arealegend.ts | Carte3-Departement (board 12) | `?insee=92`; real data `?insee=69` | `area-departement` | yes |
| `area-no-camera` | No camera, no street within reach: « 0 caméra sur la carte », « Aucune / rue à portée », the street empty (0 m, 100 m loin de toute caméra), « Sur la carte 0 » in the block, the legend « … : aucune caméra relevée » | areapunk.ts streetShare, communeBody; arealegend.ts chosenLine | IMPROVISED (board 12 draws Vaulx-en-Velin) | `?insee=92035` (La Garenne-Colombes) | `area-no-camera` | yes |
| `area-no-camera-filmed` | No camera, yet streets within reach of the next commune's: « 57 % / rues à portée, au plus » (Y = 58,0 %), 58 m à portée, « Aucune caméra recensée ici : ces rues sont à portée de caméras voisines. », the legend hatched | areapunk.ts streetShare, streets | IMPROVISED | `?insee=92050` (Nanterre) | `area-no-camera-filmed` | yes |
| `area-arrondissement` | « Arrondissement · Rhône (69) » under the cut-out name: its own cameras, streets and operators (the tiles'), per 1 000 hab. « non lu » (no population served for an arrondissement); its commune's « manque » block (« À Lyon », the register's count, publiques / autres « non lu ») and doors | area.ts areaLine; areapunk.ts communeBody; arrondissements.ts | IMPROVISED (board 12 draws a commune) | — | — | no: no municipal arrondissement in `tests/fixtures/ci-admin` (France `?insee=69381`) |
| `area-no-operator-info` | Cameras without a precise operator: among « Exploitant non renseigné » (or « Autres exploitants ou non renseigné ») of « Qui filme ? » unfolded | areapunk.ts whoBody | IMPROVISED | — | — | no: no CI camera's operator value says nothing (n_no_operator_info 0) |
| `area-reliability-low` | « Fiabilité moyenne » or « faible » with its reason, in « Calcul ? » | areapunk.ts how | IMPROVISED (board 12 drops the reliability) | — | — | no: Courbevoie and Hauts-de-Seine are « bonne » on CI |
| `area-commune` | Board 12: the name in cut-out letters, « Commune · Hauts-de-Seine (92) » (with its intercommunality and population when the register lists them); three figures — « 94 / caméras sur la carte », « 1,4 / pour 1 000 hab. · 5e sur 51 de la Métropole » (« non lu » without a population), « 5 sur 10 / rues à portée, au plus »; « À portée d'une caméra »: « Toutes / Publiques », « Sur 100 m de rue, en moyenne : », the street drawn (the metres within reach in pink under two cameras), its two rows with kilometres, what « à portée » means, « Voir ces rues sur la carte → »; the « manque » block (`gap-*`); « Qui filme ? » folded with its first operator; the doors « Drones : N arrêtés … en 3D » and « Dans le registre · N € de contrats · N arrêtés de caméras »; Partager, Calcul ?; the map's legend over the map (wide screens). Without the index: no population nor intercommunality, « non lu » per 1 000 and for the rank, no « manque » block, no door | areapunk.ts punkAreaSheet, communeBody, streets, streetSvg; gap.ts; arealegend.ts | Carte3-Commune (board 12) | `?insee=92026` (Courbevoie); real data `?insee=69256` | `area-commune` | yes |
| `area-commune-public` | The map's « Publiques seules »: the sheet opens on « Publiques »: the third figure and the street recounted for the public cameras | area.ts renderAreaSheet; areapunk.ts streets | board 12 (« Toutes / Publiques ») | `?insee=92026`, Filtres, « Caméras publiques seules » | `area-commune-public` | yes |
| `area-sheet-public` | « Publiques » pressed in the sheet itself (the map's « Qui filme » unchanged): the third figure, the street and its rows recounted for the public cameras, the keyboard focus kept on « Publiques » | areapunk.ts communeBody setPub | board 12 (« Toutes / Publiques ») | `?insee=92026`, « Publiques » | `area-sheet-public` (punk) | yes |
| `area-who` | « Qui filme ? » unfolded (button[aria-expanded] true, « − »): each named operator with its count and a pink bar of its share, « Exploitant non renseigné » or « Autres exploitants ou non renseigné » in grey, then « Par catégorie d'exploitant » and every camera by class | areapunk.ts fold, whoBody | Carte3-Commune (board 12, its fold) | `?insee=92026`, « Qui filme ? » | `area-who` (punk) | yes |
| `gap-non-lu` | « Combien en manque-t-il ? » while the register serves no `cam_aut` (every place today): « Sur la carte » its bar and count, « Autorisées » a dashed « non lu » bar and « — », « Les caméras autorisées ne sont pas encore lues ici : l'écart n'est pas calculé. », « Sur la carte » publiques / autres (or « non lu » for an arrondissement's commune), « Autorisées » mairie, commerces et banques, autres all « non lu », the indoor sentence with « non lu », « + Ajouter une caméra » when the map's add is offered, « X dans le registre : N arrêtés de caméras → » | gap.ts gapBlock; gapcalc.ts ecart | board 12 (its « non lu » marks) | `?insee=69256`; CI: `?insee=92026` | `area-commune` | yes, with the index |
| `gap-plus` | « + 4 243 / caméras autorisées de plus que de caméras relevées » (every category and file read, the acts all tied), « au moins + N » when a category, a file or a tie is missing; « N caméras relevées de plus que d'autorisées » only when the acts are the whole; « non rattaché » (the bar, a 0 row) where the acts are not tied to their commune and give nothing here; otherwise « … l'écart n'est pas calculé » | gap.ts; gapcalc.ts ecart (tests/carte-fiches.test.ts) | Carte3-Camera, Carte3-Commune (board 12) | France `?insee=69123` (Lyon) | — | yes, with the index and the register's `cam_aut` (ae7c813) |
| `camera-gap` | The camera sheet: after « Modifier / Toujours là ? », the block of the commune the camera stands in (« À Lyon » for a camera in a Lyon arrondissement), its « + Ajouter une caméra » the map's add | cameragap.ts; main.ts cameraGap (layers.ts communes-probe); chips.ts punkSheet | Carte3-Camera (board 12) | `?cam=n12657479839#17.5/45.7649/4.8337` (France) | — | yes, with the index |
| `area-parent` | Lyon, Paris or Marseille opened from a département's « Où sont-elles ? »: the commune drawn from the register alone (the tiles split it into arrondissements) — its count, per 1 000 hab. and rank, « N arrondissements », « Rues à portée : calculées par arrondissement » with a link to each one's sheet, its block and doors, no « Qui filme ? »; the map framed on its arrondissements | main.ts openAreaByCode; areapunk.ts communeBody (parent) | IMPROVISED (board 12 lists Lyon, draws no sheet of it) | `?insee=69`, « Lyon » | — | yes, with the index |

### Participation: « Toujours là ? »

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|
| `verify-question` | « Cette caméra est-elle toujours là ? »: Elle est là / Je ne la trouve pas / Je ne sais pas / Annuler, the on-site line with « Me localiser » | verify.ts:12 verifyPanel; onsite.ts:60 onSiteHelp | IMPROVISED (17a: « Toujours là ? » stamps at once) | n1879237466, « Toujours là ? » | `verify-question` | yes |
| `verify-gone` | Punk, on a camera verified gone: « Elle n'est plus là (je confirme) » (one tap: its words confirm; it says « introuvable » again) / « Elle est toujours là » / Annuler, the on-site line | verify.ts verifyPanel (`data-gone`, set by sheet.ts renderSheet) | IMPROVISED (DECISIONS 2026-10-08, « Punk, until further notice… ») | n1923568277 with `&f=gone`, « Toujours là ? » | `verify-gone` (punk) | yes |
| `verify-armed` | « J'ai bien cherché autour : confirmer » (6 s) | verify.ts:52-67 | IMPROVISED | « Je ne la trouve pas » once | `verify-armed` | yes |
| `verify-queued` | Offline: « Merci, c'est enregistré sur ce téléphone ; envoi dès que le réseau revient. », its proposal waiting; punk on site: the sheet gone, 8a's ticket « Disparue · Vérification · introuvable sur place » on the map without points (on a wide screen in the column of the camera sheet that slid away), that sentence in the badge's place, no total; punk from afar (the test's case; launch lot): it earns nothing, no scene, the sheet stays with that sentence | participate/index.ts done; punk participate/score.ts; profile/award.ts awardOf | IMPROVISED (8a draws the send online) | offline, « introuvable » confirmed | `verify-queued` | yes |
| `verify-on-site-waiting` | « Position en cours, précision insuffisante pour l'instant. » | onsite.ts:72-78 | IMPROVISED | geo ±400 m, « Me localiser » in the line | `verify-on-site-waiting` | yes |
| `verify-sent` | « Merci, c'est enregistré. »; punk from afar (the test's case; the launch lot, the author's request of 2026-10-13, point 1): it earns nothing, no scene: the sheet stays and says « Envoyé · en attente de revue » (role status); punk on site (8a, the author's request of 2026-10-11): the sheet gone, one ticket « Toujours là · Vérification · vue sur place » in the verification's colour from its first frame falling on the map, on a wide screen in the column of the camera sheet that slid away, its points, « en attente de revue », the cannon; « Merci, c'est enregistré. » said | participate/index.ts done; verify.ts; punk participate/score.ts, columnOf; profile/award.ts awardOf | 17a (the « Toujours là » stamp and « Présence confirmée »: drawn as confirmed before any review, against the rules); punk 8a | who=dan, « Elle est là » (writes), no position: from afar | `verify-sent` | yes |

### Participation: « Déplacer »

No move mode (DECISIONS 2026-10-08, « Placing a camera is always free… »; the classique's
removed on 2026-10-23): the position is « Modifier »'s position view (below), with no façade / libre
choice and no magnet; there `move-sent` and `move-queued` come after « Ici », « Envoyer 1
modification » and « Terminer ».

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|

### Participation: « Modifier »

Punk only (DECISIONS 2026-10-08; lot 3.4): adding a camera and « Modifier » are one
component (participate/modify.ts), 3a's paper on a wide screen (at the right, the map
beside it drawing the camera as its pin and the field the send gives, POST
/api/modify/preview), 4a's on a phone (over the screen). While it is open the cameras,
fields and filmed streets around stay, dimmed as in focus (16a's dimmed stickers, the
fields' one dimmed colour, the streets dimmed where the fields are
drawn; DECISIONS 2026-10-09, « « Je ne sais pas » comes first… »; participate/slide.ts
dimAround), no camera
in focus; the proposals (ghosts, their moves and fields) are hidden. Its sheet: the position ticket (as its title the
nearest named street within 50 m, under it « Position posée », « Position actuelle » or
« Déplacée de N m » and the commune, read from the loaded tiles: the basemap's roads, our
communes kept loaded by an invisible layer while the component is open; the state alone
as its title when no street is near), then the lines Forme,
Direction, Hauteur, Inclinaison (a tube or a small dome: DECISIONS 2026-10-13, questions@5)
and Exploitant, each with its answer (the
summary before « Envoyer ») and its choices directly under it, answered in place, « Je ne
sais pas » first on every line and checked when nothing else is (DECISIONS 2026-10-09,
« « Je ne sais pas » comes first… »: in an add a line left on it is sent as « je ne sais
pas », the absence of information; in « Modifier » it sends nothing and never overwrites
the camera's value, and a line whose value a choice says shows that choice pressed, not
« Je ne sais pas »): an add shows every line's choices; « Modifier » only the lines
the camera assumes (questions.ts editorAssumed: a default type or height, an unsurveyed
direction, an unknown operator; 4a-f4's height) and the ones touched, any other line a
button that unfolds it. Only the position and the direction open the map (« Viser sur la
carte › »), a paper at the bottom.
« Modifier » opens from the camera sheet, in place of « Compléter » and « Déplacer »; the
punk « ＋ Ajouter » opens its position first. Where it differs from the boards and why: §3,
« Participation (lot 3.4) ».

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|

### Participation: « ＋ Ajouter »

« Modifier »'s component (above; the classique's position screen and questions removed on
2026-10-23); `add-sent` and `add-queued` there come after its filled
sheet's « Envoyer » and « Terminer ».

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|

### « Vos contributions » and the send queue

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|
| `mine-empty` | What is stored, what never is, nothing sent to OSM; « Aucune contribution pour l’instant. » | mine.ts:10 openMine | IMPROVISED | seed empty, a sheet, « Vos contributions » | `mine-empty` | yes |
| `mine-list` | day · kind · answer · status (« en attente », « appliquée », « remplacée par une plus récente », « en conflit », « enregistrée (statistiques) »), « annuler » on pending ones, a « je ne sais pas » included (shown « enregistrée (statistiques) ») | mine.ts:87-106 | IMPROVISED | seed full, who=ana | `mine-list` | yes |
| `mine-withdraw-armed` | « annuler : confirmer » | mine.ts:45-67 | IMPROVISED | once | `mine-withdraw-armed` | yes |
| `mine-withdrawn` | « … · annulée » | mine.ts:53 | IMPROVISED | twice (writes) | `mine-withdrawn` | yes |
| `mine-withdraw-offline` | « … · impossible d’annuler hors ligne » | mine.ts:55-61 | IMPROVISED | offline after the list, twice | `mine-withdraw-offline` | yes |
| `mine-withdraw-busy` | « … · trop de demandes en une minute, réessayez dans un instant » | mine.ts:59-61 | IMPROVISED | route withdraw → 429 | `mine-withdraw-busy` | yes |
| `mine-offline` | Offline with one waiting: « 1 contribution attend encore sur ce téléphone. », its line « en attente d'envoi sur ce téléphone » with « annuler », « Hors ligne : la liste de vos envois reviendra avec le réseau. »; the network back, the lines sent go and the list comes | mine.ts:43, 74-82, 106 | IMPROVISED | offline, « introuvable » confirmed, the counter | `mine-offline` | yes |
| `queue-relogin` | Punk: a send answered 401 (the session expired): kept, nothing more sent until a login; the page asks /api/me again (signed out from then on) and the counter reads « Reconnectez-vous pour envoyer 1 contribution », a tap opening « Entrer » (no « ← Retour »), the login sending it | queue.ts:273 run, resume; participate/index.ts:333 renderCounter, the queue's listener | IMPROVISED | route /api/me → 401 once a POST /api/contributions is answered 401, « Toujours là ? », « Elle est là » | `queue-relogin` (punk) | yes |

### Account (lot « comptes »)

Board 25a (wide screen, dark); the camera sheet's frame and its phone bottom sheet. Signed
out by a simulated 401 on `/api/me` (route), the login's answer simulated where a state
needs it.

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|
| `account-sheet-visitor` | The camera sheet seen signed out (`GET /api/me` answers 401): the catalogue's own run, what its actions then do is in sheets.md and participation.md | participate/index.ts actions (idle); chips.ts punkSheet; main.ts sheetOptions (visitor); theme/punk/buttons.css | IMPROVISED (the contract's « Signed out » list, the author's request of 2026-10-11 point 3; no board draws it) | route /api/me → 401, `?cam=n1879237466` | `account-sheet-visitor` (punk) | yes |
| `account-square` | Punk signed out: under the ticket's link the sun / moon square and the account's (25a's person), two 44 px keys on their offset shadow, named « Compte : se connecter ou demander un compte » | account/index.ts:155 drawSquare; machine.ts buildTicket; theme/punk/map.css .ticket-square | 25a frames 1 and 2 (the square released; pressed while its sheet is open) | route /api/me → 401, `#16.5/48.8963/2.2382` | `account-square` (punk) | yes |

### /revue

The suivi (2026-12-26, boards V-Suivi-{sombre,clair,tel-sombre,tel-clair}): a list and the sheet of the line chosen, five tabs, both modes, on a phone one or the other (participation.md « Suivi: the page »). rev is the bench's administrator, rvw its reviewer; both enter by the privileged entry (POST /api/review/session). The register's tab keeps its punk rows below (built with the index only, not captured here). /revue's old views (« File », a camera, « Retraits », « Statistiques ») left the page with their states.

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|
| `suivi-signin` | Signed out, or a session the map opened (OpenStreetMap's, /api/session's): GET /api/review/me → 401 privileged; the logo and the name, « Entrée de l’équipe », « Réservée aux relecteur·rices et aux administrateur·rices. », the form (« Pseudonyme », « Mot de passe », « entrer »: POST /api/review/session; the page loads again once in, at the same address) | review/main.ts signInView, loginForm; review/auth.ts signIn | IMPROVISED (no board: the kit's field and button) | who=rev, routes /api/review/me → 401 privileged, /api/me → 401, `/revue` | `suivi-signin` | yes |
| `suivi-signin-error` | The same, refused (a wrong password, a pseudonym nobody has, an account neither reviewer nor administrator: one answer, which does not say which): « Pseudonyme ou mot de passe refusé. » under the form (role alert), the password emptied and focused | review/main.ts loginForm | IMPROVISED | `suivi-signin`, « ana », « mauvais », route POST /api/review/session → 401 credentials | `suivi-signin-error` | yes |
| `suivi-signin-contributor` | A contributor signed in on the map: the sign-in, « Sur la carte, vous êtes ana, qui n’est pas de l’équipe. » above the form | review/main.ts signInView | IMPROVISED | `suivi-signin`, route /api/me → ana, contributor | `suivi-signin-contributor` | yes |
| `suivi-signin-ended` | The privileged session gone meanwhile (its hours, a restart of the API, « couper l'accès »): a tab's 401 privileged brings the sign-in back, « Votre session a pris fin : entrez de nouveau. » | go/suivi/suivi.ts refresh, fail; review/main.ts signInView(ended) | IMPROVISED | who=rev, route /api/review/suivi/watch → 401 privileged | `suivi-signin-ended` | yes |
| `suivi-down` | The API out of reach from the start (GET /api/review/me fails): « Le serveur ne répond pas » and why, « réessayer », nothing else | review/main.ts down | IMPROVISED | who=rev, route /api/review/** → 502 | `suivi-down` | yes |
| `suivi-watch` | « à trancher », filled: the bar, the tabs (an administrator's five) and the figures, then the list, one row per question with its sign, its place, its day, no button in it; on a wide screen the first one's sheet beside it | go/suivi/suivi.ts watchVals; parts.html trancher | V-Suivi-{sombre,clair,tel-sombre,tel-clair} (« à trancher ») | seed full, who=rev, `/revue` | `suivi-watch` | yes |
| `suivi-watch-empty` | « à trancher » with nothing waiting: « Rien à trancher. », no sheet, no map | go/suivi/suivi.ts listState; parts.html state | IMPROVISED (the boards draw a filled list) | who=rev, no contribution, `/revue` | `suivi-watch-empty` | yes |
| `suivi-sheet` | A line chosen (a removal asked): its title and place, ‹ ›, the site's map framed on the camera and its field, who no longer sees it, what the camera carries, « retirer de la carte » (the one filled button), « la garder ». On a phone it takes the list's place, under « ← à trancher » | go/suivi/sheets.ts, carte.ts; parts.html fiche | V-Suivi-{sombre,clair,tel-sombre,tel-clair} (« suppression ») | `suivi-watch`, a tap on the removal | `suivi-sheet` | yes |
| `suivi-gone` | The address of a line decided meanwhile by someone else: « Cette ligne a été tranchée entre-temps. » in the sheet's place, the list read again | go/suivi/suivi.ts show | IMPROVISED | seed full, who=rev, `/revue?ligne=removal:n1` | `suivi-gone` | yes |
| `suivi-statistiques` | « statistiques » with nothing counted: the period, four figures (« — » where nothing was counted), « pas encore compté » in the chart's place and in the lists. Filled, its periods, the bubble and the table: bench smoke-suivi | go/suivi/stats.ts, stats.html | V-Suivi-stats-{sombre,clair,tel-sombre,tel-clair} (empty: IMPROVISED) | who=rev, no counter, `/revue?vue=statistiques` | `suivi-statistiques` | yes |
| `suivi-reviewer` | A reviewer: « à trancher » and « changements » only (« comptes », « statistiques » and « réglages » are an administrator's; their address says so) | go/suivi/words.ts tabsFor | V-Suivi-{sombre,clair,tel-sombre,tel-clair} (« à trancher ») | seed full, who=rvw, `/revue` | `suivi-reviewer` | yes |
| `suivi-error` | The API answers 500 for the tab: in the list's place why nothing came and « réessayer »; no count that was not read | go/suivi/suivi.ts read, why; parts.html state | IMPROVISED | who=rev, route /api/review/suivi/watch → 500 | `suivi-error` | yes |
| `suivi-confirm` | A gesture that takes something away says it first, in the buttons' place: the sentence, counted, « confirmer » (filled, focused) and « laisser » (Escape too: the focus back on the button) | go/suivi/suivi.ts arm, disarm; parts.html fiche | IMPROVISED (no board: the sheet's own buttons) | `suivi-sheet`, « retirer de la carte » | `suivi-confirm` | yes |
| `suivi-changes` | « changements »: what, where, by whom; « depuis votre passage · N » with « tout est vu », then « déjà vus · N » dimmed; a row per camera, account and day, each information with its sign (+ ≠ ✓) | go/suivi/suivi.ts changesVals; parts.html changements | V-Suivi-{sombre,clair,tel-sombre,tel-clair} (« changements ») | seed full, who=rev, `/revue?vue=changements` | `suivi-changes` | yes |
| `suivi-changes-empty` | « changements » with nothing for these filters: said in the list's place | go/suivi/suivi.ts listState | IMPROVISED | who=rev, route GET /api/review/suivi/changes → no entry, `/revue?vue=changements` | `suivi-changes-empty` | yes |
| `suivi-change` | A change's sheet: before (grey dashes) and after (dots) on the map, a line per information with its sign, its word, what it was and what it is, « annuler » on each, « annuler les N », the account | go/suivi/sheets.ts changeSheet; field.ts; parts.html fiche | V-Suivi-{sombre,clair,tel-sombre,tel-clair} (« changements », a line open) | `suivi-changes`, a tap on the first change | `suivi-change` | yes |
| `suivi-accounts` | « comptes »: the search, the active accounts, each with its published changes and how many were undone; on a wide screen the first one's sheet beside | go/suivi/suivi.ts accountsVals; parts.html comptes | V-Suivi-{sombre,clair,tel-sombre,tel-clair} (« comptes ») | seed full, who=rev, `/revue?vue=comptes` | `suivi-accounts` | yes |
| `suivi-account` | An account's sheet: since when, its points, its public profile, its cameras on the map, its figures, « limiter, ou bloquer », « changer son rôle », « annuler tous ses changements », « supprimer le compte » | go/suivi/sheets.ts accountSheet; parts.html fiche | V-Suivi-{sombre,clair,tel-sombre,tel-clair} (« comptes », an account open) | `suivi-accounts`, a tap on bob | `suivi-account` | yes |
| `suivi-accounts-empty` | « comptes », a search that finds nobody: said in the list's place | go/suivi/suivi.ts listState | IMPROVISED | `suivi-accounts`, « zzzz » typed | `suivi-accounts-empty` | yes |
| `suivi-settings` | « réglages »: contributions, sign-ups, names held (« oui » / « non »), the alerts' thresholds in their fields | go/suivi/suivi.ts settingsVals; parts.html reglages | V-Suivi-{sombre,clair,tel-sombre,tel-clair} (« réglages ») | who=rev, `/revue?vue=reglages` | `suivi-settings` | yes |
| `suivi-reauth` | A gesture after the password's 10 minutes: the dialog « Confirmez avec votre mot de passe », its field focused, « Confirmer » and « Annuler » (Escape cancels, said) | review/auth.ts askAgain | IMPROVISED (no board: the kit's dialog) | `suivi-settings`, route POST /api/review/suivi/settings → 403 reauth, a tap on sign-ups' other choice, « confirmer » | `suivi-reauth` | yes |
| `suivi-keys` | « réglages », « vos clés d'accès » and « dernières entrées »: none, one, several; adding (its name, what the first one changes), removing (asked first), a browser or an address that cannot | go/suivi/suivi.ts keysVals; parts.html reglages; review/passkey.ts | V-Suivi-{sombre,clair,tel-sombre,tel-clair} (« réglages ») | `web/bench/smoke-keys.mjs --captures` | — | no (its own bench) |
| `suivi-signin-key` | The entry's second step, and the dialog of a grave gesture, for an account with a key: « utiliser votre clé », asked at once; no answer, refused, too late | review/main.ts keyStep; review/auth.ts askAgain | IMPROVISED (the entry's own form, the kit's dialog) | `web/bench/smoke-keys.mjs --captures` | — | no (its own bench) |
| `review-registre` | « Registre » (`?vue=registre`, lot R1b; a reviewer's and an administrator's): « Erreurs signalées dans le registre » (h1), « N en attente · la plus ancienne : D jours », the lead « Personne ne relit les documents du registre… », one block per reported document, the oldest first (its id, « Voir le contrat » → /registre/contrat/<affaire>, its age), a box per report (what is wrong, its age, the correction as written, « Source : » a link, « Contact : … »), the decision: « Champ corrigé », « Valeur » with its hint, « Raison (gardée avec la correction) », « Accepter » · « Refuser »; under the list, what is kept | review/registre.ts; review/main.ts | IMPROVISED (no board) | who=rvw, reports seeded, `/revue?vue=registre` | — | yes, with the index |
| `review-registre-empty` | Nothing waiting: « Rien en attente », « Aucun signalement en attente. » | review/registre.ts | IMPROVISED | GET /api/review/registre → no document | — | yes, with the index |
| `review-registre-invalid` | Accepting without a field, with a value that does not fit (« Valeur non reconnue. AAAA-MM-JJ ou JJ/MM/AAAA. ») or without a reason; the API's 422 value, 409 decided, 404 unknown_report: said under the form (role alert), the focus on the field | review/registre.ts; review/registre-value.ts; review/say.ts | IMPROVISED | a date valued « deux cent mille » | — | yes, with the index |
| `review-registre-decided` | After a decision: « Correction acceptée : date de <id>, appliquée à la prochaine construction du registre. » or « Signalement refusé : <id> reste tel quel. »; the list again, the h1 focused; the journal « a accepté une correction du registre (date) · <id> » under « Décisions » | review/registre.ts; review/journal.ts | IMPROVISED | accept a date | — | yes, with the index |

### Errors

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|
| `error-meta-missing` | tiles/meta.json missing or unreadable: « Chargement » gives way to « Les données de la carte n’ont pas pu être chargées. » and « réessayer » (the page again, 44 px), centred on `--bg`, `role="alert"`; nothing else is built | main.ts (metaRead); loading.ts failFirstLoad; go/chargement/chargement.css .go-ldf | IMPROVISED (no board: lot E) | route meta.json → 404 | `error-meta-missing` | yes |
| `missing-page` | An unknown `?page=`: « introuvable » in the page host, « le projet »'s vocabulary (breadcrumb « accueil › introuvable », the title), « Cette page n’existe pas. », « la carte → » (the bare map). The same screen, its own sentence, for a camera, a commune or a profile not found (`mountMissing(host, ctx, kind)`, for the views of those lots to call) | go/pages/missing.ts; go/pages/legal.ts | IMPROVISED (no board: lot E) | — | `missing-page` | yes (camera, commune, profile: once their views call it) |
| `error-tiles` | Some tiles do not come (ours or the basemap's): asked for again by themselves, then said over the map, in the legend's frame, « Une partie de la carte n’arrive pas : le réseau manque, ou le site est occupé. » and « réessayer »; tried again after 8 s, then less and less often, a minute at most, and at once when the network comes back or the tab is looked at again, the words gone once everything is there. Each failure has the map draw one frame: MapLibre says it is ready in a frame alone, and draws none for a tile that failed | tilewatch.ts; go/shell.ts lost | IMPROVISED | route detail, streets, admin .pmtiles → 500 | `error-tiles` | yes |
| `error-api-down` | API unreachable: no « ＋ Ajouter », no proposals; the sheet still offers participation (a send would wait in the queue) | participate/index.ts:93-100; proposals.ts:190 | IMPROVISED | route /api/** aborted | `error-api-down` | yes |
| `error-offline-map` | Offline, the map moved where nothing is kept: « hors ligne » under the top bar, and « Cette partie de la carte n’est pas gardée » in place of `error-tiles`' words, with « voir <the commune> » when one is kept (map.md 1.11) | tilewatch.ts; offline/index.ts | G-Sansreseau-tel (the bar), the rest IMPROVISED | offline, z18 elsewhere | `error-offline-map` | yes |
| `error-rate-send` | A send answered 429: « Merci, c'est enregistré. », the item stays in the queue (counter), tried again every 15 s | queue.ts:190 run; participate/index.ts:425 | IMPROVISED | route POST /api/contributions → 429 | `error-rate-send` | yes |
| `error-send-refused-500` | A contribution on a built add whose add the database does not hold (after a reset): the API fails with 500 (TypeError, `pipeline/lacarte/api/app.py:695` `target = add[0]`), the queue keeps it for ever — a defect | queue.ts:190 run | IMPROVISED | seed empty, cadd000010000, « Elle est là » | `error-send-refused-500` | yes |

### « Mes caméras » (lot U)

Punk only (`src/profile/cameras.ts`, `collection.ts`), a section of the account's screen
under its switches: « Mes caméras ↓ », 26a's « Comment on compte ? ↓ » key, unfolds 25b's
grid paper. Test data, unless the row says otherwise: punk; route: profile-mock with its
fuller collection (COLLECTION: the board's journal on CI cameras, a dome checked on site and
published on OSM's live server, an unknown kind's shape waiting, an add the review refused),
the account square on `#17.6/48.8963/2.2386`, « Mes caméras » tapped.

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|

### Welcome (V-Accueil)

Surveillance Go (`src/go/accueil/`, the shell's modal host at `?accueil`). Test data:
`#16.5/48.8963/2.2382`, a device that has not seen it (`lacarte.welcome` absent).

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|
| `welcome-first` | A first visit: the dialog over the map under the shell's bar (a phone: the whole screen), the logo, « Surveillance Go », « Surveillez-les tous ! », the search, « autour de moi », « caméras référencées » and the count (« non lu » without the tables), « + ajouter une caméra », « créer un compte », « kesako ? »; the focus in the dialog; closed by ✕, Escape or a click beside it, the visit kept (`lacarte.welcome`) | go/accueil/accueil.ts, template.html, accueil.css; go/accueil/visit.ts; main.ts | V-Accueil, V-Accueil-tel | the map opened on a fresh device | `welcome-first` | yes |
| `welcome-reopened` | `?accueil` asked on a device that has seen it: the same dialog | go/views.ts (route accueil) | V-Accueil | `/?accueil` | — | yes, without a capture of its own: `welcome-first`'s screen |

### The register (lots R0 and R1a)

Every state of the register below (this section to the end) exists only in a build with the
index (`SITE_INDEX=on`, register.md's opening); without it a `/registre…` address opens the
map at `/`.

`registre.html` (1.12). Mockups: the direction mockups (wide, the product owner's files, not in
the repository): « Registre », « Registre-chiffres », « Commune-grand », « Documents-grand »,
« Autorisations-grand »; the phone has no current board (the wide view in one column; the phone
mockup « Filtres » for the filters' sheet only). Test data: the pilot export built by
`lacarte-registre importer-pilote` then `construire` (Île-de-France, the Rhône and the
Bouches-du-Rhône; not the CI extract), Mions 69283, Lyon 69123, Paris 75056, Saint-Denis 93066,
Ampuis 69007. Captured at 960 × 581 and 390 × 845, scale 2, light and dark, and at 1280 beside the
mockup's render, outside the repository (no bench script yet: « — »).

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|
| `reg-not-found` | A path the register does not answer: « PAGE INTROUVABLE », « Le registre → » | registre/vues/introuvable.ts; registre/routes.ts route | IMPROVISED | `/registre/rien` | — | yes |
| `reg-load-error` | A view's code or file that does not arrive: one sentence, « Rechargez-la, ou revenez au registre » | registre/modale.ts afficher | IMPROVISED | a file of `/data/registre/` missing | — | yes |
| `reg-unread-line` | Under a list that holds decrees: the line on decrees read by a program and « 34 arrêtés n'ont pas pu être lus entièrement → » (to the coverage page) | registre/vues/registre.ts; registre.html | IMPROVISED (DECISIONS 2026-10-28) | `/registre/?t=aut` | — | yes |
| `reg-coverage` | « Ce que couvre le registre »: the last update, the sources' table (documents until, collected on; a source dated by its year says so), each département's state (collected since, not yet, impossible and why, documents asked for) | registre/vues/couverture.ts; registre/collecte.ts | IMPROVISED (no board: DECISIONS 2026-10-28) | `/registre/couverture` | — | yes |
| `reg-coverage-unread` | Its `#non-lus` part: « 34 arrêtés n'ont pas pu être lus entièrement », the counts by reason (« lecture non publiée : sous le seuil de justesse » too: an act of the national collection whose kind is below the publication threshold in its département, R4), the line on decrees read by a program, each decree (date, id, commune, what failed, its source) | registre/vues/couverture.ts | IMPROVISED | `/registre/couverture#non-lus` | — | yes |
| `commune-docs-filtered` | A commune's documents filtered (type, who — la mairie, État, entreprises et commerces, nom non publié —, year), the path keeping them (`?t=aut&qui=n`) | registre/vues/documents.ts | partly IMPROVISED: Documents-grand, « État » added | `/registre/commune/69283/documents?t=aut&qui=n` | — | yes |
| `commune-docs-unread` | A decree not read entirely in the list: « — », what failed and « source » under the figure | registre/vues/documents.ts | IMPROVISED | `/registre/commune/69123/documents?t=aut` | — | yes |
| `commune-docs-empty` | A commune with no document: « Le registre n'a aucun document pour cette commune. » | registre/vues/documents.ts | IMPROVISED | `/registre/commune/69172/documents` | — | yes |
| `commune-aut-shared` | A drone decree that names several communes: « partagé avec N communes », each commune a link, « Sur la carte → » | registre/vues/autorisations.ts | partly IMPROVISED: the 12th pass's rule | `/registre/commune/69283/autorisations` | — | yes |
| `commune-aut-dossier` | A dossier's path: its row selected and shown, the panel on it (a private dossier past the 15th unfolds the list) | registre/vues/autorisations.ts | partly IMPROVISED | `/registre/commune/69123/autorisations/69-20110354` | — | yes |
| `commune-aut-not-collected` | A département whose decrees are not collected: the introduction says so, no figure (a missing figure is not zero), the panel at rest « Arrêtés non collectés » with the coverage page's link | registre/vues/autorisations.ts; registre/collecte.ts | IMPROVISED (DECISIONS 2026-10-28) | `/registre/commune/93066/autorisations` | — | yes |
| `commune-aut-impossible` | Collecting impossible: why (Paris: the préfecture's site blocks reading by a program; Essonne: closed to robots) and that the documents were asked for | registre/vues/autorisations.ts; registre/collecte.ts | IMPROVISED | `/registre/commune/75056/autorisations` | — | yes |
| `commune-aut-unread` | A mairie's decree with an unreadable count: in the dossier's table with « — », out of the frieze, counted in the decrees and not in the cameras, its panel says why | registre/vues/autorisations.ts | IMPROVISED | `/registre/commune/69044/autorisations` | — | yes |
| `commune-aut-one` | One decree: the singular everywhere (« Cet arrêté figure aussi parmi le document d'Ampuis. ») | registre/vues/autorisations.ts | IMPROVISED | `/registre/commune/69007/autorisations` | — | yes |
| `commune-request` | « Demander à la préfecture / à la mairie »: the dialog with the request's text to copy, Escape closes it and gives the focus back | registre/demande.ts | partly IMPROVISED: the prototype's | `/registre/commune/69283/autorisations`, « Demander à la préfecture » | — | yes |
| `commune-ess-no-document` | A commune with no document has no file since lot R3 (a file per commune with a document, DECISIONS 2026-10-30): its four tabs say « Page introuvable », as a buyer or a company the register does not hold; no link leads there (its name has no reference) | registre/commun.ts | IMPROVISED | `/registre/commune/69182` | — | yes |
| `commune-ess-map-not-cut` | A commune whose map is not cut (the build's `carte.decoupee`): « La carte de <commune> », a sentence in the frame, no pause button nor attribution, nothing asked | registre/vues/commune.ts | IMPROVISED | `/registre/commune/95176` | — | yes |
| `commune-ess-no-webgl` | A device without WebGL 2: « La carte de <commune> ne peut pas s'afficher sur cet appareil. » in the frame | registre/vues/commune.ts | IMPROVISED | a browser without WebGL 2 | — | no (not on the bench's browsers) |
| `commune-ess-share` | « Partager l'image »: a 1200 × 630 image of the commune's figures drawn in the browser, downloaded | registre/vues/commune-outils.ts | partly IMPROVISED: the prototype's | `/registre/commune/69283`, « Partager l'image » | — | yes |
| `commune-ess` | A commune's essentials: its head and tabs, the lead (« En juin 2026, la préfecture a autorisé 154 caméras à la mairie de Mions. 125 filment la rue. La carte n'en connaît que 10. »), the four figures, the tilted map (after the content; turning, the pause button; its legend and attribution), « Où sont les 118 autres ? », what the préfecture authorises, the shops, the money (« 415 000 € de contrats depuis 2021 », the envelope's line), the frieze, the territory's table, what happened, the documents not found, the panel | registre/vues/commune.ts; registre/carte3d.ts | Commune-grand | `/registre/commune/69283` | — | yes |
| `commune-docs` | A commune's documents: its head and tabs, the filters, the table (date, document, who, amount or cameras), the panel, the downloads | registre/vues/documents.ts; registre/commun.ts | Documents-grand | `/registre/commune/69283/documents` | — | yes |
| `commune-aut` | A commune's authorisations: the introduction and « Dernier recueil lu », the four figures, the mairie's dossier (its steps, its table, what it allows, before the first published decree), the shops and companies, the drones and other devices, the panel | registre/vues/autorisations.ts | Autorisations-grand | `/registre/commune/69283/autorisations` | — | yes |

### The register (lot R1b)

Mockups: the direction mockups kept in `design/registre/maquettes/` (CarteTemps-grand,
Contrat-grand, Entreprise-grand, Acheteur-grand, Departement-grand, Glossaire), their renders in
`design/registre/captures/` (1 280 px, light and dark). Test data: the CI extract of the pilot
(`tests/fixtures/registre/`, `lacarte-registre importer-pilote` then `construire --sans-corrections`): it has no
period of flight, no duration, no offer and no linked buyer, so the states that need them were
seen on synthetic data in the tests only (« synthetic »). Compared with the captures at 1 280 and
390, light and dark, in a cloud session; the captures beside the boards on the real data are the
owner's machine's to make (« — »).

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|
| `reg-not-found-subject` | A page whose subject the register does not hold (a département code, a SIREN, an affaire): « PAGE INTROUVABLE », « Le registre → » | registre/donnees.ts Absent; registre/modale.ts afficher; registre/vues/introuvable.ts | IMPROVISED | `/registre/entreprise/000000000`, `/registre/departement/00`, `/registre/contrat/nexistepas` | — | yes |
| `reg-carte-no-hours` | A slot whose act states no hours: dashed bar, the lowest volume, « horaires non précisés dans l'arrêté » | registre/vues/carte.ts; registre/carte3d.ts volumeHeight | IMPROVISED (the owner's rule) | web/tests/registre-carte.test.ts | — | yes |
| `reg-carte-not-deduced` | Acts without a drawn zone (lot R4.2): « · N sans zone tracée », each row « zone non lue (plan annexé) » or « zone non lue », never its ref; on the map the dotted edge and its label | registre/vues/carte.ts; pipeline drones.py | IMPROVISED (DECISIONS 2026-10-28) | tests/test_registre_drones.py (none in the extract's communes) | — | yes |
| `reg-carte-empty` | No slot: no frieze, « Aucun créneau de vol · 0 », the list says why (« … (2 arrêtés). Voir les autorisations → », the département not collected, or no act) | registre/vues/carte.ts | IMPROVISED | `/registre/commune/69283/carte` | — | yes |
| `reg-contrat` | A contract's record: its path (call for tenders → contract → modifications, more than two in one step → « Fin prévue », dashed, « (calculée) »), the four figures, « Contrat précédent » and « Appel d'offres suivant », « Ce que dit le contrat », the money line, Sources, « Copier la référence », « Signaler une erreur », the panel | registre/vues/contrat.ts, contrat-outils.ts; pipeline parcours.py | Contrat-grand | `/registre/contrat/21690283300013202520240600_32323500` | — | yes |
| `reg-contrat-date` | A contract whose date is to be checked: « ? » beside the date, explained in the panel at rest | registre/vues/contrat.ts | IMPROVISED (DECISIONS 2026-10-28 « Discreet mentions ») | `/registre/contrat/216902833000132020_32323500` | — | yes |
| `reg-contrat-ao-awaited` | A call for tenders whose contract is not yet published (last 18 months): « pas encore publié » | registre/vues/contrat.ts | Contrat-grand (one template, four kinds) | `/registre/avis/avis-26-71981` | — | yes |
| `reg-contrat-ao-not-found` | A call for tenders with no contract found, with its result: « non retrouvé » | registre/vues/contrat.ts | Contrat-grand | `/registre/avis/avis-20-142345` | — | yes |
| `reg-contrat-ao-probable` | A call for tenders with a probable contract: the contract step and « Le contrat qui a suivi → », each with its « ? » | registre/vues/contrat.ts | IMPROVISED | web/tests/registre-contrat.test.ts (synthetic) | — | yes |
| `reg-contrat-sub` | A subsidy: the giver, the amount, « nom non publié » with the commune linked on a row of its own, the financed contract when there is one | registre/vues/contrat.ts | Contrat-grand | `/registre/subvention/detr-69-2025-6` | — | yes |
| `reg-contrat-aut` | A decree without a commune: its département, why it was not read entirely, the line on decrees read by a program, « Voir l'arrêté » | registre/vues/contrat.ts | Contrat-grand | `/registre/arrete/75-2025-06-19-00003` | — | yes |
| `reg-contrat-aut-commune` | A decree attached to a commune: the address replaced by its commune's Autorisations at its dossier, the record never drawn | registre/vues/contrat.ts donnees | IMPROVISED (DECISIONS 2026-10-29) | `/registre/arrete/69-20083026` | — | yes |
| `reg-contrat-corrige` | A document corrected in /revue: under « Ce que dit … », « Corrigé le <date> », the field and the value read now, « publié par la source : » and its value struck | registre/corrige.ts; registre/vues/contrat-outils.ts | IMPROVISED (DECISIONS 2026-10-29) | web/tests/registre-corrige.test.ts; a local data/registre/corrections.yaml | — | yes |
| `reg-panel-corrige` | A corrected document's row hovered, focused or touched: the panel's rich line « Corrigé le <date> », the field, the value read now and the source's struck (Autorisations, Documents, the register's list) | registre/vues/socle.html (det.corr); registre/corrige.ts | IMPROVISED (DECISIONS 2026-10-29) | a local data/registre/corrections.yaml (a decree of Mions corrected) | — | yes |
| `reg-row-phone-links` | On a phone, a document's row touched: it unfolds with « Voir l'arrêté (recueil de la préfecture) » or « Source officielle → », and « Signaler une erreur », 44 px targets; folded, the links are not rendered; hidden on a wide screen (the panel has them) | registre/vues/documents.ts, autorisations.ts; registre.css (td.liens-tel) | IMPROVISED (DECISIONS 2026-10-29) | `/registre/commune/69283/documents`, 390 px, a row | — | yes |
| `reg-signaler` | « Signaler une erreur »: the dialog over the page (« Document <id> », the line on reading by a program, nine choices, the correction, the source, the contact, what the site keeps and « Confidentialité », Envoyer · Annuler); Escape or Annuler gives the focus back | registre/signaler.ts | IMPROVISED (no board) | a panel's « Signaler une erreur », or `/registre/<type>/<affaire>?doc=<id>#signaler` | — | yes |
| `reg-signaler-sent` | Sent: « Merci : votre signalement est enregistré. Il sera relu avant d'être appliqué au registre. », Fermer | registre/signaler.ts | IMPROVISED | the API answering 201 | — | yes |
| `reg-signaler-refused` | Not sent, said in the form (role status): nothing chosen or written, too many reports (429), closed (403 closed), a source or a contact refused (422), any other failure | registre/signaler.ts issue | IMPROVISED | web/tests/registre-signaler.test.ts | — | yes |
| `reg-entreprise` | A company: its lead, four figures, the money year by year with the money line, « En cours aujourd'hui : N contrats » and « Ses plus gros contrats », « Ce qui ressort » (facts only), its customers by département and sortable, « Contrats signés à plusieurs », « Ses contrats »; the panel sticky under the tabs | registre/vues/entreprise.ts, entreprise-outils.ts; pipeline entreprise.py | Entreprise-grand (without its scatter) | `/registre/entreprise/431903954` | — | yes |
| `reg-entreprise-detail` | The panel filled by a year, a contract or a customer (hovered, focused or touched) | registre/vues/entreprise-outils.ts | Entreprise-grand | the same, a bar | — | yes |
| `reg-entreprise-ends-unknown` | No duration published: « En cours aujourd'hui : non connu », « N contrats n'ont pas de durée publiée » | registre/vues/entreprise-outils.ts | IMPROVISED | `/registre/entreprise/431903954` (extract) | — | yes |
| `reg-entreprise-sole-trader` | A sole trader: no page (the build serves none, its address is « PAGE INTROUVABLE »); wherever a document names it, « entreprise individuelle, nom non publié », no link, no SIREN (the build's token `ei`), in no ranking, seller list nor export | registre/corpus.ts (entName, entHref); pipeline regles.py masquer_ei | IMPROVISED (DECISIONS 2026-10-29) | tests/test_registre_ei.py (two companies of the extract made sole traders); web/tests/registre-ei.test.ts | — | yes |
| `reg-entreprise-one` | The single cases in words: every contract counted, every contract shared, no modification, one customer | registre/vues/entreprise-outils.ts | IMPROVISED | web/tests/registre-entreprise.test.ts | — | yes |
| `reg-acheteur` | A buyer: its tag, title and lead, four figures and the money line, the frieze with its legend, the sortable contracts, « Qui vend ici », the calls for tenders, « Aussi : <linked buyer> », the panel | registre/vues/acheteur.ts, acheteur-outils.ts | Acheteur-grand | `/registre/acheteur/256900994` | — | yes |
| `reg-acheteur-no-duration` | No published duration: a mark at the signature, not a bar; « La durée de ces contrats n'est pas publiée… » | registre/vues/acheteur.ts | IMPROVISED | `/registre/acheteur/256900994` (extract) | — | yes |
| `reg-acheteur-out-of-total` | Mixed, central or to-check contracts named outside the total (the figure's label, « i », the seller's note) | registre/vues/acheteur-outils.ts total | Acheteur-grand (mixed) / IMPROVISED | `/registre/acheteur/256900994` | — | yes |
| `reg-acheteur-none-counted` | No counted contract: « — », « aucun contrat compté dans les totaux » | registre/vues/acheteur.ts | IMPROVISED | web/tests/registre-acheteur.test.ts | — | yes |
| `reg-acheteur-no-ao` | No call for tenders: no table, « aucun appel d'offres trouvé au BOAMP » | registre/vues/acheteur.html | IMPROVISED | `/registre/acheteur/256900994` (extract) | — | yes |
| `reg-acheteur-commune` | A buyer that is a commune: the address replaced by its commune's page, nothing drawn | registre/vues/acheteur.ts donnees | IMPROVISED (DECISIONS 2026-10-29) | `/registre/acheteur/216900910` → `/registre/commune/69091` | — | yes |
| `reg-departement` | A département: crumbs, name, its line (code, communes, collection), the lead, four figures, intercommunalities (a row unfolds on its communes), every commune with a filter by name (accents ignored), who sells and who buys with the money line, each year; the panel | registre/vues/departement.ts, departement-outils.ts | Departement-grand | `/registre/departement/69` | — | yes |
| `reg-departement-ic` | `?ic=<code>`: that intercommunality unfolded and scrolled to | registre/vues/departement.ts | Departement-grand | `/registre/departement/69?ic=246900575` | — | yes |
| `reg-departement-filter` | The filter: « N communes trouvées », or « Aucune commune du Rhône de ce nom… » | registre/vues/departement.ts | Departement-grand | `/registre/departement/69`, « ecully » | — | yes |
| `reg-departement-out` | A buyer or company none of whose contracts counts: « — » for the amount, « Contrats hors des totaux N » in the panel | registre/vues/departement-outils.ts | IMPROVISED | `/registre/departement/69`, Préfecture de Région | — | yes |
| `reg-departement-not-collected` | Decrees not collected: the lead says so, « — » for authorisations and drones, no bar, the panel at rest with the coverage link | registre/vues/departement.ts; registre/collecte.ts | IMPROVISED (DECISIONS 2026-10-28) | `/registre/departement/93` | — | yes |
| `reg-departement-impossible` | Collection impossible: why and that the documents were asked for; no commune, no contract: one muted line each | registre/vues/departement.ts; registre/collecte.ts | IMPROVISED | `/registre/departement/75` | — | yes |
| `reg-departement-no-file` | A département of the coverage with no document (no file built): the same page, empty, with its collection state | registre/vues/departement.ts donnees | IMPROVISED | `/registre/departement/91` | — | yes |
| `reg-glossaire` | « Les mots du registre »: 56 words in alphabetical order, the sticky index, the filter, each word's definition and « Exemple : … → » | registre/vues/glossaire.ts, glossaire-mots.ts | Glossaire | `/registre/glossaire` | — | yes |
| `reg-glossaire-filter` | A filter typed (word or definition, accents and case ignored): « N mots trouvés », the index and the list narrowed | registre/vues/glossaire.ts | Glossaire | `/registre/glossaire`, « prefecture » | — | yes |
| `reg-glossaire-none` | « Aucun mot ne correspond. Essayez un mot plus court. » | registre/vues/glossaire.html | Glossaire | `/registre/glossaire`, « zzzz » | — | yes |
| `reg-glossaire-anchor` | Opened at or reached by `#g-<mot>`: the word scrolled to, marked, focused; a filter that hid it cleared | registre/vues/glossaire.ts | IMPROVISED | `/registre/glossaire#g-accord-cadre` | — | yes |

### The register v2 (2026-10-30)

Mockups: `design/registre/v2/maquettes/` (V2-Sommaire, V2-Liste, V2-Entreprise, V2-CarteDrones,
V2-Types, V2-Partage, V2-Tel-Sommaire, V2-Tel-Entreprise) and their captures (1 440 × 900, 390 ×
844, light and dark); the content of each fiche is still the R1 boards' (above). Test data: the
pilot's build (Serfim T.I.C. 431903954, Lyon 69123, Mions 69283, the Rhône, Sytral 256900994),
captured at 1 440 × 900, 1 280 × 800 and 390 × 844, light and dark, beside the boards, outside the
repository. The R1 states above hold inside the frame unless replaced here.

| State | Description | Code | Mockup | Test data | Capture | Reachable |
|---|---|---|---|---|---|---|
| `reg2-modal` | A register page over the map on a wide screen: the frame 56 px from the sides and 24 px from the top and bottom, its shadow the open fiche's type's colour; the map inert | registre/modale.ts; cadre.css | V2-Sommaire, V2-Entreprise | `/registre/entreprise/431903954` | — | yes |
| `reg2-sheet` | The same on a phone: the sheet under 44 px of map (64 above the summary), its handle; « ‹ <up one step> », « Partager » on a fiche, the theme, ✕ | registre/modale.ts | V2-Tel-Sommaire, V2-Tel-Entreprise | the same at 390 px | — | yes |
| `reg2-sheet-low` | The handle touched or dragged: the sheet at half the screen, the map above; dragged far down: the register closes | registre/modale.ts | IMPROVISED (the boards draw the handle only) | any page at 390 px | — | yes |
| `reg2-closed` | ✕, Escape, or « ← Carte » with no step before: the map again at its own address (from Drones et algorithmes, where that view left it), the focus where it was; the back button reopens the register | registre/hote.ts; url.ts | IMPROVISED | from the map, a door, then Escape | — | yes |
| `reg2-back` | « ← Retour »: the register's previous step, its filters, section and scroll | registre/modale.ts; hote.ts | IMPROVISED (the boards draw « ← Carte ») | a fiche, then another, then « ← » | — | yes |
| `reg2-one-modal` | The register opened while the welcome, a legal page or the account is open: they close, the register alone with the focus; « Signaler une erreur » from it: the dialog above, the register inert | registre/modale.ts; registre.css | IMPROVISED | `web/bench/smoke-registre.mjs` | — | yes |
| `reg2-row-chosen` | A row chosen: its ground, its type's bar at its left, `aria-selected`; the panel in view, its outline flashed once | vue.ts; cadre.css | IMPROVISED | a decree of Mions | — | yes |
| `reg2-doors` | « Le registre → » on the row of « Filtres et légende » in the ticket; « Voir dans le registre » in a commune's or a département's sheet when the register holds its page | registre/hote.ts; areapunk.ts; main.ts | IMPROVISED (the boards draw no door) | `/?insee=69283` | — | yes |
| `reg2-summary` | The summary: the cut-out title, the coverage and update line, the search, the four families with their counts (each a list), « Comment lire le registre », the update and the decrees not read | registre/vues/sommaire.ts | V2-Sommaire, V2-Tel-Sommaire | `/registre/` | — | yes |
| `reg2-search` | Typed: the results grouped by type, each a typed link, « Les N → » to the list filtered by the same words | registre/vues/sommaire.ts; listes.ts | V2-Sommaire | `/registre/?q=mions` | — | yes |
| `reg2-search-off` | The search API does not answer: the names found (listes.json) if any, then « recherche indisponible » and the départements' list | registre/vues/sommaire.ts | IMPROVISED | the API stopped | — | yes |
| `reg2-list` | A list: the rail, its title, « classer par » with the rank, the filters with their counts, the rows (the pictogram alone), « Afficher plus », the CSV; the detail panel on the right, a document's « Voir l'arrêté » (or its source) and « Signaler une erreur » in it | registre/vues/liste.ts; listes.ts | V2-Liste | `/registre/entreprises`, `/registre/arretes?dep=69` | — | yes |
| `reg2-list-docs-loading` | A list of documents while its page is asked: « Chargement de la liste… » under the heads, no row | registre/vues/liste.ts | IMPROVISED | `/registre/contrats`, a slow API | — | yes |
| `reg2-list-docs-off` | The search API does not answer a list of documents: « La liste n'a pas pu être chargée. Réessayez. », no « Afficher plus » | registre/vues/liste.ts | IMPROVISED | `/registre/contrats`, the API stopped | — | yes |
| `reg2-fiche` | A fiche: its type's sticker, its name cut out, its identity; the band stuck at the top with its sections (the one read marked) and « Partager »; the sections in order, numbered; the panel on the right | vues/socle.html; vue.ts | V2-Entreprise | Serfim T.I.C., Lyon, Mions, Sytral, the Rhône | — | yes |
| `reg2-detail-drawer` | On a phone, something touched: the detail rises as a drawer with its ✕; at rest no panel | vues/socle.html; registre.css | V2-Tel-Entreprise (08b) | a year of Serfim at 390 px | — | yes |
| `reg2-share` | « Partager »: on a wide screen a window (« Copier le lien », « Copier le texte » when the build wrote one, the image when the build made it); on a phone a drawer (« Partager… » when the device has a share sheet, « Copier le lien »); the link keeps the section; « Lien copié » | registre/partage.ts | V2-Entreprise (share), V2-Tel-Entreprise | Serfim's band | — | yes |
| `reg2-carte` | Drones et algorithmes: the register a panel on the right, the map live and tilted, its outline and drone volumes, « 3D », ↺, ↻, N, the legend (volume, hatching, dotted edge), « Jours de vol autorisés »; the map's own panels put away | registre/vues/carte.ts; drones.ts | V2-CarteDrones | `/registre/commune/69123/carte` | — | yes |
| `reg2-carte-chosen` | A volume pointed at: a thin ink outline; chosen: full, a thick ink outline, its label, the others aside, its week full of ink on the chart, the decree's detail in the panel (places, slots, service, purpose, devices, the zone's status, act, page) | registre/vues/carte.ts; drones.ts | V2-CarteDrones | a Lyon slot | — | yes |
| `reg2-carte-week` | A day of the calendar clicked (or chosen with the arrows and Enter; `?jour=`; `?mois=` and `?semaine=` still read): the map (that day's sectors and their labels, « … ce jour »), the list (« Mer. 4 nov. 2026 · 1 arrêté ») and the sentence under the calendar filtered to it, its cell outlined in pink; the tickets and the kinds' counts keep the whole period's, as the board; « Toute la période » | registre/vues/carte.ts | Drones-Paris-B-calendrier (Ju's, lot R4.2) | `/registre/commune/75056/carte?jour=2026-11-04` | — | yes |
| `reg2-carte-calendar` | « Jours de vol autorisés »: a cell per day, a column per week from 1 January 2024 to today's week, darker by the acts that authorise a flight that day (their read `jours`, a slot's days), the legend « aucun / 1 arrêté / 3 / 4 ou plus / jour choisi »; a day hovered or reached by the keyboard says its sentence | registre/vues/carte.ts; carte-outils.ts `joursComptes`, `grilleSemaines` | Drones-Paris-B-calendrier | `/registre/commune/75056/carte` | — | tests/registre-carte-jours.test.ts |
| `reg2-carte-calendar-phone` | The calendar on a phone: a row of 31 cells per month, the latest month on top, in its own box scrolling vertically | registre/vues/carte.ts; carte-outils.ts `grilleMois` | IMPROVISED (brief R4.2 § 4; no phone board) | a phone, `/registre/commune/75056/carte` | — | tests/registre-carte-jours.test.ts |
| `reg2-carte-sector` | A cited sector: its shape hatched in the drones' blue over a light blue at 22 %, under the cameras' fields and the filmed streets; every sector of the period at once, a chosen day's only; its label « secteur cité · … » for a chosen day or act; « Voir sur la carte » in the panel frames it | registre/drones.ts; vues/carte.ts | Drones-Paris-B-calendrier | the 4 Nov 2026 act with its places (a fixture with its places) | — | yes |
| `reg2-carte-not-read` | Acts without a drawn zone in the period: the commune's edge dotted in the drones' blue (in place of its ink line) and a label on the boundary, along it, in the free part of the map, « zone non lue · N arrêtés » (« … ce jour » on a day); a click on either keeps the list to them (« N arrêtés sans zone tracée », « Tous les arrêtés »), pressed again it lets go | registre/drones.ts `poseBord`; vues/carte.ts | Drones-Paris-B-calendrier | `/registre/commune/75056/carte`, the label | — | yes |
| `reg2-carte-act-not-drawn` | The panel of an act without a drawn zone (panneau.png): its day and hours, « Préfecture de police, arrêté n° … du … », « Où » (« Secteur cité : … » with « Voir sur la carte », « Zone : 3 périmètres sur des plans annexés à l'arrêté, que le registre ne lit pas »), then Motif, Service, Finalités, Caméras (« 6, soit 2 par périmètre »), « Horaires » when not published, the source and « Signaler une erreur »; each line only when its field is published | registre/vues/carte.ts; carte-outils.ts | Drones-Paris-panneau | `/registre/commune/75056/carte?jour=2026-11-04&acte=75-2026-11-03-00006` | — | tests/registre-carte-jours.test.ts |

### The register v2.3 (2026-10-31)

Test data: the national build of 2026-10-31 (`lacarte-registre construire`), the gate's CI extract
for the map.

| State | What it shows | Where | Mockup | How to see it | Capture | Checked |
|---|---|---|---|---|---|---|
| `reg2-list-dep-menu` | A list's « Départements » button and its menu: a search, the four with the most rows, every département by number with its count and box, « Tout effacer », « Voir N … »; a sheet from the bottom on a phone | registre/vues/liste.ts, liste.html | liste-communes-menu-departements (Ju's) | `/registre/communes`, the button | captures/apres | yes |
| `reg2-list-dep-chips` | The départements chosen as chips under the bar, each with its ✕, « Tout effacer » | registre/vues/liste.ts | liste-communes-filtree (Ju's) | `/registre/communes?dep=69` | captures/apres | yes |
| `reg2-list-sort-menu` | « classer par » and its menu of orders | registre/vues/liste.ts | liste-communes-* (Ju's) | `/registre/contrats`, the button | captures/apres | yes |
| `reg2-list-panel-row` | A list of names' row in the panel: its type and département, name, figures as tiles, « Ouvrir la fiche → », its drones' door, « Voir sur la carte », the keys' line | registre/vues/liste.ts; socle.html panneau | liste-communes-* (Ju's) | `/registre/communes`, a row hovered | captures/apres | yes |
| `reg2-list-row-reopened` | A list opened from a fiche's breadcrumb: the fiche's row marked and scrolled to | registre/vues/liste.ts (`?ligne=`) | — | `/registre/communes?ligne=69290` | — | smoke |
| `reg2-band-doors` | A fiche's band: its sections, then its doors (« Drones et algorithmes », « Fiche ») with their pictograms | registre/vues/commune-outils.ts; socle.html | — | `/registre/commune/69290` | captures/apres | yes |
| `reg2-carte-folded` | Drones et algorithmes on a wide screen: the legend a ticket « Légende » beside the commands, the calendar a band with the chosen day's sentence (« Replier le calendrier » unfolded) | registre/vues/carte.ts | drones-zone-choisie (Ju's) | `/registre/commune/69123/carte` | captures/apres | yes |
| `reg2-carte-left` | The register closed over the drone view: the map tilted with its volumes, a ticket « Quitter la vue drones » | registre/vues/carte.ts | — | the drone view, ✕ | — | smoke script |
| `map-ticket-doors` | The map's ticket: under its squares, « Filtres et légende » on paper and « Le registre » in pink | machine.ts; theme/punk/map.css | — | `/` | captures/apres | yes |

### The register v2.4 (2026-10-31)

Test data: the national build of 2026-10-31 with the communes' boxes (`lacarte-registre collecter
--source communes`, then `construire`); the gate's CI extract for the map, its region widened to
France for the framing's check.

| State | What it shows | Where | Mockup | How to see it | Capture | Checked |
|---|---|---|---|---|---|---|
| `reg2-carte-framed` | Drones et algorithmes framing its commune from the commune's box, whatever it holds (zones, no act, a département not collected), opened by its address or reached in the site, in light and dark: the commune in the part of the map left free (the map's padding), outlined, tilted (50° wide, 35° phone), framed once | registre/vues/carte.ts; drones.ts `ecran`, `zoomIncline` | V2-CarteDrones | `/registre/commune/94081/carte`, `/registre/commune/69149/carte`, `/registre/commune/69123/carte` | captures/apres | smoke, survey |
| `reg2-carte-zone-free` | A zone chosen, then « Voir sur la carte »: the zone whole above the sheet on a phone, beside the panel on a wide screen, the camera above the tallest volume | registre/vues/carte.ts | drones-zone-choisie (Ju's) | `/registre/commune/69123/carte?acte=69-2026-10-05-00003`, « Voir sur la carte » | captures/apres | smoke, survey |
| `reg2-carte-turning` | The slow turn at the opening (one turn in 90 s), stopped for good by a hand or a command; none under reduced motion; north up again when the view is left while it turns | registre/vues/carte.ts | — | the drone view, its first seconds | — | smoke, survey |
| `reg2-sheet-move` | The phone's sheet lowered or raised by a link or « Retour »: 300 ms ease-out, the new page at its top at once | registre/modale.ts; cadre.css | — | a phone, `/registre/commune/69123`, « Drones » then « ‹ Lyon » | — | smoke (timing) |
| `reg2-list-drones` | « Avec arrêtés drones » held on the communes' and the départements' lists | registre/vues/liste.ts, liste.html | liste-communes-menu-departements (Ju's) | `/registre/communes?drones=1` | captures/apres | yes |
| `reg2-list-panel-first` | A list's panel showing its first row before any row is hovered | registre/vues/liste.ts | liste-communes-* (Ju's: Lyon) | `/registre/communes` | captures/apres | yes |

### The register (lot R3)

No new screen: the v2 draws the share button, its window and the links' colours; R3 gives
them the build's text, image and references. Test data: the CI extract of the pilot, and the
Rhône's real DECP rows (`tests/fixtures/registre/national/`).

| State | What it shows | Where | Mockup | How to see it | Capture | Checked |
|---|---|---|---|---|---|---|
| `reg-entry-page` | A record's address served with its entry page: its share tags (Open Graph, Twitter, canonical, noindex) and, without JavaScript, its name, line, three figures, text and neighbours' links; the app draws the page otherwise | lacarte_registre/partage.py, pages.py; deploy/preview.caddy | V2-Partage's text (the share's) | `/registre/entreprise/431903954`, JavaScript off | — | tests only |
| `reg-preview-image` | The record's preview image, 1200 × 630: the dark map, the logo, « Le registre », the type's label, the name in two lines at most, its line, three figures | lacarte_registre/apercu.py | V2-Partage (capture 06) | `/data/registre/apercu/entreprise/431903954.png` | the build's own | yes, against capture 06 (an entreprise, a long buyer's name) |

### The register v3, lot 1 (2026-11-08)

| State | What shows |
|---|---|
| Home, a figure the build does not serve (`totaux.montant`, `totaux.carte` absent) | « non lu » in the figure's place |
| Home, « Publiés avant le vol ? » | its card, « non lu » dashed, the sentence saying the publication date is not read, « Les vols à venir → » |
| Home, the map's data not yet arrived / failed | « La carte se charge… » / « La carte n'a pas pu être chargée. » in the card, the tabs kept |
| Home, a département hovered (wide) / touched (phone) | its bubble at its middle (name and code, money and contracts, cameras on the map, decrees read or not) / the same line under the map with « Sa fiche → », a second touch opens it |
| Home, a tab of « Cette semaine » with none among the latest | « Aucun document de ce type parmi les derniers publiés. » |
| Home, « Autour de moi »: asked / refused / failed | the sentence saying the position stays on the device / « La position n'a pas été donnée… » / « …n'a pas pu être lue… », the search kept |
| Home, a folded card (phone) | its title, « N lignes », the arrow in a square; open, the square in ink and the body under it |
| « ⤢ Plein écran » open | the map over the whole screen in a dialog, ✕ focused, Escape or ✕ back to the button |
| A list of communes opened bare | « 20 000 à 100 000 » pressed, its count in the note; « toutes » in the address when lifted |
| A list's menu open | its values with their counts and boxes, the search on top (not « Depuis »), « Tout effacer » and « Voir les N … »; Escape back to its button |
| A list with filters chosen | the menus' choices as chips under the controls (wide); every filter as chips under « Classer par ▾ » and « Filtres · N » (phone) |
| The Filters panel (phone) | the shade, the sheet from the bottom: « Filtres », « Effacer », the sizes as radios with counts, « Où » (Département, Intercommunalité, each its menu in the sheet), « Voir les N communes »; Escape closes it |
| A list with every row shown | no button; the note says the count |
| A list reopened from a fiche (`?ligne=`) whose row a default filter leaves out | the default lifted, the row marked and in view |

### The register v3, lots 3 and 4 (2026-11-08): département, company, record, graph, Comparer, Chemin

| Mockup | Site | Reason |
|---|---|---|
| Departement-Rhone-A: the region's chip, the population, « 141 des 266 communes » | « 141 communes avec documents » | region, population and number of communes not served |
| Departement-Rhone-A: a choropleth of the communes, the métropole's dotted outline | a point per commune at its town hall on the IGN outline, the métropole's members ringed | the communes' outlines are not served |
| Departement-Rhone-A: a year's click « ces contrats dans Toutes les communes » | the contracts list of that département and year | contracts by commune and year not served |
| Departement-Rhone-A: missions, the graph's line, « Signaler » | absent | missions later; the file has no document to report on |
| Departement-Rhone-A: an intercommunality | its fiche (`?ic=`) stays v2 | no board |
| Entreprise-Electriox-A: « PME », siège, création, effectif | « à venir » | SIRENE fields not served |
| Entreprise-Electriox-A: « Ses contrats, par nature » | « non lu » | the nature is computed by the build, not served |
| Entreprise-Electriox-A: « Le même métier » by nature | by NAF code in its départements | the nature is not served; NAF is |
| Entreprise-Electriox-A: every client, contract, document | 12 clients then the graph, 18 rows of frieze, 15 documents then « Voir les N » | real companies reach 251 buyers and 393 contracts |
| Entreprise-Electriox-A: the legend hides a series on a click | hover only | its names are links to their fiches |
| Contrat-Lyon-2026-A: signals, « lien à vérifier » | absent | not served |
| Contrat-Lyon-2026-A: the short title, the estimate, the deadline, CPV labels, « code principal », Commandes and Conditions as text | the whole object; codes with « libellé non lu »; Commandes and Conditions « non lu »; the procedure and « dans les totaux » kept; no « Offres » step | CPV labels, date_limite, clause_sociale, variantes, fonds_ue, forme not served (A, 08/11) |
| Contrat-Lyon-2026-A: « Concurrence : à lire » | the offers from the DECP or the award notice | eForms offers served since 2026-11-08 |
| Graphe-plein: a shared node's size the sum of its edges | its largest edge | edges must not be summed (a joint contract carries its whole amount on each) |
| Graphe-plein: every node drawn | at most 12 / 40 / 8, the rest « +N »; the table and the CSV whole | real neighbourhoods reach 250 clients |
| Graphe-plein: no selection card in V2 | the v1 board's side card | the behaviour is written, not drawn |
| Graphe-plein: the nodes' names as plain words | the node a control (`data-mention="non"`), its detail holding the fiche's link | a click selects, it does not leave |
| Comparer: the boards' figures (Bron 5,0 M€, 117 €/hab) | the build's (7,9 M€, 184 €) | one source per figure |
| Comparer: « la Métropole » | « son intercommunalité » | not every commune is in a métropole |
| Chemin-entre-deux: 2 paths on an extract | 3 paths on the national graph, 5 at most drawn by amount | the national graph |
| Chemin-entre-deux: a hand-written sentence | a generic one (one intermediary named, several counted) | the paths take any shape |
| All lot 3 and 4 views: notes in Special Elite | Archivo where cadre.css v2.3's `p.note` holds | the frame's rule for every fiche |

### The register v3, lot 5 (2026-11-08): the live map's panel

| Mockup | Site | Reason |
|---|---|---|
| Vue3D-Paris-fiche: « À vérifier sur ce territoire », signals | absent | signals later (Ju 2026-11-07) |
| Vue3D-Paris-fiche: « Caméras autorisées » with the dossiers waiting (« 218 dossiers attendent ») | the read decrees' cameras, or « pas encore lus » without a count | the dossiers waiting are not served |
| Vue3D-Paris-drones: « Jour affiché » with its secteur, service, finalités, cameras | the existing slot detail (motive, service, purposes, cameras when read) | the secteur, now read for the police prefecture's acts, is not among the drone layer's fields (`non_deduits`), which the interface does not build |
| Vue3D-Paris-drones: « Les derniers arrêtés » as a table (day, hours, motive) | the existing list of slots under the calendar | the list already carries the day, the hours and the service; the motive « non lu » stays in the detail |
| Vue3D-Paris-fiche: the tab « Fiche » first | « Drones » by default, « Fiche » by `?onglet=fiche` | the commune's door and the bench's drone checks keep `/carte` |
| Vue3D-Paris: « Suivre (RSS) » | absent | no feed |
| Vue3D-Paris-fiche: a panel about a third of the screen, its breadcrumb on one line | the live map's panel, its width (about half at 960 px), the breadcrumb wrapping « Vue 3D » | the map's panel keeps its width and sizes shared with the map's other states (2026-10-30) |
| Vue3D-Paris: the map opened at street level on the cited sector | the live map's own opening on the commune (its outline, the zone not read) | the map's opening view is the map's, not the panel's; the board's view is an example |

### The register v3, lot 2 (2026-11-08): a commune's fiche

| State | What shows |
|---|---|
| A section with nothing (no contract on the territory, no supplier, no affair with two documents, no day of flight) | left out, the others numbered in turn, the table of contents without it |
| The ranks and the neighbours not yet in (`listes.json`) | the figures without their rank; « Les communes voisines se chargent… » in section 6 |
| A département whose recueils are not read | the cameras' figure from the map only, « non lu » for the authorised cameras and in the sources |
| No contract of the commune itself | « aucun contrat » in the money figure, « aucun contrat de la commune elle-même », the chart of the other buyers |
| A year of the chart hovered (wide) | the others pale, its bubble: the total and each buyer |
| A day of the calendar hovered / clicked | its bubble (the number of acts) / the drone view on that day |
| No motive served / nothing counted for « Publiés quand ? » | « non lu » and the sentence why |
| A folded card (phone) | its title, « N lignes », the arrow; open, its body |
