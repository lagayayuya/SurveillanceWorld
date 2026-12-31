# Participation and /revue

The journeys on the camera's sheet (« toujours là ? », « modifier », « ajouter », the names), the
send queue, then the API of the game and of the areas, and the team's page.

## In force

### The journeys (Surveillance Go)

All of them go through the participation's queue (`web/src/participate/queue.ts`): every
contribution is stored in IndexedDB under its uuid, sent with `POST /api/contributions` (the uuid
in the body, idempotent on it), sent again when the network comes back, at start, when the page
shows again and every 15 s while something waits. A definitive refusal (a 4xx other than 401
and 429) drops the item; a 401 never does: the queue keeps everything and sends nothing more
until a login. **Without an account** nothing is asked of the API: the queue sends only once
it knows who is signed in (`queue.ts run`), and what a visitor sends is nobody's and waits
(`unclaimed`), with what the publishing window shows of it (`about`: name, shape, place, points).
Whoever signs in next publishes it: an account that exists has nothing to do, a new one sees each
camera and says « publier ma caméra » beside its pseudonym, or « plus tard » (`leaveAside`: the
sends stay, each published from its own sheet; accounts.md). What an account has queued stays its
own on a shared device. The counter says « n contribution(s) à publier », by camera, and opens the
window. The day's limit (a 429 `daily_limit`) is said as such (« n en attente : limite du
jour ») and tried again every ten minutes. A refusal is said by the camera's sheet when it is
open, else by the map's counter (« envoi refusé : voir »), which opens it and stays until
something has said it. A refusal is kept on the device (`refusals.ts`), the app closed and opened
again included, and nothing of it is sent again by itself; a refused add is kept until she takes
it up again or erases it: the counter then says « n ajout refusé » and opens « vos
contributions » (`mine.ts`), which lists each with its shape, its street and commune (else its
coordinates), its day and its reason, « reprendre » (the map on its place, « + ajouter » as it
was; asked twice when another add is under way, which it replaces) and « effacer » (in two
steps). On a camera that has gone, the sheet says the refusal with « fermer » alone. The kept
list is read again before every write, and the other tabs of the browser say what one erased or
received. Deleting one's account takes away what the browser holds under it: the refusals, what
waited to leave, the drafts. A piece of a send takes the whole send with it; an add leaves first,
the answers about the camera it creates naming it by its id.

- **« toujours là ? »**, in the camera sheet's foot (sheets.md): « oui » and « non » (a removal
  request), « annuler ». The foot and the lines' pencils show once the camera's place is known
  (the map's tiles, else the API's answer): an answer says whether its author stands there, and
  a line opened before would start from nowhere. Not asked to the one who added the camera, until
  someone confirms it, nor to the one who answered one of its lines, that day or as long as her
  answers are on the device (`fiche.ts own`), nor to the one whose « non » the team has not
  decided: her sheet says that it waits, with « annuler » (sheets.md). Answered by the one who
  added the camera, at any time, it earns nothing and no screen announces points for it
  (`rules/game.yaml` points.own_add).
  Put to nobody for 180 days after an add, a change or a confirmation, OpenStreetMap's edit
  included (`rules/game.yaml` asked_again, `api/asked.py`: `still` of `GET /api/camera`; the tiles'
  `ed` when the API does not answer): there the foot is not shown, « à faire ici » and « à faire
  tout près » leave the camera out. What is asked does not depend on whose account it was, private or deleted since.
- **A camera only in a commune** (`rules/participation.yaml` place): a new position, of an add
  or a move, farther than 100 m from every commune's outline (at sea, abroad) is refused. The
  field asked for that place says « Aucune commune à moins de 100 m (mer, étranger, milieu d'un
  pont). Rapprochez le point de la terre. » and « valider » waits; the API answers 422
  `outside_communes` (the two previews and the send), said on the add or the sheet. An answer
  that comes after « valider » is said on the add's foot at once, with « replacer la caméra »
  (the line of the place on the map, the other answers kept). A camera the build has farther out than that (a pier) keeps all
  its corrections and may move, never farther out than it was (10 m of slack).
- **« modifier »** (`web/src/go/modifier/`; boards G-Modifier, G-Modif-proprio, G-Modif-inclinaison,
  G-Modif-multi, G-Viser; hooks `data-go="modifier.*"`): inside the camera's sheet, a line's pencil
  opens it in place (`ligne.ts`), one line at a time, Escape closing the line and not the sheet; an
  open line is brought whole into view, and kept so as it grows or as its sheet changes height
  (`keepInView`; where it does not fit, its row gives way to its choices, or to its buttons on the
  map). The sheet is the editor's
  meanwhile (sheets.md, `setEditing`), with its foot from the first line opened; what the last send
  played over the map ends there; nothing is pressed
  before an answer, and a line's points light with it. One full button at a time: « valider » while
  a line is open on the map, else « envoyer » once something is answered.
  Each line shows its choices as buttons (`aria-pressed`), « je ne sais pas » first, then the
  rules' values: the shape with its stickers, three by three in the boards' order (tube, demi-boule,
  grosse boule, multi-boules, panoramique; « Multi-boules » then its « nombre de boules »),
  the height (« vers 2 m », « vers 4 m », « 6 m et + »), the tilt (drawn), who films (« publique »,
  « commerce ou entreprise », « particulier »), then « exploitant »: a field, the names it finds
  (a list of eight at most), and « proposer « <nom> » » for a name not in the list once a public or
  business class is chosen (a proposed name is read before it shows: « à relire »). The position
  and the direction are answered on the map (`carte.ts`, hooks `modifier.map-*`): the sheet stays
  (a phone's at half), « valider » / « annuler »; the map lies flat. The
  direction's target follows the pointer (a phone: it stands at the map's free centre and the map
  slides under it, the arrows move it), its field drawn live (`field.ts`), its bearing's tag on the
  side away from the camera, never over it (`room.ts tagSpot`). The view stays as it is: « déplacer »
  only brings the camera to the middle, aiming zooms by no more than the target needs to stand
  `min_target_px` from the camera, and under `add.min_zoom` a camera is put all the same, « zoomez
  pour la poser au mètre près » in the hint's place. The position has no
  pin: the camera itself is taken up (`lifted.ts`, hooks `modifier.pin`, `modifier.lift`). Its
  sticker floats over a point on the ground, by its shadow and in its four corners; where it
  stands today its grey shape stays in a dashed circle, joined by a dashed line that carries the
  distance. With a mouse it is held and put down (by the gesture's deltas), or put where one
  clicks; carried to an edge of the free part, the map comes along under it, faster past the edge,
  in one movement however long (`steps.ts`: one `moveend`, as for an arrow held down);
  put under a button of the map, the map brings it out (`room.ts`); the wheel over it zooms around
  its point, held or not; the map dragged leaves it the keyboard. On a phone it floats at the middle of the free part and the map slides under it (a pinch
  zooms around it), a tap brings the point tapped there; the arrows step it (8 px, 40 with Shift),
  « Entrée » validates. The point on the ground is the point drawn, the one the field starts from
  and the one sent. Its field goes with it, whole: the very one its sheet showed (three levels,
  streets), its direction known or not, carried from the point on the ground, then the one worked
  out on the device as it goes (`viewshed.ts`: the reaches of `optics.json`, written from
  `rules/optics.yaml` by `lacarte-jeu fields-json`, and the buildings of the basemap's tiles,
  `buildings.ts`), which the server's replaces once it rests, for a signed-in account; a visitor and
  a phone without network keep the device's. Its streets are worked out on the page
  (`go/filmedstreets.ts`); it is paled only where neither can be had. The device's leaves out neither
  roofs on posts nor car ports, which the tiles do not tell from houses. One drawing from the
  line to the draft at rest (`takeField`): it never goes out, and each new answer is loaded out of
  sight, then seen all at once (`field.ts`, two sheets by turns), so that no frame has it away from
  the camera's point; once sent, its streets stay until the map has its own. The old sticker and the
  reaches in words are off (`participate/slide.ts`); at the end the filters paint the map again as it
  is by then, never as it was before. A new camera has no field before something is known of it, then,
  its direction not known, its possible one, dotted and light.
  Always free (no magnet); « valider » waits while it has not moved, for a move too far
  (`move_max_m`) or out of the region (the build's box, in metres as it was drawn, found again
  from its degrees to a centimetre: `app.py region_box`). The map rests while nothing is touched. Once a line is answered, the draft stands on the map until it
  is dropped, or sent and shown by the map (`standing.ts`): the camera at its place, in its shape,
  with its field, the grey shape and the dashed line if it moved. While a send waits on the device
  (offline, the day's limit, a session that has ended) « pas envoyée » stands by it, as on its line
  (`draft.ts` `waits`); found again with the page or taken up again (« reprendre »), or the phone turned, it is brought
  into the free part of the map, off its buttons (`inview.ts`), its street read once the map shows its place (« … » till
  then) and kept wherever the map goes (`fiche/street.ts`); the sheet closed, a move that
  waits stays on the map, without its field, and a press opens its sheet (`waiting.ts`, hook
  `modifier.waiting`; reached by the editor's module, in the page since its start: nothing on the
  way from the pencil to the closed sheet is asked for once the network has gone).
  What is drawn at a point of the map lives in the map's container (`participate/overlay.ts`).
  The draft (`draft.ts`, pure) keeps, set aside, the answers another shape does not ask, and gives
  them back with their shape. Closed before it is sent, it is kept on the device for the tab's life
  (`kept.ts`, sessionStorage, per camera and account) and found again with the sheet.
  It makes one contribution per changed line; the panel's foot says
  « n modifications », « +points », « abandonner », « envoyer »; the send queues the pieces in
  one batch, then the sheet plays the points (`go/fiche/aftersend.ts`). « envoyer » sends what the
  screen shows, here and in « ajouter »: a line still open on the map is validated first, by the
  same checks as « valider » (`carte.ts put`); where they refuse, nothing leaves, the line says why
  and takes the focus. Another line's pencil keeps it the same way; its own pencil, Escape,
  « annuler » give it up. A place not moved, a target never aimed (`answered`) is no answer. The foot
  counts it as it is shown. Benches:
  `smoke-modifier.mjs`; tests `tests/go-modifier.test.ts`, `tests/go-worth.test.ts`,
  `tests/room.test.ts`.
- **« ajouter »** (`web/src/go/ajouter/`; boards G-Ajouter, G-Ajouter-infos, G-Noms a; `?ajouter`,
  route `ajouter`; hooks `data-go="ajouter.*"`): the steps are the module's, and say what the shell's
  panel is (`data-adding`, `ajouter.css`): for the first two, G-Ajouter's window over the map, 360 px
  beside its buttons, on a phone at the bottom on the credit, the map whole; then the panel, on a
  phone its sheet, half the screen, the camera in view in the middle of the strip over it
  (`ajouter.ts fit`): higher where the open line needs it (`host.sheet("half", least)`), never lower
  from one question to the next, as she has put it once she has pulled it; full on a screen too low
  for a question and the camera (deviations below). « Nouvelle caméra »: « Posez la caméra là où elle se trouve. » (the
  same object as a move's, « ? » until a shape is chosen, no grey shape nor dashed line: it comes
  from nowhere). It is put at the middle of what is seen of the map, which does not move; too far
  (below zoom 17) one glide of 300 ms brings that point nearer. A sheet that grows over it brings
  it back to the middle, once (`carte.ts` `putFrom`, `glide`); if cameras are near (the tiles' and the living layer's, within 15 m,
  `rules/participation.yaml` add.near_m; what counts as a double stays 5 m), « déjà sur la
  carte ? » lists them, each with its distance, the nearest first (on a phone three rows and a
  half at most, one and a peek on a short screen, then they scroll), and frames them on the map;
  on a phone the map moves, and zooms out a level at most, so that the point and every camera
  listed stand between the bar and the window (`clear.ts`; where they cannot, the point and the
  nearest first),
  over the one held, each opening its sheet, « non, une autre → » going on; asked again when the place is put
  elsewhere from its line, but for the cameras she has already said hers is not, and « annuler »
  then gives the place back as it was; then the infos (the keyboard on the shape's pencil): the gauge, the name, the rarity and the six lines answered in place
  as « modifier »'s are; the foot « n infos », « +points », « abandonner », « envoyer ». The
  name shown is the one that goes, with no window at « envoyer »: drawn and never touched, it
  follows the shape (the API draws the same, nothing is sent of it); kept or written from its
  pencil's window, it no longer changes (`chosen`, the add's `name`). « envoyer » queues the add and
  its answers in one transaction and opens the new camera's sheet once the API answers
  (`aftersend.ts`); the camera stays drawn as she has put it until the map has it (`keepDrawn`), and
  the sheet reads the API once, when all of it has left (`fiche.ts unread`; the queue's `taken` says
  what left before the sheet was there to hear it: a page loaded again as the network comes back). A build without the questions: the screen closes at once; no queue
  (contributions closed): « Les contributions sont fermées pour l'instant. »; the add refused: why, over
  the foot, nothing lost (`refus.ts`: the rule its name does not follow, a place out of the region or
  in no commune).
  Once put on its place the add is kept on the device (`modifier/kept.ts keepAdd`, one, hers only;
  a visitor's follows whoever signs in), the tab closed included: the page loaded again, Back, a camera of « déjà sur la carte ? » looked at, « + ajouter »
  takes it up again, the question asked again if it was not answered (the cameras it asked about
  are kept with the draft: a page loaded again with the map elsewhere still asks); elsewhere on the map (its
  place out of view) « + ajouter » adds another, while ✕ and Back over the filters find hers again
  (`leftAdd`), the map unmoved by ✕; « abandonner » or its send drops it.
  An add that waits on the device (offline, the day's limit, a session that has ended) has its sheet
  all the same (`fiche.ts addWaits`: its name, its lines « pas envoyée », why, « annuler »), its
  sticker on the map (`waiting.ts`); it leaves by itself, then its points are played. Without
  network its sticker stands in dashes and its sheet says « envoi au retour du réseau » (map.md 1.11).
  Refused then,
  its sheet says why; « reprendre » opens the add where it was. Benches:
  `smoke-ajouter.mjs`, `smoke-formats-add.mjs` (every touch format, sideways too).
- **The points announced** (`go/modifier/worth.ts`, on `go/game/points.ts sendPoints`): what the
  foot, the lines and the rarity say before a send of « ajouter » or « modifier » is what the API
  pays. Each piece is worth the rarity the ones before it leave the camera with, the lines a shape
  offers are paid with it, a line already paid to her at nothing, « je ne sais pas » counts for no
  information; a line not answered yet shows what it would bring. So the pieces leave in one order,
  the place, the shape, the owner, then the direction, the height and the tilt (`draft.ts items`,
  kept by the queue's `n`). An add's commune comes from the API (`POST /api/modify/preview`
  `game`); for a visitor or without network, from the map's own communes and the build's files, those a
  kept commune has included (`go/ajouter/commune.ts`: at the street the map draws no commune, they are
  loaded for the time of reading). Without either, or with another build's tables, no figure: « points calculés à
  l’envoi », « rareté calculée à l’envoi ». Held to the server's by `tests/fixtures/game-cases.json`
  (`sends`) and `tests/test_game_api.py`; `web/tests/go-worth.test.ts`.
- **After a send** (`go/fiche/aftersend.ts`, `sentlines.ts`, `sentbox.ts`; board G-Ajoutee; hooks
  `fiche.sent*`): once every piece has answered, never a part of them, on the camera: « « Nom »
  ajoutée » or « modifiée », a line per answer in the sheet's order with what it earned (one's own
  answer corrected: no figure; a line the shape offers, paled), the total. A new camera is seen as
  close as it was put. A phone: its sheet goes down while the points are played (9 s), the map
  whole; it comes up again by itself unless the screen has been touched.
- **The names** (`go/ajouter/noms.ts`, `renommer.ts`; boards G-Noms; hooks `data-go="noms.*"`): one
  dialog (focus trapped and given back, Escape closes it and nothing under it) for a new camera's
  name and for « renommer » from the sheet's name (when the API's rights allow it): the name shown
  in the field, selected, « effacer », one button « renommer » as wide as the window (✕ to leave the
  name as it was; no other draw: that button is the pseudonym window's alone), the rule's sentence,
  the count.
  3 to 24 signs (`rules/names.yaml`). A written name is checked as the API
  checks it (`go/game/names.ts checkName`), the rule in the way said under the field as it is typed
  (`refus.ts`), and that a name that looks like a person's waits for the team; a rename is posted at once, not queued, so that the
  verdict comes back to the dialog: refused, rights, offline and failed keep the field, the reason
  under it. A name the team has to look at has been taken: the field gives way to « nom envoyé »,
  the name, « L'équipe le regarde avant qu'il s'affiche. D'ici là, la caméra garde son nom : … »
  and « compris » (journey 18, `web/bench/parcours/p18-rename.mjs`; `noms.sent`, `noms.ok`: it has the focus, the sentence read with it; ✕ and Escape
  close too, the pencil takes the focus back). On a new camera nothing has been sent: a name that
  may be a person's is kept in the draft and the window says « nom à vérifier », « Il sera envoyé
  avec la caméra… d'ici là, la caméra portera un nom tiré au sort. », then « compris ».
  The field must not read as a contact's to iOS Safari, whose « Préremplir le contact » would put
  one's own name in a camera's public one: its id, `name` and hidden label (« sobriquet de la
  caméra ») hold no « nom », and the `name` says a search (`sobriquetsearch`, no hyphen). Safari's
  rules are not public and it ignores `autocomplete="off"`: proven on no iPhone.
- **« Me localiser »** (`web/src/locate.ts`): off; « Localisation… » from the tap to the first
  position (`aria-busy`); « Suivi » (the map follows the dot); « Recentrer » after any gesture on the
  map or any framing by the app; « Position indisponible » or « Pas de position : réessayez » (no
  position within the wait, then off). The first position moves the map in at most 400 ms (at once
  when it is out of view), later ones only when they differ noticeably; the position is never
  stored nor sent.
- **The site's counters** (`web/src/hit.ts`, « Statistics » below): `POST /api/hit`, one event at
  a time: `map` once the map page is shown (with `phone` or `computer`, and one word for where the
  visit comes from), `welcome` when the welcome shows; `sheet` (a camera's sheet), `dep` (a
  département's panel, never a commune's) and `add` (« + ajouter » pressed), each once per page
  load; the sheet the page opens itself after an add is sent is not one. Nothing under
  `navigator.webdriver`, nothing for the team or a test account signed in (`GET /api/me` says
  `uncounted`), no cookie, fire and forget. A device the team signed in on keeps a mark
  (`lacarte.uncounted`) and waits for that answer, sending nothing if the page closes first; every
  other device sends at once and keeps nothing, so a visit shorter than the answer counts. The
  mark is put by the first page that learns the session (a map opened before it, by a device
  already signed in, can be counted) and leaves at sign-out, or on the next page once the session
  is over or the role gone.
- **/revue** is the team's page, the suivi (« Suivi: the page » below), by its own entry (POST
  /api/review/session).

### Surveillance Go: the lifecycle and the living layer (2026-12-17, migration 028)

The API's core; the map draws the living layer (map.md 1.7). There is one mode: what is sent
shows at once (rules/participation.yaml `validation: live`, which `/api/config` and `/api/me`
still say as `validation`; the review before publishing is gone since 2026-12-26). Both also say
`osm_sending`: whether a contribution made today may leave for OpenStreetMap; it is false while
nothing published on receipt leaves (`publish.LEAVES_LIVE`), and no page then offers « publier
aussi sur OpenStreetMap ».

- Received (`POST /api/contributions`): an add or a change is `published` at once, its day
  and publication number written by the database (published_on, published_seq); a
  deletion signal stays `pending` for the team — « Je ne la trouve pas » (`verify`
  `not_found`) and the explicit request (`kind: "remove"`, stored as one with
  `payload.request: "remove"`); an opinion stays `pending`. New: `kind: "name"` (after a
  published change of one's own on the camera) and an add's `name`. The tier's rights answer 403 `tier_rename`, `tier_move_other`
  (not one's own add), `tier_request_removal`, and `rename_needs_change`; the brake 429
  `brake` (an account under 7 days old, `site_thresholds.brake_per_day`, 50),
  `daily_limit` (the team's, per account) or `removals` (deletion requests of both kinds, any
  account, taken back or not: `rules/game.yaml` removal_requests, 20 a day, sent together or not; refused and said, not
  kept by the phone). `prior` keeps what a change replaced.
- Undone, never deleted: `POST /api/contributions/undo` and `/restore` {uuid: a
  contribution or a send}, its author, any time (« Rétablir » only what she undid, the
  last word on it hers). The
  team, under `/api/review/suivi/` (reviewers and administrators): `removal` {camera,
  decision: remove | keep} (« retirer », « garder »: every request on the camera, one line of
  the journal, `removal`), `undo` {uuids, why: team | account_sweep | alert}, `restore`
  {uuids}; journalled `revert`, `restore`. Each undo and « Rétablir » is a line of `contribution_events`.
- A name the team refuses is refused for its camera (2026-12-23, `lacarte.api.written`): one
  question, « did the team refuse this text on this camera? », asked by every way in and every
  public answer. The text is compared by its letters and digits, case and accents aside; the
  answer is the team's last word on any line that says it (a rename or the name an add was
  sent with, by anyone, before or after, account deleted or not: `contribution_events`, a
  refused add's name taken over by the row beside it). Until « laisser »: it is not the
  camera's name though another line of it is published, it is written in no public answer, it
  waits when anyone sends it again, and its author cannot put it back. « Laisser » gives it
  back to every line that says it. A different name of before, never refused, is the
  camera's again.
- Put back to decide (2026-12-23, `lifecycle.wait`): such a name never comes back on the map
  by « rétablir » or « défaire »; it waits in « à trancher », where « laisser » alone
  publishes it (`lifecycle.restore` is the one door from undone to published, `decided` that
  gesture's or a text already in force through another line). So does a request whose « retirer »
  or « garder » is undone. The database never sends a published row back to `pending`: it
  stays undone, and its last event is an undo, why `alert`, not the team's (029's « held by
  no one »; `written.LAST_WAITS`). An add put back comes without the name written with it, taken
  out of the add into a `name` row of its author's that waits beside it (`hold_names`; a
  deleted account's is off for good, a row having an author). Its author may take back what
  waits.
- The effective state (`lacarte.api.state`): the build's camera, or a published add, with
  every published change applied in publication order; six lines (position, shape, owner,
  height, direction, tilt) each `surveyed`, `assumed`, `empty` or `offered` (a kind with no
  direction or tilt to ask), « relevés » n/6. Its field is computed when a change is
  published, undone or restored (`live_fields`), never on read; the row keeps the fingerprint
  of what it was drawn from, and stays while its camera is off the map: put back as it was, a
  camera is not computed again.
- Read by everyone, signed in or not, `no-store`: `GET /api/camera?camera=` (the state, the
  stored field when it differs from the tiles', the game's extras, the history; 404 unknown
  or hidden, 410 removed), `GET /api/camera/history?camera=`, `GET /api/live?bbox=` (`&points=1`: without the fields)
  (bounded as /api/proposals: the added, moved, reshaped and removed cameras of a view,
  with who films in the tiles' code and their field). The history: each published, undone or accepted change with what it
  replaced, each undo and « Rétablir » (by the team or by its author), each refused
  deletion (« conservée »), the OSM fact last; days only; the author's pseudonym only when
  she signs, else anonymous, counted, and `profile: true` beside it when her profile is public
  (`participants.profiles` lists them; `auth.PUBLIC`): the page's link. Of a private one the answer
  says nothing more, not even a « false », and `GET /api/profile` answers it as an unknown one:
  the same 404. A written name undone, by the team or its author, is
  written nowhere in public, unless the same text stands there through another line and the
  team has not refused it (`state.Names`): its entry stays, `value` null and `withdrawn`
  (« nom retiré »), as does the « avant » of a later change (`prior` null,
  `prior_withdrawn`); an undo or a « Rétablir » that changed nothing is not told
  (`state.told`). The team reads it in its journal, its author in her own export. An
  operator's name typed by hand (`operator_proposed`) is told only once the old review
  accepted it as typed (`operator_name`): a change published on receipt, or from « à
  regarder », says its class alone, undone and put back too; the acceptance refused or
  undone takes the name off the row and the entry out of the history. What a build had
  applied stays in `/api/camera` and in the map's files until the next build; a name
  accepted, then replaced by a later accepted one (`superseded`), stays told: no route
  refuses it. An operator of the known list stays written.
- Nothing published without review leaves for OSM (the selection keeps every row that was
  ever published) or for the build (db/export_contributions.sql reads accepted rows only).
- Old client: `/api/proposals` shows a published move or add (`s: "published"`), never an
  undone one; « Vos contributions » says « publiée », « annulée » (« en attente », with
  « annuler », for what the team has to decide on though its row is undone: a name held, a
  request put back; GET /api/me/contributions `waits`); the withdrawal answers 409
  on a published row: « Retirer » on the phone and a send refused or cut on its way then undo
  what had arrived (`participate/api.ts` takeBack: withdrawn while it pends, undone when it
  was published on receipt), so that « rien n'en est gardé » holds.

### Statistics: what is counted (2026-12-28, migrations 021 and 036)

Totals only: a time, a name, a number. `map` and `welcome` by the hour (`site_counters_hour`,
folded into Paris days after 7 days); every other counter by the Paris day only (`site_counters`),
never the hour: an add's, a sheet's or a sign-in's would give back the hour of its author's
contribution, in the base as in its backups (DECISIONS 2026-10-16, « le jour, jamais l'heure »).
Days fold into months after 13 (`lacarte_retention()`). No identifier, no address, no header
kept; no row holds two counters, so none can be crossed.

- `POST /api/hit` {`event`, `device`?, `source`?, `dep`?}: one more on each counter named, in one
  transaction; 204 always. A robot (rules/stats.yaml `bots`) or a counter at its cap
  (`hourly_cap`, `daily_cap`) adds nothing. No connection, or a row held, for half a second: the count is let go, the answer goes.
- `source`: chosen in the browser from `document.referrer`, which is never sent: `direct` (none),
  `search` (`search_engines`), a site of `sources` by its name, `other` for every other one; none
  within the site. The API folds an unknown word into `other` and keeps no name. The site sends
  `Referrer-Policy: no-referrer`, so a reload or a link from one of its own pages reads as
  « adresse tapée ou lien privé », as does a return from OpenStreetMap's sign-in.
- `signin`: counted by the API when a session opens, on the day, never for the team or a test
  account. Hours counted before 2026-12-28 fold into their days as before.
- « ajouts reçus » are no counter: the new cameras the API received on the period's days, read in
  `contributions`; the team's and test accounts' left out, and those withdrawn, refused or undone
  since. A camera the team deleted since stays in them: it was received. An add waiting offline
  counts the day it arrives.
- `GET /api/review/stats?period=24h|7d|30d|13m` (administrators): the period's points (hours,
  Paris days, months), its totals and those of the period before, the month before's devices, and
  what splits the openings (`parts`, `sources`, four `departements` at most). Only the openings
  have an hour: over 24 h the splits are today's. Under `min_openings` (10) openings over the
  period nothing is split (`few`) and no hour is said (`points` empty, `hours_few`; the old
  `hours` block has its total alone). Every figure of a split (device, source, département,
  sheet, « + ajouter ») is `"few"` under 10, else to the nearest ten, a half upwards
  (`split_step`): the API never says it as counted. The totals (openings, changes, accounts,
  adds received) are as counted. A month before is said only with both its devices from 10.
  `null` is « not counted », with `since` saying from when; never 0. « changements » are the
  sends received, « comptes créés » by `created_on` (an account from before migration 028 has
  its month only, so the days before say since when). Without `period`, the blocks of
  2026-10-17.
- `statistics.csv`: a day's row has its openings, welcomes, sign-ins, changes and decisions; what
  splits the openings is on the months' rows only, said as on the screen: `<10` under 10 (every
  split cell of a month under 10 openings), else to the nearest ten. `add_received` is a total,
  as counted. Blank before a counter began.
- What the rounding is for: two figures subtracted (a period from a longer one, a month from the
  13) no longer give a small one back as it was counted. It does not hide everything: a figure
  can still be bounded, and at the edges an exact total beside rounded parts can fix one. The
  floor counts openings, not people: one person reloading passes it.

### Suivi: the team page's API (2026-12-17, migration 030)

The API (`lacarte.api.suivi`), read by the page below, at /revue, behind the same
protection. Every route under `/api/review/suivi/`, a privileged
session (as /revue's). Days only, never a time of day; a test account's rows out of the
figures.

- Roles: a reviewer has the header, « à trancher », « changements » and the journal, with every gesture they
  offer; an administrator also « comptes » and « réglages » (403 `admin` otherwise); the
  whole sweep of an account, a role, blocking, deleting and the settings after the password
  again (403 `reauth`). `GET summary` says the role and its `tabs`.
- A change: a contribution that is no opinion, no « je ne sais pas » (unknown, not_visible,
  unsure), neither withdrawn nor refused; its day the server's (`received_on`; the phone's
  for the rows before 028).
- Header (`GET summary`): « à trancher » = the list's items, as requests (deletions, held
  names) and alerts (bursts, disagreements, duplicates, published names);
  « changements depuis hier » = the changes of yesterday and today, and the share of them
  undone; « sur place » = the share of the changes of the last 30 days made on site;
  « comptes actifs » = the accounts with a change in the last 30 days, neither disabled nor
  test, and « arrivés aujourd'hui » those of them created today. Shares in whole percents,
  half up.
- « À trancher » (`GET watch`), one list in this order, each item typed (`type`, `group`,
  `day`, `camera` and its `label`: street, commune, kind; `account`; `facts`; `detail`;
  `dismiss` for an alert). A camera no build has (an add) is in the commune whose outline holds
  it, and in the street of the build's nearest camera only when that one stands within
  `review.add_street_within_m` (rules/participation.yaml), in the same commune; else the commune
  alone (`lacarte.api.places`; the journal groups by that commune):
  - `burst` (« rafale »): an account younger than 7 days on the day it made more than
    `burst_per_day` changes still published or pending, the latest such day of the last 7;
    detail: changes by kind, on-site share, communes and streets with counts, how many
    another account already confirmed (a published « toujours là ? oui » or the same answer
    on or after its day; a move within 3 m, a direction within the confirmation's degrees),
    `published`. An account of any age with more deletion requests waiting than
    `removal_requests.alert_over`, whichever days it asked, is one too (`only: "removal"`: told and swept for them alone);
  - `removal` (« suppression »): per camera, its deletion signals to decide on: people; on
    site or from afar, those who no longer saw it; `requests`, those who say it is wrong or a
    duplicate, whom nobody asked where they stood (« 1 personne, fausse ou en double »);
  - `disagreement` (« désaccord »): a camera's line (or name) published at least
    `disagreement_changes` times with two values at least in the last 7 days: its values in
    order, the accounts, the first day, its rows;
  - `duplicate` (« doublon »): a published add closer than `duplicate_m` metres, where each
    was placed, to a tiles' camera or another published add, neither removed nor hidden: the
    distance, the adds' accounts, whether an add's author said it was another camera, and
    each side (`camera`, its `name`, `added`, the `day` of its add);
  - `name` (« nom à vérifier »): a camera's current name, published, or held (a `name` received
    undone while « noms » is on, a rename's or an add's: « the game » below), that
    `lacarte_jeu.names.maybe_person` flags, and any name put back to decide, flagged or
    not (`facts.again`); not while its add is undone. One item per camera and text, however
    many lines say it (`facts.times`), and where it reads now (`facts.shown`: `name`, the
    camera bears it; `history`; null);
  « C'est normal » (`POST dismiss` {alert, subject, day}: the item's `dismiss`) hides an
  alert until a newer day: a new burst, a new disputed change, a newer add.
- Gestures (POST, each one transaction and journalled with the actor and the day):
  `removal` {camera, decision: remove | keep} and `undo` / `restore` {uuids} (the
  lifecycle's); `sweep` {account, day, keep_confirmed} (« tout annuler, sauf les n
  confirmées »: undone `account_sweep`, and its deletion requests that wait refused, one line of
  the journal, `refused`, which `reverse` gives back whole; `only: "removal"`, those alone;
  without a day, every change of the account: administrator); `settle` {camera, line, keep} (« trancher »: the line's other values of
  the 7 days undone; `keep: "base"`: all of them, OpenStreetMap's stays); `merge` (below);
  `name` {uuid, decision: refuse | keep}
  (the text of that row on its camera, all its lines: those waiting kept — restored, the
  alert dismissed — or refused, `game.decide_held`; none waiting, the one in force undone; an
  add's own name taken out of it and refused, the camera's drawn name back: offered on the
  add's line of « changements », whose information says `erasable`); `limit` {account, per_day} (the account's own cap,
  429 `daily_limit` beyond it); `group` {key, action: undo | restore} (a journal group);
  `reverse` {seqs} (« défaire » a team gesture: what it changed put back, or waiting to be
  decided on again; 409 `not_reversible` for a role, a block, a deletion, a setting, or one
  reversed already, `nothing` when nothing of it is left to put back). A « publier » or
  « refuser » of the old queue (before 2026-12-26) is read only (`undoable` false, 409
  `not_reversible`), but on a deletion request: only a request and a name wait for the team
  (`game.DECIDED_ON`), anything else would wait where no one sees it.
  What `undo`, `restore`, `group` and `reverse` do and what the journal says they will do are
  one computation (`lacarte.api.moves`: `moves`, `effect`, `do`); a request that waits is not
  « rétabli », nor what its author undid herself, the last word on it (409 `not_undone` when
  nothing else is asked). `group`, `sweep` and `settle` touch only what the page
  showed: the entry, the burst, the account or the disagreement carries `seen` (where the
  changes and their undos were when it was read, and how many it counted), the gesture sends
  it back (422 `seen` without it), and answers how many came since, left alone (`arrived`);
  409 `changed`, nothing done, when nothing of it is left or there are more than it counted.
  `undo`, `group` and `reverse` say the cameras other deletion requests keep removed and how
  many (`still_removed`); `restore`, `group` and `reverse` how many wait (`waiting`).
  The right a gesture asks is asked to reverse it: what « annuler tous ses changements » undid
  comes back, whole, by group or one by one, by an administrator after the password again.
  Role, blocking and deleting an account are /revue's routes (`/api/review/account/role`,
  `/state`, `/delete`: its contributions stay, signed « anonyme »).
- A merge (`POST merge` {keep, drop, answers, take, seen}; `lacarte.api.merging`, migration
  031): the add dropped and what was published on it are undone (why `merge`), and the lines the
  camera kept lacks (assumed or empty) are taken from it: a copy of the change on the camera kept
  (`merged_from`), its author's, with its day, its « sur place » and its points. `answers: false`
  takes nothing; never the position nor the name. Only an add can be dropped (409 `not_an_add`);
  409 `changed` when the sides are no longer what the page showed (`take`, `seen`). One
  information, one place: of a change and its copies one at most is published (a unique index
  holds it), a line of a camera
  pays its author once (`score.once`), and the copy a merge undone leaves behind is said nowhere.
  « Défaire » it at any time after: each change goes back to its own camera with what happened
  since taken into account. What its author or the team undid on the camera kept stays undone —
  by its author under the number she sent, or the copy's: `POST /api/contributions/undo` and
  `restore` follow the information wherever it is; a
  change made meanwhile on the camera kept stays there; the camera dropped, taken off by something
  else since, stays off, and the copies where they are. The written names of the
  camera dropped come back as they were, shown, replaced, refused or waiting: a merge says nothing
  of a text. One the team refused since comes back to decide.
- What a line shows once chosen (`lacarte.api.views`: a camera's state, its six lines, its field,
  as the map draws them; the last 400 fields are kept in memory, by build and by what makes
  them; `no_field`: `indoor`, `removed`): `GET item?key=` (« à trancher », `lacarte.api.tranche`:
  a duplicate's two sides and what each merge would take, a deletion's voices for and against,
  a field per opinion of a disagreement, a burst's points and streets, a name's two texts and
  why it waits) and `GET change?key=`. The lists carry no field.
- « Changements » (`GET changes?what=all|adds|edits|removals|team&part=all|new|seen&area=
  &account=&cursor=`, `lacarte.api.changes`): what has appeared, newest first, one entry per
  person, camera and day, 50 a page by an opaque cursor; each information is an `add` (the line was
  empty or assumed), a `change` (before, after) or a `confirm`; `GET change?key=` its sheet (before,
  after, now when it has changed since, what did not move, the nearest camera of an add, what
  `undo` and `restore` would do); of a team's gesture (`t26`, one of its numbers) the camera it
  was about with its field, the one a merge dropped, or the points of several. `GET areas`: the
  départements, the communes and the people of the filters.
- « Depuis votre passage »: a mark per member of the team, in publication and journal numbers,
  never a time (`suivi_marks`, `suivi_looked`): `POST seen` {lines, mark} marks the entries
  looked at (a team's line by its last gesture, `t26`, its `key`; an account's lines go with it
  when it is deleted), or all up to the `mark` the page read;
  opening the page marks nothing. Another
  member's mark is their own; at a first visit, what came before yesterday is seen.
- « Voir » (`GET map?account=&day=` or `?cameras=a,b`): the cameras at their effective
  position (an undone add where it was placed), with the changes asked about.
- Journal (`GET journal?filter=all|adds|changes|removals|team&days=7|30&before=`): newest
  first by whole days, at least 60 entries a page, `next` the day to ask `before` for, `left`
  the entries after it. The changes of one account, one day, one kind (add, change, seen,
  removal) and one commune are one `group` from 3 (« a ajouté 41 caméras »: its `n` changes,
  the `cameras` they are about and those of them seen on site, `cameras_on_site`: the words
  count cameras; its `statuses`,
  « tout défaire » / « tout rétablir » by its `key`, the latter leaving what its author undid
  herself), else one `change` each (its line,
  `prior` → `value`, an add's name, its street; « défaire » / « rétablir » by its uuid); the
  team's lines then (`team`: the actor, `you`, the action, how many, the account and camera
  when one, `undoable`, `reversed`; those written one per contribution together by day,
  actor, action and whether they were reversed: a line « défait » holds reversed gestures
  only; its gestures apart in `parts`, each with its `seqs`, to reverse one of them). What
  « annuler », « rétablir » or « défaire » would do now is counted on read (`undo`,
  `restore`, `effect`: what leaves the map, comes back, waits, leaves « à trancher »
  (`drop`); `times`, how many lines say the names withdrawn; `same`, what changes nothing on
  the map; `kept`, the cameras other requests keep removed; `locked`, an administrator's to
  put back); a change that waits has the status `waiting`, a name published in a line but
  refused on its camera `undone`.
- Comptes (`GET accounts?q=&scope=active|all&offset=`, `GET account?id=`; the
  blocked ones come last in the active scope): pseudonym, role,
  month, created today, changes, published (what « annuler tous ses changements » would
  undo), undone, on site, adds, modifications, verifications,
  points (the game's score, `game.score`: legacy and counted), whether the profile is `public`
  (its link is offered only then), whether « à trancher » holds it; the most changes first, 50 a page.
- Réglages (`GET`/`POST settings` {key, value}): contributions and sign-ups open, the morning
  e-mail (a stored switch: the server has no mail relay and its configuration is frozen, so
  nothing is sent; `GET digest` is what it would say, `quiet` when nothing waits), the
  thresholds within their bounds (422 `bounds`: burst and brake 1–1000, disagreement 2–50,
  duplicate 1–100 m), « noms » (`names_hold`, 0 or 1).

### The team's access keys (2026-12-26, migration 032)

`lacarte.api.team_keys` (webauthn 3.1.0), `web/src/review/passkey.ts`: passkeys, a finger, a face or
the device's code. None is ever required; an account without one enters and confirms by its
password alone, as before.

- The entry: `POST /api/review/session` answers 204 and the session without a key; with one, 202
  {key: the options} and a 5-minute cookie, no session: `POST /api/review/session/key`
  {credential} opens it (401 `challenge`: too late, another browser's; `served`: answered already,
  the answer lost on its way; `key`: refused).
- A gesture that asks the password (« The password again » below; 403 `reauth`): `POST
  /api/review/reauth/options` says {key: options}, or null for the password; `POST
  /api/review/reauth/key` (422 `challenge`, `served`, `key`) is worth the password. The password
  alone is then refused (403 `key`).
- Safari asks the device only in a gesture, which one request may separate from it, for 10 seconds
  (webkit.org/blog/11312); it refuses at once otherwise. The options received are held
  (`passkey.ts` `Held`), and the button asks the device in its own click, without the network: at
  the entry, before a grave gesture, for a new key, for the account's deletion.
- Deleting one's account (`POST /api/me/delete`): 202 {key: options} once the password is right, then
  the same with `credential` (422 `challenge`, `served`, `key`).
- A deletion, one's own or an administrator's, waits 10 seconds at most for the gestures under way,
  then answers 503 `busy`, nothing deleted: « le site est trop occupé : réessayez dans un moment »
  in the account, the page coming to it, the line read again in the suivi. Deleted meanwhile from another
  device: 401 `session`, as what its owner was sending.
- An administrator's only: another role given (« comptes », or the server's command) forgets the
  account's keys (`keys_forget`) and ends its sessions; the question says it.
- One's own, an administrator's (« réglages »): `GET /api/review/keys` {available, max, keys: [{id,
  name, added, used}], entries: [{day, how, ok, key, n}]}; `POST keys/options`, `POST keys` {name,
  credential}, `POST keys/remove` {id}, each after a fresh proof. Adding or removing ends the
  account's other sessions; the last one removed, the password alone enters again. An entry and an
  addition lock the account's row: no session of the password alone outlives the first key.
- Checked: the person verified, the origin (ALLOWED_ORIGIN) and its host as rpId, no frame of
  another site, a challenge that serves once, for one purpose, account and browser, 5 minutes in
  memory; the counter must grow unless it is always 0 (a synchronised key). A site served by an
  address, not a name, has no keys (`available` false).
- Kept: the key's public half, its counter, the name its owner gives it, the days added and used;
  of the entries, the day, the means, let in or refused, how many times, 12 months (`how`
  `no_key`: the right password and no key after it, « bon mot de passe, clé absente »; it gives way
  to the key's entry when the key follows). Both are in the backups; a restore names the accounts
  whose key did not come back. Never an
  address, an hour, nor what the device is. Both go with the account, and are in its export
  (`team_access`).
- A key lost with no other left: `lacarte accounts forget-keys PSEUDONYM` on the server
  (SECURITY.md). The journal keeps the three gestures (`key_add`, `key_remove`, `keys_forget`);
  « changements » does not list them. Back on the API before migration 032, the password alone
  enters.
- Bench: `web/bench/smoke-keys.mjs` (the gate's steps « keys »), behind a real Caddy, with
  Chromium's virtual authenticator; `tests/test_team_keys.py` for the answers no browser gives.

### The team deletes a camera, and the password again (2026-12-27)

- `POST suivi/delete` {cameras: one or two} takes any camera off the map, from OpenStreetMap or
  added, duplicate, disagreement, name or burst; `POST suivi/reverse` {seqs} of its journal line
  (`hide`) puts it back, row for row. It is a line of `hidden_cameras`, which the living layer, the
  lists, the search, the filters, the territories and the counts leave out at once, and the next
  build too; no contribution, name, survey, point or merge is touched. A second deletion, or a way
  back already taken, is said (409), never done twice.
- Put back, the answer counts what became of it: `cameras` on the map again; `next_data`, a build
  left it out since (`hidden_cameras.applied_build`) and it returns with the next one; `add_undone`,
  its add was undone meanwhile and there is nothing to put back. The page says each. Once out of the
  data, the line and its sheet read what the journal kept when it was deleted (`detail.bore`: kind,
  owner's class, street, commune, the drawn name; a written name by its row's number, silent once
  refused). An administrator's « Retraits » keeps nothing.
- Points: what was counted stays; what still waited waits while the camera is off the map
  (`score.py`) and counts once it is back; the last of the 7 days is counted. The camera leaves its author's list; a contribution of
  hers on it that waits says « contestée : attend l'équipe ».
- `GET /api/camera` answers 410 `removed`: the sheet of a link says « Cette caméra n'est plus sur la
  carte. » A send arriving after is refused the same way and kept on the phone.
- « The password again »: a route that needs it answers 403 `reauth`, with `for`, the gesture
  (`app.py` `proved`). `POST /api/review/reauth` {password, for} (or `reauth/key`) gives {proof}, sent
  back in `X-Proof`: 60 seconds, once, that session, that account, that gesture alone (`auth.py`
  `Proofs`, in memory: a restart asks again). Without `for`, 204: the 10 minutes of the settings and keys.

| Gesture | Password |
|---|---|
| an account deleted, all its changes undone, its role, blocked or not, a limit set to 0 or lifted from it (or either line undone), its access cut, its password reset, a file | each time |
| « tout annuler » a burst or a camera's changes, over 10 lines | each time |
| the site's settings, access keys | once for 10 minutes |
| a camera deleted or put back, a change undone, a question decided, a merge, a name | never: undone from « changements » |

  Undoing « annuler tous ses changements » from « changements » keeps an administrator's 10 minutes.
- The files (`exports.py`, `GET suivi/export?file=`): `cameras.csv`, `cameras.geojson`,
  `contributions.csv`, `statistics.csv`, sent by packets of 64 kB (line by line, WebKit took
  minutes). Each is written whole first, to a temporary file without a name, one export at a time
  for the whole site and 2 minutes at most, its connection given back before it is sent (5 minutes
  at most): a browser that reads no more holds nothing. Another one asked meanwhile waits 10 s, then
  409 `export_busy`. Column names are English identifiers, the values the API's; days only; `direction_deg` a
  text (« 0;180 »). A name the team refused on a camera is in none, whatever row says it;
  `contributions.csv` has no line of a camera deleted or taken off at
  someone's request; one confirmed gone keeps its own. Tests: `tests/test_suivi_delete.py`, `test_suivi_password.py` (a test per
  line of the table), `test_suivi_export.py`, `test_export_held.py`.

### A camera that is not on the map: four cases, never confused (2026-12-28)

| | 1. Deleted by the team, wrong or a duplicate | 2. Taken off at someone's request | 3. Gone from OpenStreetMap | 4. Sent to OpenStreetMap, then refused or reverted there |
|---|---|---|---|---|
| Kept in the database | `hidden_cameras`: id, day, `why = 'wrong'`. Every row about it untouched | The same row, `why = 'asked'`. Nothing of who asked: no name, address or message | Nothing on the hidden list. What was said of it keeps its rows | The contribution, and `osm_publications`: `conflict` and its reason for a refusal. A revert made later: nothing, the row stays `published` |
| The team sees | « changements »: « fausse ou en double »; its sheet too, with « remettre la caméra » | The same line and sheet: « à la demande de quelqu'un » | No line of the team: nobody here took it off | Nothing leaves today (`osm_sync`, `osm_write_live`). The person reads the refusal in her settings |
| Everybody else sees, who added or reported it too | « Cette caméra n'est plus sur la carte. » (410 `removed`), an empty history; not in the lists, search, counts, files, profile of who added it | Exactly what 1 shows: same answers, same words, no reason in any of them | « Cette caméra n'est pas sur la carte. » (404 `unknown_camera`), an empty history: never said to be anybody's deletion | The camera as it is here: what OpenStreetMap refuses is not taken off the map |
| At the next build | Left out from the first stage; `applied_build` set. One of OpenStreetMap's then answers 404, as an unknown one; an added one stays 410 | The same, and it stays 2 even if OpenStreetMap loses it too: the list is by id | The extract has it no more. Its replayed contributions (`validated`, `applied`, `superseded`) settle as `conflict`, `osm_deleted`; the published ones stay, on a camera no map has | The camera stays as published here, refused or reverted: a build reads OpenStreetMap, not what became of a sending |
| The way back | « remettre la caméra », one click | The same, after a question that says someone asked for it (409 `asked` without its answer) | It is mapped again there, or added here | Decided there; here, another send |

- One rule (`lacarte.api.hidden`): a camera off the map, whichever way it went (« supprimer », a
  request granted, « introuvable » or « fausse ou en double », « Retraits », a merge), may be said
  « à la demande de quelqu'un ». The list then holds it, and those merged into it, as `asked`
  (`ask`), and one door leads out (`put_back`), which refuses without the question's answer (409
  `asked`). Whatever is done to its contributions meanwhile (« annuler » in « changements » or by
  their author, « rétablir », a merge undone, an account's changes given back), it stays off.
  Tests: `tests/test_asked_back.py`, every way off by every way back.
- When in doubt, `asked`: it is the column's default, and what migration 038 reads of every camera
  listed before it but those whose last line is a deletion of the team page, not undone since. A
  mistake that way costs a question; the other would show a camera someone asked to take off.
- One answer outside the team, whichever way a camera left the map (`told`): deleted for either
  reason, by a request granted for either, or merged into one that left. Its history, its
  commune's and `/api/proposals` say nothing of it, `/api/camera` answers 410; for who added,
  changed or reported it too, `withdraw` and `undo` of any request about it answer 409, granted or
  still waiting, and its points that waited wait (`score.py`). A camera merged into one still on
  the map is told of as before. What each reads of their own requests says what was decided of
  them (« validée », « en attente »), never why the camera left. Tests:
  `tests/test_off_the_map_alike.py`, every way crossed with every reading and gesture, before and
  after the reason changes.
- A request taken back or refused is told in the history without a name, the camera on the map; an
  export has, of a line about a camera taken off, its day and its gesture alone, never which
  camera nor why.
- An add put back by its author, merged meanwhile into a camera taken off since, stays off with it,
  for the same reason (`hold`); a deletion request is never put back by its author: she asks again.
- One gesture deletes, with the reason `wrong`, and asks nothing; what says it is done offers the
  other (`POST suivi/why` {cameras, why}), which the sheet offers too, both ways, for as long as the
  camera is off the map, whichever way it went (`may_say`); not on a merge's line, whose place on
  the map has a camera still. « Retraits » from « changements »: anyone of the team says why, an
  administrator puts back, after the password (`admin`). The change is journalled (`why`: from, to) but is no line of its own in
  « changements »: the deletion's line says the reason that stands, or the last one it had once the
  camera is back.
- `/api/review/hidden` and `python -m lacarte.api.hidden add` are for what someone asked: they write
  `asked`, over a `wrong` too.
- The journal goes after 12 months and the list stays: the reason is read in the list. The line that
  puts the camera back is gone by then: `/api/review/hidden` {hide: false}, or `hidden remove`.
- « toujours là ? non » granted by the team is none of the four: the camera is gone from the street;
  everybody else is told what they are of 1 and 2. Granted on « fausse ou en double », it is the team's case 1 said by
  a contributor, and undone from its line. Either may be said case 2 afterwards.
- What the code sees of case 4, and what must exist before anything leaves: `DECISIONS.md`,
  2026-12-28. Tests: `tests/test_four_cases.py`, one per case.

### Suivi: the page (2026-12-26, boards V-Suivi-*; 2026-12-27, boards 4.1 to 4.5)

/revue is the suivi (`web/src/review/main.ts`, `web/src/go/suivi/`): Surveillance Go's
tokens (`data-ui="go"`), the boards' markup through the template engine (`frame.html`,
`parts.html`), every string in `fr.json` (`go.suivi.*`). A list on the left, the sheet of the
line chosen beside it; on a phone (under 900 px) one or the other.

- The way in (`suivi.signin`): the pseudonym and the password of a reviewer or an
  administrator. A refusal is one sentence, whichever of the two is wrong; too many tries, no
  network and a session that ended are said apart. A contributor signed in on the map is told
  she is not of the team. In again, the page is where it was (its address).
- The bar: the brand (to the map), « équipe », « sortir ». The tabs with their counts (a
  reviewer's « à trancher » and « changements », an administrator's « comptes », « statistiques »
  and « réglages » too; « registre » last in a build with the index), then the figures of
  `GET summary`. On a phone the tabs wrap on two rows. A reviewer who asks for « comptes »,
  « statistiques » or « réglages » is told they are an
  administrator's. The address holds the tab (`vue`), the line (`ligne`, `compte`) and the
  filters (`quoi`, `ou`, `qui`); the old `vue=a-regarder` and `vue=journal` still open.
- « à trancher » (`GET watch`): one row per question (rafale, suppression, désaccord, doublon,
  nom à vérifier) with its sticker or its number, where, since when. No button in a row, of any
  list: the gestures are the sheet's.
- « changements » (`GET changes`): what, where and by whom, then « depuis votre passage · N »
  and « déjà vus · N », each member's own. A row is a camera, an account and a day, with each
  information's sign: « + » an add, « ≠ » a change, « ✓ » a confirmation, spoken as a word. A
  line opened is no longer new (dimmed where it stands, counted at once: `POST seen`);
  « tout est vu » does it for all those the page has read. The team's own gestures are lines
  too (« l'équipe »).
- comptes (`GET accounts`): every account, those active this month first, then « les autres », each
  part a page at a time (`offset`, `others`), test accounts marked; the search is among all, and
  the header says « 22 comptes, 14 actifs ». The sheet
  (`GET account`, `GET map?account=`): the cameras on the map, the figures, « ses
  changements », the profile when it is public, then the gestures. One's own and the protected
  accounts have none that would lock their owner out. Typed again, only the last search counts.
- statistiques (board V-Suivi-stats, `stats.ts`, `stats.html`; « Statistics » above): the period
  (30 days first), four figures, the openings and the changes as bars (24 h: openings by the hour,
  no hourly changes), then « de la carte à l’ajout » (… « ajouts reçus »), « d’où viennent les
  visites » and « les plus ouverts » (24 h: « aujourd’hui » under each). Under 10 openings a list
  says « moins de 10 ouvertures »; a line under 10, « moins de 10 »; the others are to the nearest
  ten, « arrondi à la dizaine » said once under the lists (the share and the bars are worked out
  from the rounded figures). « au téléphone » is a share from 100 openings on the period, the
  month before's too (`share_min_openings`); under, « — », « à partir de 100 ouvertures ». Over 24 h with fewer than 10 openings, « à partir de 10 ouvertures »
  in place of the chart and of its table. Another period asked, the
  figures shown are dimmed, « chargement… » in the note's place; a failure leaves the error alone. A pointer, a finger or ← → on a chart says one bar; « en tableau » puts the same
  numbers in a table, the latest first. A number not counted is « — » and the screen says since
  when; nothing counted yet, « pas encore compté ».
- réglages: « exporter » (one file at a time, which stops no other gesture), « vos clés d'accès » and « dernières entrées » (above) on the right, under
  the rest on a phone; then (`GET`/`POST settings`) the three switches as oui/non, the thresholds in fields;
  a value out of its bounds is refused with them.
- The sheet: its title and place, « 3 / 77 » and ‹ ›, the map, a table « avant / après » (or A
  and B, today and proposed), what is the same, the gestures. ‹ › and the ← → keys go from row
  to row over the end of the list's page, never while a field is typed in; ↑ ↓ in the list open
  the row beside it (on a phone they move the focus only). The next row's sheet is read in
  advance; a sheet is kept a minute.
- The map (`carte.ts`): one `maplibregl.Map`, still (no gesture), moved from sheet to sheet;
  the site's own style, streets, buildings and stickers (`mapstyle.ts`, `paint/`), without the
  public page. What comes late for a row left is dropped (`opens`, and the scene drawn). The
  frame holds every place and field said, from half a metre to the whole country.
  - Fields (`field.ts`): level 2 (« reconnaît ») of the estimate 1; for a camera that recognises
    nobody (6 m and more, looking far), level 1 (« détecte »); a before and an after are drawn at
    one level. A frame drawn at level 1 says so, after the camera in force: « dessiné là où elle
    voit quelqu'un, sans pouvoir le reconnaître » when it recognises nobody, else (a before, an
    undone value or a duplicate asked for that level) « dessiné partout où l'on voit quelqu'un,
    même sans pouvoir le reconnaître ». New or first, dots; the second, hatching;
    before, grey dashes and nothing inside, drawn over the others on a ground line. The patterns are drawn for both modes and read in
    grey (one is a grid, the other lines). A field under 3 m is said in a note: « presque rien :
    un mur est juste devant ».
  - Two cameras nearer than a sticker is wide are pushed apart (`place.ts` spread), a line from
    each to its point; of the tags « avant », « après », A, B, the distance, none covers
    another.
  - What is drawn full is in force. Undone, a field is a grey outline, « annulé » ; the head of
    the sheet says once that the line is undone, and by whom. « depuis » is only for what someone
    changed on the camera afterwards (`since`).
- A gesture sent shows at once: « … : en cours… » in the strip, its button inert. One at a time:
  another pressed meanwhile is told so. With no answer in 20 s, or an answer lost, the page reads
  the line again before it says whether it was done, not done, or that it does not know (« relire
  la ligne »). Done without its answer, it still says « pour le défaire », the gesture's line
  found among the team's (`gestes.ts gestureLine`). An answer is written only on the account or the line it was sent for; the
  password's window names the gesture and whose it is. No code of the server is ever shown.
- What opens in the place of a gesture (the next row, or its own line as it is now) rests 700 ms:
  its buttons and links do nothing, unseen; nor does the second click of a double one, ever
  (`gestes.ts` `resting`): a double press acts on one line. « pour le défaire » rests as long when
  it appears.
- After a gesture the focus is on the title of the line that opened, or on what is said when none
  did (nothing left to decide, an account deleted on a phone). A second press takes it nowhere,
  wherever it falls; after a question opened, it stays on « confirmer ».
- By the keyboard: Enter on a row goes to the sheet's title, Escape or « ← » back to the row. A
  key held down presses once: it confirms nothing.
- « supprimer la caméra » stands at the right of every sheet's gestures (« supprimer les deux » on a
  duplicate) and asks nothing: « fausse ou en double ». What says it is done offers « à la demande
  de quelqu'un » beside « pour le défaire → », then the other way round; the press changes the
  reason and leaves the row now open as it is (`suivi.ts offer`). The camera's lines then offer
  « remettre la caméra » alone; its own line, in « changements », says why, who deleted it, what it
  bore, where it came from, and a quiet button gives it the other reason (`sheets.ts reason`).
  Someone's request comes back only once confirmed, after the sentence that says so.
- A gesture that takes something away, or touches several lines, says what it will do, counted
  by the server (`effect`), in the buttons' place, and waits for « confirmer » (filled, focused);
  « laisser » or Escape give it up, the focus back on its button. It touches what the page
  showed; what came since is left alone and said. The others (« la garder », « publier »,
  « rétablir » one information, opening again) act at once. Those the API guards ask the
  password again, or the account's access key when it has one (403 `reauth`), then go on. For a
  grave gesture the password's window is the question: its title, what it does, a button that
  names it. A wrong password is said in it, the gesture kept.
- After a gesture: in « à trancher » the row goes and the one that takes its place opens; in
  « changements » the line stays where it is, as it is now, with « rétablir » (or « annuler »
  for a gesture of the team). What it did is said in the strip at the foot (`role="status"`),
  until the next gesture, or another row or tab chosen, with « pour le défaire », a link to the gesture's own line (`gesture` in the
  API's answers), or « pour le rétablir » to the line itself. A line decided rests until the list is
  read again: its buttons are inert. After a merge the camera kept is named as it then is.
- A merge says what is taken: « garder A + hauteur de B », « garder A » when there is nothing
  to take; against a camera of OpenStreetMap, which is never the one to go, « garder A » and
  « garder A, avec les réponses de B ».
- What goes wrong: a list that does not come says so with « réessayer » and counts nothing; one
  that came before stays, said older; a line decided meanwhile says « déjà tranchée » (by whom
  is not known: it may be her own gesture, finished late) and leaves the list; a session ended brings the sign-in back, the address kept.
- The register's reports (`review/registre.ts`) are the fifth tab in a build with the
  index, in their punk skin inside their container (`.review-punk[data-ui="punk"]`,
  `review/review.css` restates the punk tokens it reads, light and dark).
- Benches: `web/bench/smoke-suivi.mjs` (the gate's step « suivi »), on the API run live, and
  journeys 12, 14 and 16 (`web/bench/parcours/`; 16: a camera deleted, then put back). Hooks: `suivi.*`, a row's `data-row`, a gesture's
  `data-arm`, `data-drawn` on `suivi.map-box` once its line's map is drawn.

### Surveillance Go: the game (2026-12-18, migration 029)

The API only (`lacarte.api.game`, `score`, `gametables`); the rules are `lacarte_jeu`'s
(rules/game.yaml, names.yaml), its TS twin the same.

- Points, written at publish in `contributions.points` and `payload.game` {step, lines,
  commune}, never recomputed: +20 an empty or assumed line, +5 a surveyed one or « Toujours
  là » (once per account and camera), lines a shape makes offered credited with it, 0 for
  one's own line again, « je ne sais pas », a name; times the commune's rarity (×1 to ×2,
  half up). An add: its position +20, its answers as their lines (its shape once). Rarity:
  the camera's kind and owner in its commune, from the build's game tables; none for the
  served build, rarity null and ×1.
- Pending, counted, on read: a published row counts on the first confirmation by another
  account (a sighting, or the same answer on its line) or on its seventh day if nothing
  contested it by then (another value on its line, a deletion request); contested, it waits
  for a confirmation. Undone, it earns nothing; restored, it counts again. A point belongs
  to the month it counted in. Rows from before 029 (`points` NULL) keep the old scale
  (rules/leaderboard.yaml), counted when accepted.
- Tiers (counted points only, staff too): renaming 100 — after a change of one's own,
  never a sighting —, moving another's camera 300. Asking for a deletion is everyone's (2026-12-28);
  the last tier, 1000, opens nothing of its own: the account page gives its name where the others
  give their next right, and an empty cell in the list.
- Names: drawn from the camera's id and its build kind (an add, an unknown kind: its first
  surveyed shape; never renamed by a correction) and the draw an add kept (`name_draw`);
  a written name is checked (422 `name_link`, `name_number`, `name_too_short`,
  `name_too_long`, `name_characters`). One that may be a person's waits for the team while
  the « noms » switch is on (`site_thresholds.names_hold`, 1): a `name` row received
  undone, why `alert`, by no one, `payload.held`, no event, 0 points, in no history; a
  rename answers `{status: "held"}` (a resend: `held`, `refused` or its status), an add is
  published with its drawn name and `name_held: true`, the name held beside it (its add as
  target). The team keeps it (restored: the camera bears it) or refuses it (an undo event
  of the team's), from the team page. Switch off, published with `payload.name_alert`; but a
  name the team refused or withdrew on that camera waits whatever the switch and the rule.
- `POST /api/contributions` in `live` mode adds `game`: points, lines, rarity, pending,
  counts_on, the camera's name and « relevés », the account's counted and pending points.
  `GET /api/camera` adds rarity, commune, the points each line would earn the caller, the
  lines already paid to her (`paid`), her rights, and her pending points on it
  (`pending_points`, with the undo), and what she asked of the team that waits (`asked`: a
  deletion, `what: "removal"`, the names held, `what: "name"`, each with its uuid; empty for
  anyone else; not among the pending points, which a confirmation or a day counts).
  `POST /api/contributions/withdraw` takes back what waits, a held name or a request put back
  included, never what was decided (409). In `live` mode `/api/proposals` leaves a pending
  deletion to its author. An offered line says what it is without its shape
  (`under`). `POST /api/modify/preview` of an add answers `game` {kind, commune}: what the
  browser works its points out from; null without tables.
- `GET /api/me/dashboard` (signed in): points (total, month, legacy, pending), ranks (this
  month, all time; as if listed when she is not), tier, badges (7 families, counted rows
  only), her cameras (`which=all|created|modified`, paged) and communes, pending rows with
  their day; each camera with its point, `at` [lon, lat]. `GET /api/profile?pseudonym=`: the same without pending, legacy or
  `which`, only for a public account (404 `unknown_profile` otherwise, the same as an unknown
  one). Its cameras have their points (`at`), with `places`: true, only when the account chose
  « public » having been told that they show (`accounts.places_public_on`, migration 037).
  `GET/POST /api/me/settings`: {pseudonym, public, history_pseudonym, leaderboard, places};
  `places_said` sent with `public`: true says the sentence was beside the choice, and passing to
  public then keeps the day; `show_places`: true (the button « montrer le plan ») keeps it for an
  account already public without one, and does nothing for a private one; the database drops it
  with « public ». `GET /api/classement?period=month|all&area=` (a département, a commune or an
  arrondissement code): public accounts that chose it, the caller's own row aside. Days only.
- Game tables: `lacarte-jeu tables` writes `tables.json`, `cameras.json` (each camera's
  unit) and `units.wkb` (outlines, to place an add) in the build's `jeu/`; deploy copies
  them into the API release's `jeu/`, read when the served build is theirs.
- Static game files (`web/src/go/data.ts`, each asked once with `?v=<build id>`, null when
  missing): `/data/jeu/` serves `tables.json`, `places/<dép>.json` (the panels' figures) and
  `places/<dép>-outlines.json` (the account's plan: its communes and those that touch it) only, never `cameras.json` nor `units.wkb` (deploy refuses a site holding them);
  `/data/blasons/` serves `index.json`, `c/<insee>.png`, `d/<code>.png` and
  `attributions.json` (each record with its place's name) from `data/blasons/site` (`lacarte-blasons build`; deploy's check reads again the licences, the authors' and titles' rules, the list of blank renders and each shield's colours)
  when made, otherwise nothing and the views draw the place's initial in an empty shield. The
  images are Wikimedia Commons' and, for what it lacks, Armorial de France's (`lacarte-blasons
  armorial`, non-commercial only, in neither the repository nor an export). Linked by
  `web/scripts/fetch-assets.sh`, copied by the gate's `put_data`.

### Communes, départements and the search: the API (2026-12-18)

`lacarte.api.areas`; read by everyone, signed in or not, `no-store`; ids in the query
string. An area is `insee=` (a unit of the game tables; Paris 75056, Lyon 69123, Marseille
13055 fold their arrondissements, an arrondissement's code gives just it) or `dep=`; not
exactly one, or a malformed code: 422 `area`; unknown to the served tables, or no tables
for the served build: 404 `unknown_area`. Its cameras: the build's by their unit in the
tables, the published adds by the commune written at publish. Every row is the camera's
effective state (`lacarte.api.state`, computed in bulk): name, kind and « relevés » n/6 as
`GET /api/camera` says them; never a hidden camera, a removed one, an undone add, a uuid,
a time of day, nor an author who does not sign.

- `GET /api/area/cameras?insee=|dep=&kind=&sort=recent|rare|empty&page=`: `area`
  {insee, dep, units}, `total` and `counts` by kind (the whole area), `units` {code: its
  cameras} (a city's arrondissements, a département's communes), `owners` {public,
  private_outdoor, private_indoor, unknown}, `surveyed` {n, of, lines {position, shape, owner,
  height, direction, tilt}} (`n` their sum: the cameras that have each, a line offered counted as
  in a sheet's « n / 6 ») and `operators` [[name, n]] (five
  at most, the names those cameras' sheets give) of those same cameras, `kind`, `sort`,
  `matched` (the rows `kind` keeps), `page` (0-based), `per_page` 8, `rows` {camera, name,
  kind, surveyed {n, of}, street, position [lon, lat], day (the day of the latest published
  change, by a non-test account; null when none), rarity {step, multiplier_pct} | null,
  added}. `recent`: latest change first, then the OSM element's recency (never shown),
  then the id; `rare`: rarest step first; `empty`: fewest lines surveyed first. 422
  `sort`, `kind` (not a kind of the tables). `todo` (« à faire ici »): {total, rows: 3 at
  most, highest points first, then rarest, then id}, each row as above without day, rarity
  and added, with `task` — `complete` for a nearly empty camera (n/6 at most
  `NEARLY_EMPTY_MAX`, 2), else `still_there` for a public camera no published or accepted
  on-site row confirms — and `points`, what the task pays now (the game's: « toujours
  là » times the rarity; or every empty line's points).
- `GET /api/area/kept?insee=`: what a browser keeps of a commune (map.md 1.11): `area`,
  `build_id`, `list` (the answer above, whole) and `cameras` {id: its sheet as `GET /api/camera`
  gives it without a session}. Public, the same to everybody, signed in or not: no right, no point
  waiting, no pseudonym, and of the history only the month of OpenStreetMap's last edit (an author
  may stop signing, which a copy would not follow). 422 `area`, 404 `unknown_area`. Worked out one
  commune at a time (`limits.kept`: Paris is two seconds), the next ones waiting their turn without
  a database connection, so that nothing else of the site waits; 503 `busy` past that.
- `GET /api/area/shown?insee=&bbox=w,s,e,n&known=`: which cameras such a copy may still show:
  `marks` {last sign of an id: a mark of the cameras on the map whose id ends so}, `cameras` {the
  same: their ids}, less the parts whose mark is in `known` (« 0:1a2b3c4d,1:… », the last answer's).
  The commune's cameras and those of the box, the tiles' or moved or added there. `names` {id: [the
  name written on it, the one drawn for it]} of those that bear a written one, left out when their
  mark `named` is known (« n:1a2b3c4d »). Public, the same to everybody; it names the cameras that
  are there: that one left, or lost its written name, is read by its absence alone, never how nor
  why. 422 `area`, `bbox` (0.22 square degree at most); a commune the tables no longer know:
  the box alone.
- `GET /api/area/history?insee=|dep=&before=YYYY-MM-DD`: `area`, `history` newest first,
  `next`. The camera history's entries (`what`: moved, added, named, shape, direction,
  operator, height, tilt, seen, removed, undone, restored, kept; `status` published, undone
  or accepted; the same rows: never pending, rejected but a kept deletion, withdrawn, held,
  nor a test account's), each with `day`, `by` (the pseudonym only if its author signs,
  else null) and `profile` as the camera history's, `camera` {camera, name, position: null once removed or undone}, `count` 1;
  `prior` and `value` for named, shape, operator (its class), height, tilt, direction;
  `on_site`. A signed author's entries of one day, one `what` and one status on several
  cameras are one entry: `count`, `cameras` [{camera, position}]. Anonymous rows are never
  grouped: nothing links two of them to one author. The OSM facts close each month:
  {month, what: osm, count} (the area's build cameras whose element was last edited then),
  sorted at the month's first day. About 20 entries a page, a day never split; `before`
  keeps what is strictly older, `next` is the next page's `before` (null at the end). 422
  `before` when not a date.
- `GET /api/search?q=&limit=` (`limit` per group, 4 by default, 20 at most): `departements`,
  `communes`, `cameras`, `places`, each {total, rows}; q folded (case, accents, punctuation as
  spaces), also with « st », « ste », « av », « bd » in full when another word follows, under 2
  characters nothing. Rows: the name starts with q, then a word of it does, then q
  is inside; `match` [start, end) in the original name, null when found by its number.
  Départements and communes found alike: the very name typed, then by their build's cameras, a
  city's arrondissements last until the query holds the city's name.
  Départements by number (« 93 », « 2A ») or name {dep, name, cameras, match}. Communes by
  name, by postal code from its third digit, or by both in either order (« 75009 paris »,
  « paris 75009 »; the code of another town: the town, without it) (`postcode`, else null; La
  Poste's file, lacarte_jeu.postcodes): every unit and city of the tables
  {insee, name, dep, dep_name, population, postcode, cameras, parent} — `cameras` as
  /api/area/cameras counts them, `dep_name` and `population` null (`jeu/places/` is the site's,
  not the API release's; the browser reads them there). Cameras: by their name now (a drawn name, a published rename,
  an add's), {camera, name, kind, street, insee, commune, position}; a renamed camera by
  its new name only; not by its street. Places: a commune's street from the build
  (`cameras.street`), {name, insee, commune, position (its cameras' centroid), cameras,
  match},
  without its hidden or removed cameras; a house number in front of the street is left out, and
  when nothing holds the whole query its end is read as the commune's name or postal code
  (« 10 rue de rivoli paris »). The build cameras' drawn names and the streets
  are indexed in memory once per served tables (France: about 0.7 s and 30 MB, a query a
  few ms); no tables: nothing found.

## Deviations from the mockup (« Écarts à la maquette »)

### « modifier » and « ajouter » (Surveillance Go)

| Board | Code | Reason |
|---|---|---|
| The panel's foot on one row and the four tilts in a row (boards drawn at 1440 px) | under 460 px of panel, the foot on two rows as the phone's boards draw it, and the tilts two by two | data does not fit a 384 px panel (601 to 835 px windows, a page at 200 %): « envoyer » left it, « fortement » touched its borders |
| « modifier » (the sheet): the choices are links | buttons (`aria-pressed`) | accessibility: an action that does not change the address is a button |
| « modifier », tilt: four tiles in degrees | « je ne sais pas » and the API's three classes in words | data: the API knows three classes (`rules/`), not degrees |
| « modifier », who films: two tiles (public / private) | « je ne sais pas » and three classes | the rules have one class more; a rules value the board does not draw stays offered |
| « modifier »: the operators' names list, « proposer » and the « nombre de boules » legend are not on the boards | kept, in the open line's vocabulary | existing functions kept |
| « modifier », the position: a pale dotted disc around the point on the ground, the camera's wide field left at its old place | the field its sheet showed goes with it, whole, then the one computed for the place; the disc only while there is none (a new camera, a wall) | the board draws the disc for a field it could not compute; left at its old place the field said the camera had not moved (DECISIONS 2026-12-22) |
| « modifier », the position: « 12 m » on the dashed line | on the line when it is long enough, else beside the point on the ground, away from the grey shape | under 9 m or so on the screen it covered the camera's point or its grey shape |
| « modifier », the phone's position: the camera drawn off the map's centre | at the middle of the free part, the map sliding under it | a finger would hide the point it moves; the board says no gesture |
| « ajouter », the shapes: LAPI, the sixth (G-Ajouter-infos) | five shapes and « je ne sais pas », in the same six tiles | data that does not fit: LAPI is a kind the map knows from OSM, no answer of `rules/questions.yaml` nor of the database (migration 028) takes it |
| « modifier » and « ajouter », the tilts on a phone: four in a row | two by two | « fortement vers le sol » touched its tile's borders (the board writes degrees) |
| « ajouter », the lines on a phone (G-Ajouter-infos-tel, drawn on a sheet 827 px high): the camera over them, all six lines in view | the camera over them, the sheet at half the screen, or as high as the open line needs with 90 px of free map kept; under some 600 px of visible height (320 × 568, an iPhone SE with Safari's bars) full, but for a line answered on the map; held sideways, 60 % of the height | a question opened takes 272 px with its row, the sheet's head and foot 150: with the strip of map they do not fit lower; the map is one gesture away |
| « ajouter », the foot on one row (G-Ajouter-infos-tel) | the same from 375 px wide; its count over its buttons under that, or when it says « points calculés à l’envoi » | the three do not fit one row |
| « ajouter »: a pin (G-Ajouter, G-Ajouter-infos) | the camera taken up, « ? » | one object for a move and an add (the board of the move, drawn after them) |
| « ajouter », « déjà sur la carte ? »: the window beside the point | the board's window, at the right of the map beside its buttons; a phone's as on the board | a window set on a map point must go through the shared overlay (`participate/overlay.ts`; production bug no. 1) and would hide the cameras it compares; the place is brought to the middle of what it leaves |
| « ajouter » : a place refused, said on the foot (no board) | a line over the foot of the lines, the whole width, with « replacer la caméra » | the refusal can come once she is past the place, and the foot is what is always seen; a toast would go before being read |
| « vos contributions » : a refused add (no board) | a row of the window, its reason under it, « reprendre » and « effacer » as the window's other buttons | a refused add is kept on the device until she says what becomes of it |
| « ajouter », breadcrumb | the département and the commune once the place is put; on a phone « carte › nouvelle caméra » | the camera has no commune until it is placed; the phone's board has none, and its line cut them to « Rh… › Ly… » |
| « ajouter », the name's window on a phone held sideways | the margins reduced | otherwise « renommer » leaves the screen (the formats bench, five landscape formats) |
| G-Noms c (« nom envoyé », drawn for a camera of the map) | on a new camera the same window says « nom à vérifier » and « Il sera envoyé avec la caméra… » | nothing has been sent yet: « envoyé » would be untrue |
| « ajouter », verdicts | words added to the catalogue for cases the boards lack: waiting, refused, rights too low, offline, add refused, the rule a name does not follow | to reread (tone) |
| « Vos contributions » (the device's queue of sends): no board draws it | kept, as a Surveillance Go dialog in the names' window's vocabulary; it follows the queue while open, lines in the sheet's words (« forme · demi-boule », « hauteur · vers 4 m », « nom · <the name written> »; participate/words.ts, every kind, answer and status of the database gone through by tests/mine-words.test.ts), days in French; its counter stands in the map's column of buttons, and in the top bar while a sheet covers them on a phone or a page (the account's) covers the map; without network, in the « hors ligne » bar alone (map.md 1.11) | the only place to withdraw a send still waiting on the device (offline, held); no new component |

### Suivi (boards V-Suivi-*)

Boards: V-Suivi-{sombre,clair,tel-sombre,tel-clair} (« à trancher », « changements », « comptes »,
« réglages »), V-Suivi-stats-{sombre,clair,tel-sombre,tel-clair} (« statistiques »).

| Board | Code | Reason |
|---|---|---|
| « contributrice », « contributeur » | « contributeur·rice » | data: the API knows no gender |
| « depuis votre passage · 4 », nothing to do with it | « tout est vu » beside it | hundreds of lines at a first visit: they are not all opened |
| the lines seen, under the new ones | a line opened stays where it is, dimmed, until the list is read again | it would leave from under the finger |
| no line of the team's in « changements » | a line, and its sheet: whose gesture, what it touched, « annuler » | the brief: every gesture is undone from there; no board |
| no sheet for a move, nor for « toujours là » | in the same grammar: both places and fields, « position ≠ » ; one field, « présence ✓ » | no board for them |
| a burst of adds alone (« 41 ajouts ») | « 12 suppressions demandées », « 12 demandes de suppression de bob seront écartées. » | the mission of 2026-12-28: every account may ask, so many requests are a burst too |
| no reason for a deletion drawn | « raison » among the sheet's notes, a quiet button that changes it, a second word beside « pour le défaire → » | the mission of 2026-12-28 (four cases, never confused); the page's own pieces |
| no confirmation drawn | the sentence, « confirmer » and « laisser » in the buttons' place | DECISIONS 2026-12-27 (what takes something away says so first; « supprimer la caméra » does not wait) |
| no line for what a gesture did | a strip at the foot, read aloud, with the way to undo it, until the next gesture | WCAG 4.1.3 (status messages); every gesture is undone from the page |
| nothing undone drawn | its field a grey outline tagged « annulé », the one in force green | what is full on the map is what the public map shows |
| the map without a credit | « © OpenStreetMap » in its corner | ODbL |
| one line A, one line B, their fields whole | the levels and the estimate the public map draws first (level 2, or 1 for want of it, estimate 1) | several fields at once cover each other |
| a field, always | a note when it is under 3 m, inside a building or gone | data: nothing to see on the map would read as a fault |
| an icon for shape, owner, height, direction | also for tilt, position, camera | data: the board's lines are not all there are |
| « il y a 2 j. », « il y a 3 j. » | « avant-hier » in a sheet's sentence; the month beyond 31 days | data older than the board's |
| « ses clés », « dernières entrées » in an account's sheet | not there: in « réglages », one's own only | another member's entries are hers; a lost key is forgotten from the server |
| « dernières entrées »: « MacBook », « il y a 4 jours » | the key's name as given, « mot de passe » without a key; « il y a 4 j. » | the device is never read nor kept; the page's own way of saying a day |
| « ajouter une clé »: the button alone | under it, the name and what the first key changes, in the box of « limiter »; the entry's second step and the key's dialog in the entry's and the password's | no board draws them; the first key changes the entry, said before it is made |
| « l'e-mail du matin », the search, the theme | not on the page | the boards of 2026-12-26 have none; the switch stays in the API |
| the figures at the end of the tabs' row | on a row of their own under 1280 px, and wherever the tabs leave them no room | the tabs and their counts come first: five of them, six with « registre » |
| a pseudonym or a camera's name, a link in a sentence, told by its colour alone | underlined | WCAG 1.4.1 (axe `link-in-text-block`: under 3:1 with the words around) |
| fields of 40 px, letters of 13 px on a phone | 44 px and 16 px | WCAG 2.5.8; an iPhone zooms the page on a smaller field |
| a sheet's name on one line | wrapped, 32 letters in a word included; on a phone a camera's name too long for its column under its letter | WCAG 1.4.10: nothing cut |
| the way in, the server down, nothing to decide: none drawn | the board's own words: field, button, the frame's bar | no board |
| ‹ › in the title's letter | in the text's letter | the title's has no such sign: another one showed |
| 4.3: the window for deleting an account: « Définitif. », its changes | also « Le journal de l'équipe garde son pseudonyme 12 mois. » | SECURITY.md: what stays of an account is said before it is deleted |
| 4.1: a burst's window | also « Cela se défait dans « changements » » | WCAG 3.3.4: said where it is undone |
| « avec ma clé d'accès » beside the password | alone, for an account that has a key; absent otherwise | DECISIONS 2026-12-26: a key takes the password's place, the password alone is then refused |
| 4.2: a deleted camera's own line | its other lines offer « remettre la caméra » too, and nothing else | the brief: from any sheet; nothing is undone on a camera off the map |
| Accounts: « ce qu'il a fait », « arrivé aujourd'hui » | « ses gestes », « depuis aujourd'hui » (« depuis hier ») | the site does not guess anyone's gender |
| 4.2: a deleted camera, its map | none once a build left it out; « la caméra reviendra avec les prochaines données » | data: nothing of it is served any more |
| tabs of 20 px on a phone | 17 px under 360 px | WCAG 1.4.10: two rows still, none out of sight |
| statistiques: charts of 858 px, 358 on a phone | the width the column has, the boards' heights; under 1100 px the lists go below | data: the boards are two widths; WCAG 1.4.10 |
| statistiques: « 13 mois », « 7 jours », « 24 h » not drawn | the same charts by month, day and hour; a bar 48 px wide at most; no changes by the hour | data: only the day of a change is kept |
| statistiques: every number there | « — », « pas encore compté », « compté depuis le 27 déc. », « non compté » | data: a number from before its counting is not 0 |
| statistiques: « les plus ouverts », four names | only from 10 openings over the period, said under its title | a département opened a few times may be one person's |
| statistiques: the steps, the sources, the device | « moins de 10 ouvertures » in place of a list, « moins de 10 » for a line, « — » for the share, no bar | a small total may be one person's |
| statistiques: « au téléphone » | « — » under 100 openings on the period, « à partir de 100 ouvertures » | 14 and 15, to the ten, read 33 % instead of 48 % |
| statistiques, 24 h under 10 openings: bars | none, nor their table: « à partir de 10 ouvertures »; the day's total stays | one opening drawn at its hour would date the change said beside it |
| statistiques: figures as counted | every split to the nearest ten, « arrondi à la dizaine » under the lists | a difference of two exact figures would give a small one |
| statistiques: « envoyé » | « ajouts reçus », read from the contributions | data: what was received, right offline and when refused |
| statistiques, 24 h: lists and share over the 24 hours | today's, « aujourd’hui » under each | DECISIONS 2026-10-16: the day, never the hour |
| statistiques: no loading drawn | figures dimmed, « chargement… » in the note's place | old figures are never read under the new period |
| suivi under 390 px: tabs as at 390; « en tableau » under 375 | tabs at 17 px, on two rows; the table's headings at 13 px | WCAG 1.4.10: nothing off the screen |
| statistiques: « en tableau » alone | it becomes « en graphique »; the table itself is not drawn | the way back; WCAG 1.1.1 |
| statistiques: four sources | every source counted, « autres sites » last | data: the list of rules/stats.yaml |
| statistiques: a list’s name on one line, ended by « … » when too long | on a second line | WCAG 1.4.10: nothing cut (320 px, 1100 px) |
