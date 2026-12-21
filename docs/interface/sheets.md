# Sheets: camera, commune, arrondissement, département

The camera sheet and the area sheets (board 12, « Combien en manque-t-il ? »).

## In force

### 1.4 The camera sheet (Surveillance Go, lot A)

Boards G-Fiche, G-Fiche-histo, G-Fiche-rare, G-Ajoutee, G-Noms c (wide, phone; dark and light).
One view, `go/fiche/fiche.ts` on the route `camera` (`?cam=`, `onglet=historique`), in the
shell's panel (the sheet on a phone). A tap or a link opens the route; the map's side (the
focus, the field and its reach tags, the framing) stays main.ts's, lent through
`go/fiche/hooks.ts` (`CameraMap`, read as `legacy.camera`).

- **Data.** The sheet opens at once from the map's feature (the tiles', or the living layer's
  `ctx.live.cameraFeature` for a camera the tiles do not draw), then `GET /api/camera` wins
  (`model.ts`: `factsFromTile`, `factsFromApi`). A failing API stays silent; 410 says the
  camera is gone, 404 with nothing on the map says it is not on the map. A camera out of view
  takes the map to it.
- **Head.** The six-segment gauge (surveyed and offered lines lit, the editor's lines dashed),
  the sticker, « n / 6 relevés », the name (the API's, else the tile's drawn name), the
  rarity (five diamonds, its word, its multiplier: the API's step, else the commune's from
  `tables.json` before it answers), the tabs fiche / historique.
- **Renamed (G-Noms c).** When the latest name was given by someone else: the old name struck,
  « renommée par … », « , qui l'a vérifiée sur place » when on site. « aller la voir → » (the
  other screens' link to a camera) is not in this sheet.
- **Fixed row.** Adresse (the basemap's nearest named street, the API's commune), modifiée
  (the newest dated history entry, else the OSM edit's month), origine (OSM, else the adder's
  pseudonym when signed, else « anonyme »).
- **Six lines**, in `rules/game.yaml infos` order: an icon (green when surveyed or offered),
  the label, the value (« supposée » after an assumed value, « non relevée » when empty,
  « offerte » when the shape never asks it), the points the reader would earn now (the API's
  `points`; none on a line she already answered or an offered one), a pencil. The row's name:
  « line : value, +n points. verb » (déplacer, modifier, relever).
- **History tab (G-Fiche-histo).** The participants (signed pseudonyms, « n anonyme »,
  OpenStreetMap), then one row per entry: the day (the month for OSM), who, the line,
  `prior → value` or a sentence; an undone entry struck.
- **Foot: « toujours là ? ».** In the panel's foot when contributions are open: « oui » posts a
  `verify` present, « non » a `verify` not_found (a removal request, said « disparition
  demandée »), through the participation's queue; « annuler » takes it out of the queue or
  undoes it (`POST /api/contributions/undo`). The sheet asks the API again and the living
  layer refreshes once the verify has left.
- **Pending box and after-send (G-Ajoutee, 2.12).** `pending_points` from the API draws « en
  attente de confirmation (i) · modifier · annuler » (undo of its uuids, then the living
  layer refreshed). After an editor's send, `go/fiche/aftersend.ts` plays on the map at the
  camera (overlay.ts, absolute in the map's container): the viewfinder locks, two pings, the
  box « « Nom » ajoutée / modifiée », a line per piece with its points (POST answers' `game`,
  read through `Queue.onSent`), the total and « en attente »; « +n » by the account button.
  Once, 7 s, removed after 9 s; nothing moves under reduced motion. On a phone the box sits
  under the camera, the map whole.
- **Legend box.** « ce qu'elle peut voir » (the shell's Standard / Prudent): identifie,
  reconnaît, détecte at the chosen estimate, the two street colours, « en prudent : a · b · c m »
  (the other estimate) and « direction non relevée » when the API's direction is empty.
- **Register (index only).** « Combien en manque-t-il ? » stays at the sheet's end in a
  `data-ui="punk"` container (main.ts `cameraGap`).

**Seams for the editor's lot** (`fiche.ts`): `currentSheet()` gives the open `FicheSheet`
(`id`, `answer()`, `props()`, `reload()`); `slot(info)` is the empty `[data-go='fiche.slot']`
under each of the six rows, where an editor opens a line; `setPendingLines(infos)` draws those
lines dashed in the gauge (« n relevées sur 6, m en cours »); `setFoot(el)` replaces the panel's
foot (« n modifications +points · abandonner · envoyer »), `null` puts « toujours là ? » back;
`setLineEditor(fn)` decides what a pencil opens (false: the old editor through
`CameraMap.edit`); `sent({added, lines, total, pending, account})` plays 2.12 from the API's
answers. Until then the old editor's send reaches it through `aftersend.ts collectSent`.

**Checks**: `web/tests/go-fiche.test.ts` (the model), `web/bench/smoke-fiche.mjs` (WebKit phone,
Chromium wide; the API mocked; axe-core).

### 1.4b The commune's and the département's panels (Surveillance Go, lot C)

Boards G-Commune, C-Histo, G-Departement (wide, rolled, phone; dark and light). One view,
`go/commune/commune.ts` on the routes `commune` (`?insee=`) and `departement` (`?dep=`), both
with `onglet=historique`, in the shell's panel (the sheet on a phone); a tap on an area of the
map opens its route (main.ts `openArea`), the view outlines and frames it (`mapside.ts`) and
reads its tile (Paris, Lyon and Marseille: their arrondissements folded, `model.ts foldTiles`).

- The head: the gauge (ten arcs, the share of the area's lines surveyed in the places file),
  the coat of arms (`data.ts blason`, an empty shield without one), « N caméras répertoriées »
  (the API's live count once in, the build's before), the name, three figures. A commune:
  « pour 1 000 hab. », « N % des rues filmées » (Y, the tile's `hi`: streets within reach of at least one camera, rounded down, whatever the
  estimate; DECISIONS 2026-10-06)
, its rank in its intercommunality
  with the intercommunality's kind. A département: « pour 1 000 hab. », its rank among
  départements, its communes.
- A commune's « caméras » tab: « à faire ici » (up to three cameras to see again or to
  complete, with their points), « qui filme ? » (the four owner classes as a bar and their
  counts; « les exploitants » folded, each name opening the filters on it), « les caméras »
  (« toutes » and a tile per shape, a doorbell's only when there is one; the list sorted by
  « plus récentes », « plus rares », « moins relevées », eight a page). GET /api/area/cameras.
- A département's « communes » tab: its communes by cameras or per 1 000 inhabitants, eight
  then « les N autres », each opening its panel (arrondissements left out: their city is one).
- « historique »: the area's changes, newest first, a pseudonym only when its author signs
  (« anonyme » otherwise), the day (an OpenStreetMap import by month); the legend becomes
  « derniers changements » and the map marks the cameras changed. GET /api/area/history.
- The legend while a panel is open: the map's « rues filmées » classes, the area's class in
  words; a département's adds « un clic sur une commune ouvre son panneau ».
- With the index, the register's « Combien en manque-t-il ? » and its doors close the
  caméras / communes tab, punk (`go/commune/registre.ts`, theme/punk/area.css).

## Deviations from the mockup (« Écarts à la maquette »)

### Commune and département panels (lot C: G-Commune, C-Histo, G-Departement)

| Mockup | Code | Reason |
|---|---|---|
| Shape tiles `a[aria-pressed]` | buttons with `aria-pressed` | ARIA: `aria-pressed` is a button's state (RGAA 7.1) |
| Sort « plus récentes ▾ » an `a[aria-haspopup=listbox]` | a native select inside the board's box and ▾; 16 px under a finger | no listbox is drawn; a native one is keyboard and screen-reader ready; shared.md 1.2 (no page zoom under 16 px) |
| History entries by day | the day for the site's changes, the month for an OpenStreetMap import | the import keeps the month only (/api/area/history) |
| Seven shape tiles | « toutes » and the seven drawn shapes, « sonnette » only when the area has one | real data: doorbells exist; an empty tile would be a dead button |
| Département legend « caméras relevées pour 1 000 habitants » with its own classes | the map's « rues filmées » classes, its hint kept | the map colours areas by streets filmed (tiles' `hi`); per-1 000 classes are in no tile |
| One count for the header, the tab and the figures | the header and the tab the API's live count; per 1 000 and the ranks the build's places file | the ranks are computed at the build; they may lag one build behind |
| Breadcrumbs on the phone | none | the shell hides the panel's crumbs on a phone (shared.md 1.4) |
| Example coats of arms | an empty shield when the build has none for the code | data that does not fit |
| « 21 % des rues filmées » changing with Standard / Prudent (the rules: Standard the default estimate, Prudent the cautious one) | Y alone (the tile's `hi`, every camera, direction ignored) under both, the same value the map colours and the legend's line names | DECISIONS 2026-10-06 (area sheets show only Y; X, the tile's `lo`, counts only the cameras with a surveyed direction and is not shown) |

| « + ajouter une caméra » at the panel's foot (the rules) | none outside the register's block | no board draws it; the boards win |
| C-Histo's legend « derniers changements » without Standard / Prudent | the shell's legend box keeps its estimate toggle | the toggle is the shell's (shared.md 1.4); the map behind still depends on it |



### Camera sheet (lot A: G-Fiche, G-Fiche-histo, G-Fiche-rare, G-Ajoutee, G-Noms c)

| Mockup | Code | Reason |
|---|---|---|
| Row names « line : value. verb, +n points » | « line : value, +n points. verb » | WCAG 2.5.3 label in name: the name starts with the row's visible text (axe-core label-content-name-mismatch) |
| « +5 » on a line already surveyed | no points on a line the reader already answered | the points shown are the reader's (the API's `points`): a line counts once per account and camera |
| G-Fiche-rare: the plate reader's tilt « non relevée +35 » | « offerte », no points | the question rules: a plate reader's tilt is never asked (rules/game.yaml `offered`) |
| History: « Surveillance Go · nom tiré au sort : … » | not drawn | the API's history has no draw entry (a drawn name has no contribution) |
| History: « 5 m, supposée » after an arrow | the value alone | the history holds the value given, not its certainty |
| Participants as links | plain pseudonyms | the public profile page is not drawn yet (route `profil` without a view) |
| ✕ 40 px wide | the shell's, 40 px with a mouse, 44 px on a phone | shell.css; WCAG 2.5.8 |
| Address « rue …, Lyon 2<sup>e</sup> » | « street, Commune » without superscript | the API's commune name; « Arrondissement » cut |
| G-Ajoutee's animation loops | once, then gone after 9 s | a board loops to be seen; the screen plays it once |
| « non » of « toujours là ? » | posts at once, « annuler » beside the thanks | the board draws no confirmation; the undo makes a slip harmless |
| Surveillance Go: a « Partager » button (the old sheet had one) | none | G-Fiche draws none; the page's address stays the camera's link |

### Map sheets v3: camera, commune, département (board 12, 2026-11-10)

Board: « 12 · Fiches de la carte (v3) », its mockups Carte3-Camera, Carte3-Commune,
Carte3-Departement (wide screen and phone, dark; built on the production of 2026-10-31, only the
sheets' content changing), ported as rendered (theme/punk/area.css, gap.ts,
go/commune/registre.ts). Its figures are examples (05/11 extracts); the code reads the tiles
and the register's département file (placedata.ts). Since lot C only the « manque » block and
the doors remain of it (with the index); the rest of the commune's and the département's sheet
is the panel above.

| Mockup | Code | Reason |
|---|---|---|
| « Autorisées » 6 356 (Lyon: mairie 404, commerces et banques 3 739, autres 2 213) and « + 4 243 »; Vaulx-en-Velin 609 and « au moins + 379 » | the register's `cam_aut` (from ae7c813): « + N » when every category and file is read and the acts tied, « au moins + N » otherwise (`dossiers_non_lus` > 0, acts `non_rattache`); a category not read « non lu »; a fourth row « bénéficiaire non lu » for `non_classees`, counted in the total; where nothing is served the dashed « non lu » bar, and « non rattaché » (never 0) where the acts are not tied to their commune | real data: the reading rises night after night (2026-11-11: 76 % of the totals, 57 % of the holders, 19 % of the street); the brief's rule « non lu, et jamais 0 »; Ju, 2026-11-11 (« au moins » or « non rattaché », never 0) |
| Vaulx-en-Velin « Sur la carte » publiques / autres « non lu » | the tiles' counts (`n_pub`, `n` − `n_pub`): 75 / 155 | real data the tiles serve |
| A camera in Lyon: « À Lyon », publiques 982 / autres 1 131 | « À Lyon » with the register's map count (2 113), publiques / autres « non lu » | the tiles count by municipal arrondissement; Lyon's split needs its 1.3 MB file |
| The département's « à Lyon : + 4 243 … Le total du département n'est pas encore calculé. », « Lyon seule », « Vaulx-en-Velin (commerces) » under « Autorisées » | the block of the département alone, its categories « non lu » | example content, not a rule; a département's block counts the département |
| « 5e sur 51 de la Métropole » | the same for a métropole; « … de l'intercommunalité » otherwise, cut at its syllables in the figure's box; « non lu » without a population (an arrondissement) | real data: most intercommunalities are not métropoles |
| « Drones : 2 arrêtés · de déc. 2025 à juil. 2026 · les zones et les jours, en 3D » | « Drones : N arrêtés · les zones et les jours de vol, en 3D », no dates; « Drones : non lu » when the acts are not read | the dates are in the commune's own file only |
| « Dans le registre · 1,4 M€ de contrats (Serfim T.I.C.) · 29 arrêtés de caméras » | without the company's name; « les contrats et les arrêtés de la commune » when its acts are not read | the company is in the commune's own file only |
| The département's « 127 arrêtés de drones »; its drone door to the 3D | `dr_commune` (the acts that fly in its communes), or `dr_autorite` « signés par ses autorités » when it is 0; the door opens the département's page | donnees-pour-l-interface 09/11 (the two counts); the register has no 3D view of a département |
| « 141 communes dans le registre » | the communes of the file with a document | the same count, read |
| « + Ajouter une caméra » about 37 px high; « Qui filme ? » 40 px; « Où sont-elles ? »'s names 17 px | 44 px; the names 44 px under a finger | RGAA 13.x / the repository's 44 px rule for what is touched |
| « Voir ces rues sur la carte → » a link | a button that reads as the board's link: the commune framed at a zoom where its streets within reach are drawn (z ≥ 11.75), the sheet kept (a phone lowers it to its peek) | it acts, it does not go anywhere (RGAA 7.1, a button's role); the board does not say what « allume la couche » does: the streets layer is the map's from z11.5 |
| « + Ajouter une caméra » always drawn | drawn when the map's « ＋ Ajouter » is offered (session known, contributions open); from a commune's or a département's panel the panel closes and the map goes to the street level in the middle of the area as the panel framed it (since lot C the position shared is no longer read there) | the add's own rule (participate/index.ts); the owner, 2026-11-11 |

| The 100 m street's two cameras at 9 m and 61 m | the same while the share fits; moved in towards the ends when it is longer (each stretch half of it) | real data: a share above 80 % does not fit the board's places |
| No legend on the phone mockups | hidden under 700 px | as the board |
| Every sheet with « Combien en manque-t-il ? », its doors and register links; the département's three figures and « Où sont-elles ? »; the commune's population and rank | without the index (`SITE_INDEX` off, the public default) none of them: the département's cameras alone, the commune's « pour 1 000 hab. » and rank « non lu » | the index hidden on the public site until it reopens (DECISIONS 2026-12-17); the figures come from the register's file, not shipped then |
| Lyon's sheet (the list's first commune) not drawn | the commune drawn from the register alone (state `area-parent`): « 9 / arrondissements, rues à portée calculées pour chacun », « Rues à portée : calculées par arrondissement » with each arrondissement a link to its sheet | the tiles split Lyon, Paris and Marseille into arrondissements; Ju, 2026-11-11 (no « non lu » for their streets) |
| The département's sheet over the map at the communes' level, « Couleur d'une commune », « Le Rhône : contour bleu » | a click on a département frames it whole in the free map (at most z10.5): over its communes when it fits at their zoom (Rhône, Territoire de Belfort on a wide screen), else lower, over the départements' colours, the legend then « Couleur d'un département » (Gironde; most départements on a phone); its outline from `admin-deps`, the same tiles read up to z8 and drawn larger beyond, shown only while a département is open | Ju, 2026-11-11: never crop a département; the départements are in the tiles up to z8 only |
