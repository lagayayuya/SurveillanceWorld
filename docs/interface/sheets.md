# Sheets: camera, commune, arrondissement, département

The camera sheet and the area sheets (board 12, « Combien en manque-t-il ? »).

## In force

### 1.4 The camera sheet (Surveillance Go, lot A)

Boards G-Fiche, G-Fiche-histo, G-Fiche-rare, G-Ajoutee, G-Noms c (wide, phone; dark and light).
One view, `go/fiche/fiche.ts` on the route `camera` (`?cam=`, `onglet=historique`), in the
shell's panel (the sheet on a phone). A tap or a link opens the route; the map's side (the
focus, the field and its reach tags, the framing) stays main.ts's, lent through
`go/fiche/hooks.ts` (`CameraMap`).

- **Data.** The sheet opens at once from the map's feature (the tiles', or the living layer's
  `ctx.live.cameraFeature` for a camera the tiles do not draw), then `GET /api/camera` wins
  (`model.ts`: `factsFromTile`, `factsFromApi`). A failing API stays silent; 410 says the
  camera is gone, 404 with nothing on the map, or
  an id that is none's (`?cam=5632485885`), is « introuvable » (`pages/missing.ts`; in a panel, the panel's own
  breadcrumb « carte › introuvable », no legend); not said before the map, who is signed in and the
  device's queue are known (her own add may wait there, or be leaving). A camera out of view
  (« mes caméras », a link without a place) takes the map to it, at the API's position. An add
  taken back: « Ajout annulé », no line, no foot, its field gone. What is not known yet is « … »,
  and keeps its room: the lines do not move when the town, the street or the date come. A press on
  a pencil goes to the line pressed even when something moved it meanwhile (`press.ts`, on the add's
  sheet too); one made before
  the editor's code is there (a slow network) is done as it comes (`withEditor`).
- **What the device still holds** (the participation's queue, followed while the sheet is open).
  An answer not sent yet shows on its line, « envoi… » then « pas envoyée », without points
  nor pencil; a box says why it waits (no answer from the site, the day's limit, the session
  expired) and takes it back. A refused send: « refusé : why », « reprendre » (its answers back in
  the editor, the first one's line in view with the keyboard on it) or « fermer ». Once all of a send
  has left, the sheet reads the camera again, whether it heard it leave or not (`fiche.ts unread`,
  the queue's `taken`); never between two pieces of an add (`leaving`): it would say a camera half
  told. A page that opens signed out on an account's sends says they wait for its login.
  Sent without an account: « publier votre caméra » (« publier votre correction »), under it « elle
  reste sur ce téléphone en attendant » (« dans ce navigateur » on a wide screen), « publier »,
  which opens the sign-in window on it (accounts.md), and « annuler »; without network the box says
  the network's return as for anyone, and no « publier ».
- **Head.** The six-segment gauge (surveyed and offered lines lit, the editor's lines dashed),
  the sticker, « n / 6 relevés », the name (the API's, else the tile's drawn name), the
  rarity (five diamonds, its word, its multiplier: the API's step, else the commune's from
  `tables.json` before it answers), the tabs fiche / historique. The name and its
  pencil are one button with no frame, 44 px high to the finger, its last word holding the pencil
  (`model.ts nameParts`; a word too long for the sheet's width is written as small as it takes, never cut). On a phone the
  gauge is small, at the left of the name. Lowered, the
  sheet's top says the camera's name. The phone turned, the open camera, on the screen before, is
  brought back between the bar and the sheet (`modifier/inview.ts`).
- **Renamed (G-Noms c).** When the latest name was given by someone else: the old name struck,
  « renommée par … », « , qui l'a vérifiée sur place » when on site; a name written
  again in other capitals reads the same, nothing is said. « aller la voir → » (the
  other screens' link to a camera) is not in this sheet.
- **Fixed row.** Adresse (the basemap's nearest named street, the API's commune), modifiée
  (the newest dated history entry, else the OSM edit's month; one line on a computer's panel),
  origine (OSM, else the adder's pseudonym when signed, else « anonyme »).
- **Narrow panels** (a tablet upright, a phone): the phone's columns by the panel's own width
  (container queries), no word cut, « anonyme » and a pseudonym smaller there; under 340 px the lines leave their icons out. A phone lying
  down: the camera and its corners whole in the strip of map (`main.ts fitField`), the gauge and its
  count over the foot. A page pinched larger keeps its sheet as it was (`layout.ts visibleHeight`).
  A phone turned: the sheet at its new height at once (`bottomsheet.ts`), the shell's buttons with it.
- **Six lines**, in `rules/game.yaml infos` order: an icon (green when surveyed or offered),
  the label, the value (« supposée » after an assumed value, « non relevée » when empty,
  « offerte » when the shape never asks it, « sans rue proche » for a position with no named
  street around, « publique · name » once the operator is known (never a private person's, `rules/names.yaml` `operator_persons`: here and in « les exploitants »); a height somebody answered as the
  class they chose, « 6 m et + », never a measure nobody took), the points the reader would earn now (the API's
  `points`; none on a line she already answered, an offered one, nor one she may not answer), a
  pencil where the line opens. Every line but the shape while the shape is unknown: « d'abord la forme »; contributions
  closed: neither points nor pencils. The row's name:
  « line : value, +n points. verb » (déplacer, modifier, relever).
- **History tab (G-Fiche-histo).** The participants (signed pseudonyms, « n anonyme »,
  OpenStreetMap), then one row per entry: the day (the month for OSM), who, the line,
  `prior → value` or a sentence (« 4 m, supposée → 4 m » when a guess was surveyed); an undone
  entry struck, its undo saying of what (« hauteur · annulée », « « toujours là » annulé »). OpenStreetMap gives the month of its
  last edit, not the camera's first: « ajoutée » only for a first version, « dernière
  modification » otherwise.
- **Foot: « toujours là ? ».** In the panel's foot when contributions are open: « oui » posts a
  `verify` present, « non » a `verify` not_found (a removal request, said « disparition
  signalée, en attente de l’équipe »), through the participation's queue; « annuler » takes it out of the queue, else
  takes it back (`participate/api.ts takeBack`: withdrawn while it waits for the team, undone
  once published), and says so when it could not. It thanks once the API has taken the answer:
  « envoi… » before, why it waits when it does, « refusé : why » when it was. The sheet asks the
  API again and the living layer refreshes once the verify has left. Without an account « oui » and « non » wait on the device as any send, and the foot says « noté,
  pas encore publié » with « publier » and « annuler »: nobody is thanked for what has not left.
  To the one who added the camera it never pays (no figure shown). Not asked (no foot) to her
  until someone confirms it, nor to the one
  who answered one of its lines today or whose answer has not left (`model.ts justAnswered`).
  Her « non » waits for the team, on no day: as long as it does (`asked` of GET /api/camera, to
  her alone) the foot says it at each visit, with « annuler », and asks nothing. « annuler »
  withdraws what waits and never what the team decided meanwhile (`takeBackAsked`, 409): the
  camera is read again, « l’équipe a déjà décidé : elle reste sur la carte · fermer », or gone.
  Nor to anybody for 180 days after a change (participation.md).
- **« demander la suppression ».** A link alone under the lines, of a camera added here as of one of
  OpenStreetMap's; its dashed box holds two choices (`fiche.ts deletionVals`). « elle me concerne »
  (hers, or filming her home; for everyone, no account): a message already addressed to the site's
  contact address, its subject and the camera's link written (`model.ts deletionMail`), then one
  line for whoever has no mail app, the address selectable and « copier ». The site sends and keeps
  nothing of it; the team takes the camera off by hand. « fausse ou en double »: the request
  `kind: "remove"`, through the queue as « toujours là ? » (kept offline, and without an account until it is published), without where she stands; offered to
  everyone.
  While it waits (`asked`, `request: true`) the box's place says « suppression demandée, en attente
  de l’équipe · annuler », and the foot still asks « toujours là ? »: wrong is not gone. In the
  history « a demandé sa suppression », « suppression refusée ». Not drawn while the lines are
  modified, nor for an add still on the device. What each press opens stands where the finger is:
  it does nothing for half a second (`press.ts` REST), again from each press that falls in it, nor to the rest of a double click or a key
  held down. Over the day's cap (429 `removals`), refused in one sentence, « trop de suppressions
  demandées aujourd’hui, réessayez demain ».
- **A name held.** A box under the line of what was earned, to its author alone:
  « nom « … », en attente de l’équipe (i) · annuler », also right after the renaming.
- **What waits, and after-send (G-Ajoutee, 2.12).** Points are earned at once. What this page has sent on the camera draws one line with no frame,
  « +60 » in green and « annuler » (« annuler l’ajout » for an add; undo of the uuids sent, and of the
  pieces still on the device, but for the « toujours là ? » the foot thanks for, which has its own
  « annuler »; then the living layer refreshed): the points are taken back with it
  (`aftersend.ts earnedHere`). Opened again another day, the sheet no longer offers it: « vos
  contributions » does, and the history. One that does not go through: « pas annulé (hors
  ligne ?), réessayez » under the line, which stays with its button. A send taken back, from here or from « Vos
  contributions », is said nowhere any more: the foot asks again, the map's box goes
  (`api.ts onTakenBack`). A refused send is kept in the tab until it is read or taken up again
  (`participate/refusals.ts`). After an editor's send, `go/fiche/aftersend.ts` plays on the map at the
  camera (overlay.ts, absolute in the map's container): the viewfinder locks, two pings, the
  box « « Nom » ajoutée / modifiée », a line per piece with its points (POST answers' `game`,
  read through `Queue.onSent`), the total; « +n » by the account button.
  Once, 7 s, removed after 9 s; nothing moves under reduced motion. The box
  stands beside the camera (under it on a phone), or on the first of its other sides where it is
  seen whole; where a button of the map is in the way on each, it slides past it (`sentbox.ts`).
  A phone turned meanwhile keeps the camera in view, its points on it.
  What was sent stays drawn until the map has read it again, however long it waits on the device
  (participation.md), and the open camera's reaches and framing go from where it is now.
- **Legend box.** « ce qu'elle peut voir » (the shell's Standard / Prudent): identifie,
  reconnaît, détecte at the chosen estimate, the two street colours, « en prudent : a · b · c m »
  (the other estimate) and « direction non relevée » when the API's direction is empty. Under 10 m² of
  field in an estimate (`rules/reliability.yaml` `position_check`), « position ou direction à vérifier »
  in place of its three reaches: the camera stands in a wall or looks at its own. A level
  the camera has no field at says « personne ». The box is not there for a camera that is gone or
  unknown, nor while one is modified; the field is framed beside it or over it (`main.ts
  fitField`).
- **Reach tags** (`reachlabels.ts`): each at the farthest point of its field where it is seen
  whole, clear of the camera's frame, of the buttons, of the panel and of the nearer levels' tags,
  and of the other cameras where it can be; beside its field when no point of it leaves it room.
- **Register (index only).** « Combien en manque-t-il ? » stays at the sheet's end in a
  `data-ui="punk"` container (`fiche.ts cameraGap`).

**Seams for the editors** (`fiche.ts`): `currentSheet()` gives the open `FicheSheet` (`id`,
`answer()`, `props()`, `reload()`); `slot(info)` is the empty `[data-go='fiche.slot']` under
each of the six rows, where « modifier » (go/modifier/) opens a line; `setPendingLines(infos)`
draws those lines dashed in the gauge (« n relevées sur 6, m en cours »); `setEditing({kind,
step, foot})` makes the sheet the editor's (G-Modifier: the lines alone, the shape answered in the gauge,
its foot « n modifications +points · abandonner · envoyer »; no tabs, fixed row, legend nor « +
ajouter »), `null` gives it back; `setLineEditor({open, ready, resume})`: what a pencil opens, a
draft kept for this camera, a refused send's answers; `setNameEditor(fn)`
what the name's pencil opens (go/ajouter/renommer.ts: the pencil shows once it is set and the
API's rights allow a rename); `sent({added, lines, total, pending, account})` plays 2.12 from
the API's answers (an editor's send reaches it through `aftersend.ts collectSent`).

**Checks**: `web/tests/go-fiche.test.ts` (the model), `web/tests/reachlabels.test.ts`, `web/bench/smoke-fiche.mjs` (WebKit phone,
Chromium wide; the API mocked; axe-core).

### 1.4b The commune's and the département's panels (Surveillance Go, lot C)

Boards G-Commune, C-Histo, G-Departement (wide, rolled, phone; dark and light). One view,
`go/commune/commune.ts` on the routes `commune` (`?insee=`) and `departement` (`?dep=`), both
with `onglet=historique`, in the shell's panel (the sheet on a phone); a tap on an area of the
map opens its route (main.ts `openArea`), the view outlines it (`mapside.ts`), a commune open like a
window on its streets among its neighbours' colours, a département on its communes (map.md 1.3),
frames it (`framing.ts`: whole, in the middle of the free part, seven tenths of its width or of its
height at most, so that the neighbours are there to be clicked; a tall one up to 3.5 % aside and down
to 60 % so that its south comes out from behind the legend, up to 12 % higher in a low window (720 px)
where that is not enough, then smaller, down to 50 %, where it would still be cut; from a neighbour
the map glides there, its zoom going one way only, and flies only from further than a view and a half; once, a wheel still turning held off; again when the window changes size or
the legend grows (a filter's is written late), until somebody moves the map; a page opened on it by its link goes
straight there, without the flight, behind « Chargement » or, on a slow network, once the areas' frames are read;
the frames come with its département's places file, `frames.ts`, asked for with the map's first files, the map waiting for it at z10, where no street is read; the whole
country's list, `tiles/areas.json`, 0.86 MB, only if that file has none; a read that failed is asked again with
« réessayer » or the network back, and frames nothing if the map was moved meanwhile) and
reads its tile (Paris, Lyon and Marseille: their arrondissements folded, `model.ts foldTiles`).

- The head: the gauge of the six informations, a sheet's (`go/gauge.ts`, `gauge.css`): six arcs
  in the order of the sheet's lines, each with its icon and filled to the share of the area's
  cameras that have it (surveyed or offered, the API's `surveyed.lines`; 1 % is seen, only all of
  them fill it; from 20 % to 85 % the piece is to scale; under, 1 to 5 % are each a px longer,
  and over, 96 % is still told from 98 %: an arc of 52 px would draw each of those alike; the
  price, accepted because the sentence says the true numbers, is that from 5 to 20 % the piece
  grows little, 4.9 % drawn 6.9 px and 15 % 9.3 px, three times more for a third longer to the eye,
  in the right order still), said in one sentence to a screen reader; under it « N % des infos relevées », the
  share of all the lines, then the name, then « N caméras répertoriées ». No camera: the arcs empty
  and no share; the answer on its way, « … »; lost, or an API without the lines, the arcs empty,
  no share, the sentence says it is unknown.
  The coat of arms in the middle (`data.ts blason`; the place's initial in an empty shield from the first draw, the
  image taking its place once arrived, each shield on its own; it stays without one, or when the image
  or the index does not load or answer, `go/blason.ts`: the proper name's first letter, the article left out,
  « Le Neubourg » is N, « Évreux » É; board G-Icones). The count is
  the API's live one once in, the build's before (its communes' in a département's list, and the
  search's, the same one, `model.ts liveRows`: one number per territory); then three figures. A commune:
  « pour 1 000 hab. », « N % des rues filmées » (Y, the tile's `hi`: streets within reach of at least one camera, rounded down, whatever the
  estimate; DECISIONS 2026-10-06)
, its rank in its intercommunality
  with the intercommunality's kind — an arrondissement's, among its city's (its population is IGN
  ADMIN EXPRESS's, INSEE's figure). A département: « pour 1 000 hab. », its rank among
  départements, its communes.
- A commune's « caméras » tab: « à faire ici » (up to three cameras to see again or to
  complete, with their points; no « toujours là ? » of a camera the signed-in reader added, nor of one changed or seen in the last 180 days), « qui filme ? » (the four owner classes as a bar and their
  counts, of the cameras the API counts now; « les exploitants » folded, the build's five, each
  name opening the filters on it), « les caméras »
  (« toutes » and a tile per shape, a doorbell's only when there is one; the list sorted by
  « plus récentes », « plus rares », « moins relevées », eight a page). GET /api/area/cameras.
- A département's « communes » tab: its communes by cameras or per 1 000 inhabitants, eight
  then « les N autres », each opening its panel (arrondissements left out: their city is one;
  Paris, a département of one city, lists its 20 arrondissements).
- « historique »: the area's changes, newest first, a pseudonym only when its author signs
  (« anonyme » otherwise), the day (an OpenStreetMap import by month); the legend becomes
  « derniers changements » and the map marks the cameras changed (a filled dot for one
  added, whatever was answered about it since: `model.ts marks`). GET /api/area/history.
- The legend while a panel is open: the map's « rues filmées » classes, a commune's « rue dans un
  champ », then the area aimed at, else the open commune and its share, or how to open one of the
  département's.
- The breadcrumb (`go/crumbs.ts`, the camera's sheet too, on every screen): carte › département ›
  commune › an arrondissement by its number; Paris once. The outline waits for the map's layers
  when the panel is there first.
- What the build computed (the rank, the share of streets, its class) against the cameras counted
  now (`model.ts standing`), for a commune, an arrondissement or a département. No camera left, or
  none ever: « 0 % », « non classée », « aucune caméra relevée ». Its only cameras added since the
  build: « à calculer » for the share, « non classée », « pas encore calculé » in the legend, the
  operators they were given without the filters' link, until the next build. Otherwise the
  build's figures stand, a build behind.
- What is not there is said by why: « … » and « chargement… » while the answer is on its way;
  « inconnu » for a figure nobody has; an answer that did not come, once, « Pas de réponse : le
  réseau manque, ou le site est occupé. » with « réessayer » (`area.failed`), asked again by itself
  when the network or the tab comes back. A code the map has not: « introuvable »; overseas: « La
  carte couvre la France métropolitaine… » (`missing.ts`).
- The keyboard: the tabs by ← → Home End, one Tab stop; a link followed in the panel leaves the
  focus in the panel it opens (`shell.ts carry`); the search closed over a panel (Escape,
  « échap ») gives it back to « chercher » (`router.closing`). « carte » in the breadcrumb is the map, not the
  screen before.
- With the index, the register's « Combien en manque-t-il ? » and its doors close the
  caméras / communes tab, punk (`go/commune/registre.ts`, theme/punk/area.css).

At the foot of a commune's panel, « garder hors ligne · 4 Mo », then « 2 sur 4 Mo · arrêter », then
« dans ce téléphone · 4 Mo » and « retirer » (map.md 1.11). Not for a département, nor where the
browser can keep nothing.

## Deviations from the mockup (« Écarts à la maquette »)

### Commune and département panels (lot C: G-Commune, C-Histo, G-Departement)

| Mockup | Code | Reason |
|---|---|---|
| Shape tiles `a[aria-pressed]` | buttons with `aria-pressed` | ARIA: `aria-pressed` is a button's state (RGAA 7.1) |
| Sort « plus récentes ▾ » an `a[aria-haspopup=listbox]` | a native select inside the board's box and ▾; 16 px under a finger | no listbox is drawn; a native one is keyboard and screen-reader ready; shared.md 1.2 (no page zoom under 16 px) |
| History entries by day | the day for the site's changes, the month for an OpenStreetMap import | the import keeps the month only (/api/area/history) |
| Seven shape tiles | « toutes » and the seven drawn shapes, « sonnette » only when the area has one | real data: doorbells exist; an empty tile would be a dead button |
| Département legend « caméras relevées pour 1 000 habitants » with its own classes | the map's « rues filmées » classes, its hint kept | the map colours areas by streets filmed (tiles' `hi`); per-1 000 classes are in no tile |
| One count for the header, the tab and the figures | the header, the gauge, the tab, the lists, « qui filme ? » and « pour 1 000 hab. » the API's live count; the ranks, the share of streets and the operators the build's | they are computed at the build and may lag one behind: never said when the build had no camera there (« non classée », « à calculer ») |
| Figures at 26 px | « à calculer » and « non classée » side by side at 18 px | two figures in words are wider than a phone |
| « non lu » for any missing figure (the rules, 7) | « … », « inconnu », or one sentence and « réessayer » | read by whom, and is it coming? The same two words said a wait, a failure and a figure that does not exist |
| G-Commune-tel: the open commune over nearly the whole strip of map | seven tenths of it at most, as on a wide screen | its neighbours are to be touched (DECISIONS 2026-12-27) |
| G-Loin-tel: the bar 16 px from the sides, « · 124 » | 12 px, as the shell's buttons under it; « · 124 caméras » | one edge; a number alone says nothing to who hears it |
| Example coats of arms | the place's initial in an empty shield when the build has none for the code | data that does not fit; board G-Icones |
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
| History: « 5 m, supposée » after an arrow | « supposée » before the arrow only | an answer is a survey: only what it replaced can have been a guess |
| Fixed row: three equal columns | the day and the origin as wide as they are, the address what is left, 15 px when long or in a narrow panel | real streets' names took three to seven lines, a word cut in two; the day stays on the board's one line |
| Phone lying down: no board | the foot and the gauge smaller, no foot while a line is answered on the map; the camera taken up smaller | 180 to 195 px of sheet, some 90 of map |
| « publique » | « publique · Ville de … » when the operator is named | data: a name given has to be seen |
| Participants as links | plain pseudonyms | not linked in the sheet, although the public profile page exists (`?profil=`) |
| ✕ 40 px wide | the shell's, 40 px with a mouse, 44 px on a phone | shell.css; WCAG 2.5.8 |
| Address « rue …, Lyon 2<sup>e</sup> » | « street, Commune » without superscript | the API's commune name; « Arrondissement » cut |
| Breadcrumb « rhône › lyon » | « Rhône › Lyon » | place names keep their capitals, as in the address below it and on the other screens |
| G-Ajoutee's corners close at 68 px | at 62 px, on the map's own frame (`MAP_FRAME`) | the board draws the animation without the map's frame: here two frames a hair apart would show |
| G-Ajoutee's animation loops | once, then gone after 9 s | a board loops to be seen; the screen plays it once |
| The map beside a sheet (G-Fiche): « me localiser » alone | « + ajouter » stays beside it, in outline | one filled button a view, the sheet's « oui » |
| « non » of « toujours là ? » | posts at once, « annuler » beside « disparition signalée, en attente de l’équipe », still there when the sheet is opened again | the board draws no confirmation; the undo makes a slip harmless |
| One line of points | a box for a name held | the board draws no name waiting for the team; without it the author saw her name nowhere |
| No (i) | a held name's (i): its box under the whole box, as wide | from the (i) it left the phone's screen |
| No way to ask for a deletion | « demander la suppression », a link under the lines, then the sheet's own dashed box (`.gpd`) and line (`.wt9`) | the mission of 2026-12-28; no board. No new component: what waits and what is refused are already said so |
| Surveillance Go: a « Partager » button (the old sheet had one) | none | G-Fiche draws none; the page's address stays the camera's link |

### The register's block on the sheets (board 12, « Combien en manque-t-il ? »)

Only with the index (`SITE_INDEX`, `index-flag.ts`; DECISIONS 2026-12-17): the block
(`web/src/gap.ts`, `go/commune/registre.ts`) and its doors close the camera's, the commune's and
the département's sheets. Without the index none of it is drawn: the département's cameras alone, the
commune's « pour 1 000 hab. » and rank « non lu ».

| Mockup | Code | Reason |
|---|---|---|
| The board's example figures for « Autorisées » and its total | the register's `cam_aut`: « + N » when every category and file is read and the acts tied, « au moins + N » otherwise (`dossiers_non_lus` > 0, acts `non_rattache`); a category not read « non lu »; a fourth row « bénéficiaire non lu » for `non_classees`, counted in the total; where nothing is served the dashed « non lu » bar, and « non rattaché » (never 0) where the acts are not tied to their commune | real data: the reading rises night after night; the rule « non lu, et jamais 0 » (2026-11-11) |
| « Sur la carte » public / other counts as example figures | the tiles' counts (`n_pub`, `n` − `n_pub`) | real data the tiles serve |
| A camera in a city split into arrondissements: the city's own split | « À <city> » with the register's map count, public / other « non lu » | the tiles count by municipal arrondissement; the city's split needs its own large file |
| The département's example block (a city's figure aside) | the block of the département alone, its categories « non lu » | example content, not a rule; a département's block counts the département |
| « Drones : N arrêtés · de <date> à <date> · les zones et les jours, en 3D » | « Drones : N arrêtés · les zones et les jours de vol, en 3D », no dates; « Drones : non lu » when the acts are not read | the dates are in the commune's own file only |
| « Dans le registre · <amount> de contrats (<company>) · N arrêtés de caméras » | without the company's name; « les contrats et les arrêtés de la commune » when its acts are not read | the company is in the commune's own file only |
| The département's drone count and its door to the 3D | `dr_commune` (the acts that fly in its communes), or `dr_autorite` « signés par ses autorités » when it is 0; the door opens the département's page | the register has no 3D view of a département |
| « N communes dans le registre » | the communes of the file with a document | the same count, read |
| « + Ajouter une caméra » about 37 px high; « Qui filme ? » 40 px | 44 px | the repository's 44 px rule for what is touched |
