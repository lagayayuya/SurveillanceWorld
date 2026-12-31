# The map

The map by zoom, the filters and the legend, the focus, the living layer, the search.

## In force

### 1.3 The map, by zoom

The zoom bands are the constants of `web/src/layers.ts` (`OUTLINES_FADE`, `AREA_FADE`,
`CITY_FADE`, `HELD_MAX`, `DETAIL_FADE`); the colours are 1.6's.

| Zoom | Drawn |
|---|---|
| any, a département open | its own communes from their z8 tiles as soon as it opens, under the colours of the zoom (`near`, source `admin-near`, whose tiles are said to be smaller the lower the zoom, so that z8's are the ones asked for, and only those that touch the département; the filter keeps its own, `areafilter.ts`): a phone shows most départements at z6.5 to 7.5, and on the way from the whole country its inside is never empty; colours and borders are held past z8.5 until the map's own tiles have come. Around it the other départements keep the colours of the zoom, with their borders (`around-line`) |
| below 8 | France alone on the page's ground (`go/france.ts`), from one file of 112 KB, `places/france.json` (`lacarte_jeu/france.py`: the communes simplified together to about a pixel of z8, those of one class as one shape): the communes in their classes, by Y (the high end of « between X % and Y % » of the streets within reach of a camera, rules/admin.yaml), a commune without a camera the hatching's ground, plain (its lines would close up at that size); the départements a thin neutral line, the one under the mouse outlined and named with its figures, opened by a click; the coast and the land border; the towns' names, the most populous first, more of them as the map nears. Nothing of the neighbours, no road, no water: the basemap is neither drawn nor asked for (`BASEMAP_MIN`). The file is read from z12 down, never by an opening at z13. « Publiques » alone has its own classes, `places/france-public.json` (55 KB), read under that filter; any other filter takes the colours away, its cameras are dots. While the colours are not there the legend shows none of its classes, « 0 » least of all: « Chargement de la carte », then the notice below |
| from 8 | the basemap; beside the country inside its file's bounds (Corsica's sea, the Channel), the file has no tile: the water of the z6 tile over each one the loader finds missing, enlarged, under everything (`map-sea`, `mapedge.ts`), asked for only there, and as soon as the view goes past those bounds (south of Bonifacio), where MapLibre asks for no tile at all; the basemap's sides melt into the page's ground (`mapedge.ts`). The sea has the ground's colour up to z9 and its own from z13 (`SEA_FADE`): the country's coast is drawn by its communes, and no line shows where the veil stops at sea. What is not France (the land border, then the territorial waters' limit) is seen through a veil of the page's ground; the names are over it, each whole: clear when it stands in France, else as pale as the rest (`atBorder`: a layer of names each side, by a filter, the country's above; the great towns beyond (a capital, or the `population_rank` of Basel), over it, so that no village takes Geneva's place; « Monaco » and « Puigcerdà » were cut in two by the border, and a colour that asks where the name stands comes back with each tile, the whole border in it); its outline is `places/border.json` (19 KB), read by the country's view once at rest (painting the names with it during the way in stopped the zoom for 50 to 80 ms), else only by a view that is not well inside the country (`INLAND`). The legend then says « outre-mer et pays voisins : pas encore » when there is a neighbour's land on the screen, as it always does below z8 |
| 7.5 – 7.75 | the communes' outlines fade in (`admin7.pmtiles`) |
| 8 – 8.5 | the communes' own tiles (or municipal arrondissements) come over the country's drawing, same classes, same colours; it stays whole under them until they are all in, whatever the zoom reached, then goes; what is around it opens onto the basemap |
| 8.5 – 11 | the communes; the legend switches to them from z8, and at any zoom while a département is open, whose communes are what is drawn; they stay loaded, invisible, up to z15 (`COUNT_MAX`) for the area under the map's centre |
| 11 – 11.5 | the communes, whole; the streets' tiles come, unseen (`streets.pmtiles` from z11) |
| up to 15, a territory open | the communes' colours stay (`handover.ts` holdColours), over the streets and their names, under the names of places (below); the open commune has none, in its place its streets and what is filmed there up to its border, from z8.5 (below z11, from the streets' z11 tiles, those that touch it: `mapside.ts` ownTiles; they stay in memory further out, `streets-kept`). Paris, Lyon and Marseille open whole are a window like another, each arrondissement in it in a thin line, answering as a neighbour does. From one commune to the next the first takes its colour back as the second loses its own. Closed, the colours leave as at z11.5, the map at rest |
| 11.5, none open | the colours give way to the streets (`handover.ts`): in 0.7 s to a tint of 18 % over them, without waiting for them, then in 0.7 s to nothing once every street tile of the view is there; the legend changes as the first fade starts. Back out, the tint comes back from z12.1, the colours whole in 0.25 s at z11.5. A zoom out uncovers what stands around the view: the same communes from their z8 tiles (`communes-far`, `fararound.ts`), one or two for a region, asked for when the map rests between z11.5 and z13 or as a zoom out starts. A jump of more than two levels has no fade. Under reduced motion, three steps instead of a fade. No view at rest has half its colours: the fades start from a moment, not from the zoom |
| from 11.5 | only what is filmed, in the colour of the highest level reached (identifie, reconnaît, détecte): the filmed intervals of the axes, then from z15 the portions with their cameras; every street's axis in grey from z14 (« Non filmé »); sidewalks, crossings and paths beside a road from z16 |
| 11.5 – 15 | with those streets, what each camera that colours none in the estimate chosen films (`go/streetless.ts`), so that nothing appears elsewhere at z15: the pieces of way in its field at their level (footpaths beside a road and sidewalks too, which the tiles have from z16, and those too short for the tiles: a street that falls on one point of a tile's grid, 13 m at z11, is not drawn; read in the tiles themselves, no length says which), drawn as every filmed street, under the build's own. One with no way at all in its field, measured or not, is a dot of 6 px, with no line in the legend: a click there opens its camera, before the ground. Unless that field, in the estimate chosen, is under the 10 m² of `rules/reliability.yaml` `position_check` (it stands in a wall or looks at its own: nobody knows what it films): nothing before z15, and its sheet says why (sheets.md, the legend box); the same for a camera added or moved since the build, by the API's word (`unread`). A camera indoors appears at z15. In the open commune alone while one is open, none while a département is. From `places/streetless.json` (44 KB, `lacarte_jeu/streetless.py`: 518 cameras of 76,987 with such pieces, 171 under « Prudent »; 1,085 and 506 dots), read from z11. No share nor figure counts them. Under a filter, those of the cameras it keeps, whose dots are the filter's. A camera removed or moved since the build has none there |
| from 11.5, no end | the ways the map does not measure (`rules/streets.yaml`: a car park's aisles, a bus station's lanes, a private road), where a camera films them, for every camera and at the highest level reached by those shown, as every filmed street (`go/lanes.ts`): the tiles have none of them, and left white in a field they read as not filmed. From `places/<dép>-lanes.json`, `-lanes-prudent.json` with that estimate (`lacarte_jeu/lanes.py`; 11 KB each on average, 75 KB for the Rhône, 172 with « Prudent »; they add ways to 33,667 cameras; a way is cut where a camera starts or stops filming it, each piece naming those that film all of it with their level: kept or open alone, a camera colours its own part and no more), asked for when the département comes into view; one that does not come draws nothing and says nothing. Not those in a tunnel, under a roof or indoors. The same rules as above for the open commune, the filters and the cameras changed since; with a camera open, from z15 its own stand out and the others are dimmed, as its streets are; none is counted |
| from 15 (fade to 15.5) | the cameras' pictograms and their fields: the IEC 62676-4 levels, each an opaque pattern of its own drawn détecte, reconnaît, identifie, so that each point shows the highest level reached, never a sum; the levels differ by the halftone's density and the outline (dotted, dashed, solid), each outline under its own fill so that only the union's edge shows; no trace of an unknown direction (a full circle drawn like every other); the basemap's buildings above the fields, the filmed streets above them |

The small files the map draws from (`go/data.ts`: the country, its public classes, what the cameras
without a street film, those a filter keeps) go by the tiles' own rule (`tilewatch.ts` `need`): one that does not
come, or comes cut or without its fields, is never taken for an answer; it is asked again after
1.2 s, then 8 s, then twice as long each time, a minute at most, while the map is where it serves
and a filter that needs it is on; at once, and from the start of that scale, when the network is back,
when the tab is looked at again and by « réessayer ». The same notice says it where the screen lacks
it, and goes with the filter that needed it. Without the country's, the map keeps what it
had before it, below z8 too: the basemap and the départements' outlines, named and opened as usual
(`layers.ts` `basemapFor`, `LOST_LAYERS`). The border's is asked again without a word: nothing on
the screen misses it. `positions.json` has its form in its address (`&f=2`): the server gives these
files no time to live, and a browser may keep its copy for a tenth of the file's age, days for a file
of a few weeks, in which a camera removed since the build kept its dot under a filter.

At every zoom: the estimate, « Standard » (the map opens on it) or « Prudent » (`?est=prudent`),
in the shell's legend frame; filters hide what they exclude, nothing is faded, and act at every
zoom (1.4).

A zoom in reads ahead (`prefetch.ts`, `heading.ts`): on its way to the streets, the z12 tiles of the
view it is going to are asked for at once, z11's (under the colours) wait 0.45 s at most and are
mostly never asked for; at rest, the archives' directories of the next two levels are read, and
the ring of tiles around the view: one per archive, however many sources read it, and a tile asked
for by several at once is one request (`latency.mjs --check` weighs that rest).
The tiles' coordinates are read by whole operations (`scripts/tile-numbers.mjs`, a rewrite of one of
MapLibre's expressions at build).

### 1.4 The filters and the legend (Surveillance Go)

- The filters (`src/go/filtres/`, route `filtres`, `?filtres`, the shell's panel: 500 px at the
  right, the phone's sheet at full height; hooks `data-go="filters.*"`; the state and the map's
  filtering are `filters.ts`'s, the panel one of its skins, drawn again at each idle and zoom):
  « caméras à l'écran » and « tout réafficher · n cachées », « qui filme ? » (publiques, privées,
  inconnu), « quelle forme ? » (« effacer »), « que reste-t-il à relever ? » (jamais vérifiée,
  peut-être disparue, sans direction, sans hauteur), « quel exploitant ? » (a field and a list of
  names), « seulement mes caméras » (« connectez-vous » when signed out); in the foot « tout
  effacer » and « voir les N caméras » (back to the map; « voir la carte » when there is none, or
  no number). A choice counted at 0 is out of reach (`aria-disabled`), whatever its group, unless
  it is pressed. One rule everywhere (`filters.ts`, `advanced.ts`): the choices of one question
  add up (« sans direction » or « jamais vérifiée »), the questions cross (publiques, and of these
  the domes); each chip's number counts its cameras whatever is pressed. No press moves a control
  under the finger: the count's line, « effacer » and the sentence below keep their room, and at
  the street level the numbers stay while MapLibre reads the tiles again. An operator nobody has
  is said (« Aucun exploitant relevé ne porte ce nom. »).
  Opened over a commune or a département, they keep its outline (`behind.ts`).
- What a filter shows, at every zoom. From z15 the tiles' cameras and the streets they film,
  exactly. Below, where the tiles hold no camera: each camera kept is a dot
  (`go/filtres/points.ts`), where it is now — none for one deleted or removed since the build, one
  for those added or moved since, as the living layer says wherever the map has been from z11.5 —
  and the areas lose their colours, which count every camera, and their
  borders the cameras' green (`--map-area-plain`);
  « publiques » alone recolours them from their precomputed public shares instead, its dots
  from the streets' zoom. A filmed street stays when its filter bits answer exactly (one
  question); with two, an operator or « mes caméras » none is drawn. Below the street level the
  panel always says what the map shows (« D'ici, la carte montrera un point par caméra
  choisie. », then « Chaque point est une caméra choisie. Zoomez pour voir les rues
  filmées. »), and the legend box, over an open area too, explains what is drawn; the class it
  says of a commune is read from the fields that paint it (`go/commune/model.ts` areaFields:
  every camera, or the public ones alone).
- The numbers count cameras one by one, in the part of the map the bar, the credit and the panel
  leave free (a phone: without its sheet, as « voir les N caméras » shows it), none a sum of
  communes. From z15 from the tiles
  and the living layer; below, from two files read when the panel opens or a filter is on
  (`cameratable.ts`): `tiles/cameras.json` (who films, shape, flags, operator) and
  `/data/jeu/places/positions.json` (where each stands, 1/20,000 of a degree; `lacarte_jeu.positions`),
  460 KB compressed for France, less the cameras removed since, with those added or moved. The
  living layer names a camera by its id, these files by its number: found by its place, and by its
  id where two cameras share one (12,172 of France's 76,987, whose ids the file holds). A number that is not known is not written: « … » while the files
  come, « le compte n'est pas arrivé · réessayer », « zoomez pour compter vos caméras » (the
  account's cameras are dots where their contributions placed them; no table counts them).
- An active filter shows with the panel closed: « filtres · n » in the bar, its number on the
  phone's « filtres » button, counted from what the filters keep (a link may
  keep what no chip draws: `?forme=doorbell`); the bar's button is filled while the panel is
  open. The address keeps the filters through every screen and a reload: `?qui` (pub, pro, pri,
  unk), `?forme` (the shapes' codes), `?f` (the rows), `?op`, `?est`; « mes caméras », which
  depends on who is signed in, is not in it.
  Benches `smoke.mjs` (the counts at every zoom against the files), `smoke-mobile.mjs`,
  `smoke-shell.mjs`, `smoke-territoires.mjs`; tests `tests/go-filtres.test.ts`,
  `tests/advanced.test.ts`, `tests/cameratable.test.ts`, `tests/test_game_tables.py`.
- The bare map's legend (`go/filtres/legende.ts`, in the shell's legend frame while no screen
  draws its own; on a phone at the head of the filters, with « standard » and « prudent », at the
  tallest height it has had there, so that a choice moves nothing under the finger): « rues filmées », the six fixed classes of the communes' colours, « couleur
  d'une commune » below z8, where « 0 » is plain as on the map; from the streets' zoom « rue dans un champ » and « non filmée »; from z15, the streets' colours by what a
  camera can do there (« identifie », « reconnaît », « détecte »), then « non filmée ». A screen that takes the frame (a
  commune, a département) empties it; this one draws again once that screen is gone. Its last line
  names the commune or the département aimed at, as the map draws it: « Bron · 20 % » among the
  colours, « Bron · 314 caméras » among the streets, « Rhône · 5 069 caméras · 8 % des rues »
  (`model.ts` areaNote). The map outlines it, it and nothing else (`go/commune/hover.ts`, by feature
  state: no tile is read again), once drawn if the mouse was there first. What is named, outlined,
  and opened by a click or a tap is one reading of the map (`areaAt`), at every zoom below the cameras' (z15), whatever is drawn there: the
  commune, or the département where those are drawn; around an open département, whose communes answer
  inside it, a whole département, never one of its communes. A camera goes before the ground.
  From one territory to the next the last line is blank.
- A press on the ground outlines and names what it aims at in the next frame and opens it within
  250 ms (`go/commune/ground.ts`): a double one zooms the map, a finger that comes back down starts a
  gesture, neither opens anything. A second press over 10 px away (30 px for a finger, MapLibre's own
  measure of a double tap) opens what it aims at; one at the same place up to 0.5 s after the first,
  the panel open already, does nothing: no zoom, the glide goes on. On a phone with no screen
  open, the first tap outlines the area and names it in a bar over the buttons, « décines-charpieu ·
  124 » and « ouvrir → », the number alone, on one line at 390 px, a longer name on two (a département's in words, board 2.26: « Rhône · 5 069 caméras »); the bar or a second
  tap opens it. With a panel open one tap opens the neighbour (journey 15, `web/bench/parcours/p15-next-door.mjs`). The box keeps
  its height, a long name cut before its class. Over an open area (« publiques » alone) it names
  that one, whole. The line that says how to open a place speaks of
  a click or of a touch (`isTouch`).

### 1.5 Focus and the zoom-out marker

- A camera whose sheet is open is in focus: the other fields in one opaque dimmed colour,
  outline included (`--map-field-dim`, `layers.ts` fieldPaint: no transparency that adds up),
  the camera's whole zone drawn above them as the map draws every field (`focus-zone-1..3`),
  and on top the three levels' reach tags at once (`focus.ts` reachLabelPoints, `main.ts`
  labelRoom, placed again at each idle: each at the farthest vertex of its level that lies in
  the part the panels leave free and off the controls, else the one that overflows least; clear of
  the other cameras where it can be, then the farther the reach the farther its tag, none out on a
  farther level's line: `reachlabels.ts`; over the others' dimmed stickers, `layers.ts` reachTags); the streets it films stay highlighted whole in the filmed streets' one style (the tiles'
  portions carry the highest level reached by any camera, not by this one), the other
  pictograms in their dimmed sticker. A tap elsewhere, the cross or Escape
  leaves it.
- Below z15, where neither the camera nor its field is drawn, a marker (the camera's sticker) stands in; a tap on it frames its field
  again; a camera the filters hide has none.
- When a gesture (pinch, drag, wheel, zoom buttons, keyboard) ends with the marker on the
  screen but under a panel, the map pans just enough to bring the whole marker into the part
  the panels leave free, once the map is still (`main.ts` keepMarkerFree, nudgeMarker); never
  after the app's own moves, for a marker off the screen, or while a finger is down. The free
  part (`main.ts` freePadding, `nudge.ts`) starts under the top bar and leaves out every part
  marked `data-go-obstacle`.
- A camera touched on a phone, wherever it is, comes to the middle of the strip of map left free
  (`main.ts` revealCamera, `nudge.ts` middle), off its buttons, in 300 ms, the zoom kept when its
  field is whole there, else out just enough (never under z16); in the middle already, nothing
  moves. A touch whose end was lost (`touches.ts`: a system alert, the page left) no longer holds
  the map. On a computer the map moves only when the camera's 20 px target lies outside the part
  the panels leave free, or under one of the map's buttons, then just enough to bring it in
  (`nudge`); a `?cam=` link, a new estimate and the
  marker frame its field (`main.ts` fitField), on a wide screen clear of the legend, the zoom,
  « + ajouter » and « me localiser », beside or over each, whichever shows it largest (`fieldframe.ts`). On a phone, the camera is never under the legend's
  button, and its field as little as can be for half a zoom level at most.

### 1.6 Surveillance Go's map (lot M)

The map wears the theme the page wears (`theme.ts` ui(): `data-ui="go"` or punk); the layers,
images and basemap read it when they are built, punk's map unchanged.
- Colours: `theme/go/map.css` defines every name the map reads (`--map-*`, `--basemap*`),
  most of them a token by name, light and dark (`web/tests/theme-go.test.ts`). Communes and
  départements: the five greens of `--map-ramp-*`, opaque, a 0.75 px green border, « 0 »
  hatched (`--line` on `--sunken`, 1.6 px at 45°), the open one fuchsia 3.5 px with round
  ends on 7 px of the page's ground. The plan: earth `--bg`, squares and buildings
  `--surface`, parks `--map-park`, water `--tile`, roads one full
  line, inside and edge alike (`--map-road`, the one key of a street no camera films, on the account's
  plan too: 3.03:1 on the ground in dark, 1.59:1 in light), tunnels and passages through a
  building the same line dashed `[2, 1.6]` (`--map-tunnel-dash`, `tunnels.ts`; from z14 over our own
  streets, `layers.ts` tunnelsOver, the open roads above), railways quieter; place names in `--text`, street names and house numbers in `--text-2`.
- Streets: each level's colour from the ramp's class 3 to the camera's green; with a camera
  open, its own streets in `--cam` whatever the level, the others' in the ramp's class 3.
- Fields: each level an opaque pattern (`--cam` at 0.10, 0.28, 0.55 over the ground, made
  opaque: `--map-field-1..3`) with the boards' dots (the identify level's in
  `--map-zone-ink`); the open camera's three levels each outlined above its fill, 3.5 px,
  dotted, dashed, solid; the other fields dotted in `--map-field-dim-line` on the ground.
- Cameras: the boards' stickers (`go/stickers.ts`, the punk drawings in go's inks; the LAPI
  the boards' own road and sight lines), 44 px, the others 45 % toward the ground while one
  is open, the open one 54 px in four fuchsia corners (62 px). Its reach: the boards' tag
  (« IDENTIFIE 6 M », VT323, the level in `--text`, the metres in `--cam`, on `--field`
  edged in green), upright.
- In a view, `stickerSvg(kind, { size, variant })` gives a camera's sticker as inline SVG in
  the map's tokens. The map lies flat, always: nothing tilts it (`go/flat.ts`), but the
  register's drone view.
- The map turns under the hand: two fingers, the right button or ctrl and a drag, shift and the
  arrows. A pinch does not turn it: the fingers have to go `TWIST` (18°) round one another first
  (MapLibre's own threshold, a length, let a pinch 300 px wide turn it from 10°), and an angle under
  7° goes back to north. The compass (board 2.30, `go/compass.ts`) is there only while it is turned:
  under « − » on a wide screen, alone at the top right on a phone; pressed, the north comes back up
  (at once under reduced motion), and the keyboard goes on from the map. What a person does on the
  map keeps the angle: a camera touched, added, moved, aimed, « me localiser », the zoom. What opens
  a place brings the north back: a commune, a département, a camera from a link or a list, an
  address, Back and Forward (✕ closes a screen and leaves the map as it is). The page's address says nothing of it.
- `getBounds()` is the box, north up, around the screen: once the map is turned it holds what the
  screen does not show. It asks (the API, tiles); it never says that a place is seen nor that its
  tiles are there (`go/turned.ts`: `onScreen`, `viewOf`).
- The names of the towns and of the arrondissements are over the areas' colours, in the map's ink on a
  2 px halo (the basemap's grey was one of the greens). While a commune is open, from z8 to z15, they
  are ours (`go/commune/names.ts`; the basemap's four layers unseen, so that none is there twice).
  Around it, worked out when the map comes to rest: each commune by the name of its tile, once, in 14 px,
  in the part of it in view, clear of the panel, the legend and the buttons (`areashapes.ts`
  placeNames): where it was, else at the town itself, else in the widest of it; an area over
  4 % of the free map has one even where it crosses its edge, a smaller one only where it fits or at
  its town. Inside, the basemap's names whose point is in the
  commune, whole over the colours.
- Since the shell (shared.md 1.4) the page is go's: the open camera shows its three tags at
  once (`filters.ts` labelFilter); « + » and « − » are the shell's `.mctl` (MapLibre's
  zoom buttons and attribution control gone; the credit is the shell's `.attr`); the map's
  vignette (`--map-vignette`, a radial gradient over the map, under the shell's parts) is the
  shell's `.map-vignette`; the framing (`main.ts` freePadding) starts under the top bar, and
  the labels keep clear of every part marked `data-go-obstacle`: the reach labels by their own
  choice of place (`focus.ts`), the basemap's names by a layer of blank squares under the parts'
  and the panel's edges, placed before them (`labelroom.ts`).

### 1.7 The living layer (lot V)

Contributions are published on receipt (participation.md, « the lifecycle and the living
layer »): an add, a move, a new shape, a removal the team granted shows at once on every map,
before the next build of the tiles, and an undo takes it off again.
- What it shows: `GET /api/live?bbox=` from the proposals' zoom (z13), the cameras whose
  drawing differs from the tiles' — added, moved, reshaped, removed. Each is drawn exactly as a
  tiles' camera of its kind, its field (the API's `bands`, both estimates: the Standard /
  Prudent switch applies) as a tiles' field: `go/livelayers.ts` gives each tiles' layer of the
  `cameras` and `bands` source layers a twin right above it on the living layer's GeoJSON, in
  the same stacking, and every setter of a tiles' layer (filters, focus, the add's dimming, the
  theme) sets its twin alike. The tiles' camera is masked by feature id in every one of those
  layers' filters, composed with their own (`["id"]`, the bands' `i`): a moved camera leaves
  its old place, a removed one is simply gone. A tap and a link open a live camera as any
  (`?cam=`); its reach tags and framing read its live field (`focus.ts`).
- From z11.5, where a camera is a dot, the places alone are asked for (`&points=1`, no field), so
  that a camera removed or moved has no dot at its old place; nothing below, so nothing at the
  opening.
- When it refreshes: on a settled view (`moveend`, 200 ms debounce, a superseded request
  aborted), each z14 cell answered kept fresh for 30 s (a pan back asks nothing); at once after
  a send, an undo or a « Rétablir » of this page (`ctx.live.refresh()`), and when the tab
  becomes visible again. No polling: another person's change shows at the next pan past those
  30 s. A failure is silent: the tiles' map stays, the next move asks again.
- Its streets: every live camera in view with a field has the streets it films worked out on the
  page (`go/filmedstreets.ts`), from z15, as soon as its change reaches the map: the parts of the
  tiles' segments inside its field, level by level, drawn under the build's own; the open one's
  as any open camera's. They are read again when the map rests on tiles of another level (from z16
  they have the sidewalks), which MapLibre may bring back from memory without a word. The streets'
  tiles are cut around the build's cameras: where they have no
  segment near a field (a first camera in a village), the basemap's roads there take their place.
  From z11.5 to z15 likewise for a camera added or moved, its field coming simplified with the
  living layer (`api/live.py` `far_field`): its streets, the ways the map does not measure among
  them, from the basemap's roads until the tiles come, in the same frame as its field, while any of
  its field is in view, its place or not. Found once,
  its ways are kept and drawn at every zoom from z11.5, cut by its field. Until then, those of the
  tiles there; a dot where they show none, once they have come (the basemap lacks small ways below
  z14: closer in, a street may take the dot's place); at once when the server says the field is
  empty (`far: []`, outdoors only). An undo takes it all off.
- What stays the build's until the next build: the streets it coloured itself (a moved or
  reshaped camera's old streets stay coloured, a removed one's too), the communes' and
  départements' counts and colours, the list of cameras. A deviation of the data, not of the look.
- Bench: `web/bench/smoke-live.mjs` (the gate's step « live »), on the API run live.

### 1.8 The search (C-Recherche, lot C)

The bar's search opens a dialog over the map (route `recherche`, `?q=`; `go/recherche/`):
« commune, code postal, rue, caméra », results after two characters in four groups,
départements (by name or number), communes (by name or postal code), caméras, lieux (every named
street of the build's extract, with how many cameras stand by it, zero too), four of
each, the letters found in the cameras' green; ↑ ↓ choose and bring the row chosen into view,
entrée opens, échap closes; « les n résultats → » asks twenty of each (« 41 des 85 résultats → »
when a group has more), the field keeping the focus; the rows alone scroll, one lit at a time (after the wheel, the one
that comes under the mouse). A département and a commune open their
panel, a camera its sheet, a place the bare map at its street, whatever was open. GET /api/search (participation.md): « st »
finds « saint », a commune with its postal code before or after its name, a street with its
commune's name or postal code before or after it, its house number left out (« 10 rue de Rivoli
Paris », « Paris rue de Rivoli »); the map opens at the middle of its cameras,
else of the street. Names found alike come by their
number of cameras (« toul »: Toulouse), the very name typed first, a city's arrondissements after
the others until its own name is written. A commune's département, population and cameras come
from the site's places files.

What is shown answers what is typed: the text changed, the rows before are dimmed and open
nothing, then leave (« recherche… » after half a second); entrée pressed meanwhile opens the first
row of the answer to come. No answer: « la recherche ne répond pas · réessayer », asked again by
itself when the connection is back; pressed, « réessayer » gives the keyboard back to the field.
Nothing found: « aucun résultat », the spelling to check or the commune to look for; the line of
the keys leaves with the rows. The bar's search button is filled while the dialog is open,
the veil starts under the bar. Benches `smoke-territoires.mjs`; tests
`tests/go-recherche.test.ts`, `tests/test_api_areas.py`.

### 1.9 The light map (« mode léger »)

« mode léger » is a switch of a phone's « ⋯ », and three words (auto, oui, non) at the foot of the
« hors ligne » page (1.11) on a wide screen, which has no « ⋯ »; kept on the
device (`lacarte.leger`), never sent. `lite.ts` says whether it is on (`html[data-lite]`) and tells
who draws or fetches. On, the map is the same with:

- one point drawn per point of the screen (`pixelRatio` 1);
- every road of the whole map, from the same tiles: those of z14, enlarged, had half of the service
  roads and missed some streets, for some 50 KB less in a street's view;
- no buildings, no patterns nor stickers' shadows: a field's three levels are three plain grounds,
  told apart without colour by their outlines (identifie solid, reconnaît dashed, détecte dotted)
  and by standing one inside the other;
- its names in the device's own letters, no font fetched;
- no movement but the hand's (`motion.ts`: what the page asks of the map is done at once), no
  animation in the page, nothing read ahead (`prefetch.ts`, `go/france.ts`).

Chosen, it changes the map open behind at once, both ways, under its last frame (`modeswap.ts`):
the place, the sheet, the filters and an add under way stay. « auto » is on where the browser says
that data is to be saved, or that the network is slow (`navigator.connection`: 3g or less), and
stays on until the page is loaded again; Safari and Firefox say neither: « auto » is then the whole
map, and the page claims nothing else. Bench `smoke-leger.mjs`; tests `tests/lite.test.ts`.

At rest a map draws nothing, light or whole: what listens to `idle` sets a colour, a filter or data
only where they change, since MapLibre draws a frame for the same value set again, comes to rest again
after it, and never stops. Bench `smoke-rest.mjs`, which counts the frames of each everyday state.

### 1.10 A browser without WebGL 2

MapLibre throws where the canvas gives no WebGL 2 context. The page's map is then made again with a
context that does nothing and frames that paint nothing (`blindmap.ts`): its place, its moves and its
tiles are the real map's, so the search, the sheets (camera, commune, département) and the add go
on without a case of their own. The light map's rules hold, whatever is chosen. The shell says it in
`.mlost`'s frame (`go/nomap.ts`, `shell.no-map`): the map cannot be drawn, what works, how to add,
« chercher », and from the street level where the map stands, in words (« Ici : rue de Rosny,
Montreuil »). The add takes the map's very middle, the point « me localiser » or a street found
gives, and its window says the same words. What serves a drawn map alone is gone (+, −, the
legend, « zoomez pour ajouter »); no finger moves the map unseen. The account's plan stays empty,
its lists beside say the same. A browser that can draw pays nothing: the second map is asked for only
after the first one's refusal. « me localiser » refused, its message stands under that one. Bench
`smoke-leger.mjs` (`noMap`).

### 1.11 A commune kept, and the map without network (boards 2.28, 2.29)

What opens the site itself without network, and how it is stopped: shared.md 1.5. Here, what a
person keeps and reads (`offline/`, `go/horsligne/`).

**Kept by a person, never otherwise.** « garder hors ligne · 4 Mo » at the foot of a commune's panel
(`go/horsligne/garder.ts`), « garder » on the « hors ligne » page. The weight is known before
anything is downloaded: `lacarte-jeu` reads the archives' directories and writes `kept_kb` in each
commune of `places/<dép>.json` (`lacarte_jeu/kept.py`). For France: 465 KB for half of the 34,791
communes, 1.8 MB for 99 % of them; Bernay 0.6 MB, Montreuil 4.5, Lyon 10, Paris 27. The site itself
(2.8 MB on the disk, once) is not in these figures; the privacy page says it.

- What is kept covers the commune's frame: the basemap's zooms 10 to 14, the streets' 11 to 15, the
  detail's 15, the limits' 10 and 11 (`offline/cover.ts`; the same rule in Python, one fixture for
  both). Beyond its last zoom a tile is drawn enlarged. The basemap stops at 14: of the roads of
  z15, a street is missing for 0 to 2.8 % of them (Bernay 0, Montreuil 1.3, Lyon 2.3, Vaulx 2.8), a
  service way for 20 to 32 %, a path for 0.2 to 3.6 %; z15 would add 0.5, 1.7 and 4.9 MB to Bernay,
  Montreuil and Lyon, two thirds of it buildings that the light map does not draw.
- Beside the tiles: the département's places file (without it the commune does not open), the
  tables, the coat of arms, and `GET /api/area/kept`, `/api/area/shown`, `/api/live`, `/api/config`,
  **asked without the session**: the sheets as anyone reads them, without a pseudonym (`api/kept.py`).
- One cache a copy (`offline/pack.ts`), its mark written last: a copy without it never serves. Read
  by stretches of 512 KB at most, four at once; a network lost or a tab closed halfway, it goes on
  where it was; « arrêter » leaves nothing; no room, for it or for the site itself (3.5 MB counted
  with the first one), is said, and leaves nothing of either. The server busy: asked again after 1
  and 4 s, then « réessayez », which goes on where it was. An error, a part, a
  page in place of a file, an archive replaced meanwhile, another build: nothing of them is kept
  (`offline/keep.ts`). It is said kept once the site's shell is there too.
- Kept for more than 30 days, or made from another build of the map: made again at the first visit
  whose network is neither slow nor to be spared, without asking; the old one serves until then.
- « retirer » erases the commune's cache; the last one takes the program, the shell and the marks
  away (`lacarte.gardees`, `lacarte.compte`). The first mark lost alone: the
  program in charge of the page has what is kept looked for, and it is written again.
- One at a time on a device, copies made and tidying alike, whatever the tabs open (a lock of the
  browser's, given back by a tab that closes; `offline/keep.ts` alone): a visit tidies 3 s after the
  map, when a copy just asked for has its mark and nothing else yet, and took it for nothing kept.
  The mark is written again as the copy ends. « garder » pressed while another tab makes one:
  « réessayez », after 5 s.

**The page** (`?horsligne`, board 2.28, 2026-12-31). « garder » first: the commune she was looking at
(the last panel's while it is in view, else the one in the middle from z10), then a search; « dans ce
téléphone », each with « ouvrir » and « retirer »; « à envoyer au retour du réseau ».

**The home screen's icon, on an iPhone** (`go/horsligne/icon.ts`). In a tab, Safari clears what is
kept after seven days without a visit; an app opened from an icon is spared, and has its own storage,
with nothing of the tab's. While something is kept the page says so, and its address carries the
communes (`&garder=69266,69256`): the icon made there opens at that address, and the app keeps them
at its first opening, on the page that says it; from then on the icon opens the map. Safari reads a
manifest as soon as a page names it, once, and gives every icon its `start_url`: so on an iPhone no
page names one (`public/carte-prepaint.js`), and an icon opens the page it was made from. Anyone can
write such an address: codes of communes alone, twelve at most, and in a tab they are offered,
nothing is downloaded without a tap. Tests `web/tests/icon-list.test.ts`, journey 23.

**Read.** With a network, the device gives the map's tiles alone, when they are of the build of the
map online (`offline/index.ts` keptFirst). All that a deploy makes again under the same build (the
game's tables, the panels' files, the coats of arms) is the site's, asked past the browser's own copy
too; the kept one stands in for a file that fails, is cut, is in error or says nothing for 4 s
(keptFetch), and is asked for again as soon as there is a network (`go/data.ts` LENT): a copy of an
older form never keeps the new one away. Without network it opens on the commune kept, in light mode whatever
the setting says, the setting left as it is; with nothing kept the light mode does not come on (there
is nothing to draw with it). Elsewhere « Cette partie de la carte n'est pas gardée », « voir
Bernay »; never a blank map without a word. The sheets, the commune's panel and the search answer
from what is kept; the account, the ranking and a profile say one sentence.

**A camera taken off, a name gone since.** A copy outlives what it copies. At each visit with network (the page
opened, the network back, a tab come back to), slow or to be spared too, the device asks of each
commune kept which cameras are on the map now (`offline/keep.ts` agree, `GET /api/area/shown`): those
that its tiles draw, a tile and a field's reach past its frame (`offline/cover.ts` around), and those
of the commune, in parts by the last sign of their id, only the parts that changed. The dots of the
cameras that colour no street, one file for all of France, are drawn there alone without a network.
A camera of the copy that is not among them is no longer read: neither its sheet, its row, its part
of the counts nor the search, and its point and field are masked as the
living layer masks them (`offline/shown.ts`). Put back, it returns the same way, or when the copy is
made again if it was off when the copy was made. Its field stays among the streets' colours until the
next build, as with the network. The same answer says the names people wrote that are in force: a
camera whose written name is no longer among them has its drawn name again, in its sheet, the list,
the search and on the map, refused or withdrawn alike; one named since bears its new name. The
privacy page says what a copy may still show.

**Said.** The bar under the top bar, « hors ligne », « 2 en attente → »: cameras, not pieces, and the
way to the page; where nothing is kept, no network brings its code: « vos contributions » at once.
The site is without network when the browser says so, when the page came from the device, or when the
server stays silent twice for 4 s (`offline/net.ts`); an error of the server is an answer. It is
asked again after 3, 5, 10, 20 then every 30 s, and at once when the browser says that the network is
back or the page is looked at. Who is signed in is asked again each time it answers, from the page's
first lines (`account/session.ts` followSession): a browser can say « no network » and be wrong, and
the kept page goes by a name whose session may be over.

**What is added waits** on the device as before (participation.md): dashed on the map, « envoi au
retour du réseau », sent once, whatever becomes of the send. The pseudonym signed in stays on the
device while a commune is kept (`lacarte.compte`), so that an add made without network is that
account's; signing out, deleting the account, the last « retirer » erase it.

**The page** (`?horsligne`): what is kept (« dans ce téléphone », on a computer « dans cet appareil »),
« retirer »; a commune searched and kept; what waits for the network, one row a camera, then « vos
contributions → », the counter's window, where each send can still be withdrawn; « mode léger ». Safari's seven days are said on an iPhone only, while a commune is kept, and not from the
home screen.

Benches `smoke-horsligne.mjs`, `smoke-parcours.mjs` (17); tests `tests/offline-*.test.ts`,
`tests/test_kept.py`.

## Deviations from the mockup (« Écarts à la maquette »)

### The search (lot C)

| Mockup | Code | Reason |
|---|---|---|
| « une commune, une adresse, une caméra » in the empty field | « commune, code postal, rue, caméra » | no address is known (no geocoder), the site's streets, communes and their postal codes are |
| Three groups | départements first, when one answers | « 93 » and « Seine-Saint-Denis » found nothing |
| The query drawn as text with a caret | a search field, 26 px (22 px on a phone) | it is typed into; 16 px at least on a phone (shared.md 1.2) |
| « les 48 résultats → » to a list of them | twenty of each group in the same dialog | no results page is drawn |
| « lieux »: squares and addresses (« Place Bellecour ») | the streets of the build that hold a camera, by name | no third-party geocoder (CLAUDE.md); a street without a camera is in no file of the site |
| A camera found by its street (« rue de Lyon ») | by its name only; its street said in its line | the API indexes names; streets are « lieux » |
| Phone (.tel9): the map's credit hidden under the dialog | kept at the bottom, under the dim | the ODbL attribution stays readable while the map shows (CLAUDE.md, publishable data) |

### « hors ligne » and the light map

| Mockup | Code | Reason |
|---|---|---|
| Reached from a phone's « ⋯ » (G-Horsligne-tel); no wide board | on a wide screen « hors ligne » after « pages légales → », behind the credit's « i » where the line does not fit | the page has to be reached there too, and the bar's icons are the boards' |
| The switch's row `.sw` | `.sl` | `.sw` is the legend's swatch in the kit |
| « hors ligne » with nothing kept: not drawn | « garder » and its search alone; no « dans ce téléphone » | an empty list says nothing |
| « mode léger » not on the page (G-Horsligne-tel) | at its foot on a wide screen alone, auto, oui, non | a wide screen has no « ⋯ » to hold the switch |
| « garder » (G-Horsligne-tel): the commune looked at, a search | those an address asks for (the icon's) between them | nothing is downloaded that the page does not say |
| A row of the kept: its name, its weight | « du 28 déc. » too; two communes of one name found: their département | how old it is says what it is worth |
| What waits: rows alone | under them, « vos contributions → » | the bar takes the place of the counter, which opened that window: a send must still be withdrawn without network |
| What waits: its points | not shown where the commune or the game's tables are not known | they would be guessed |
| Nothing for a copy being made, stopped, refused | « 2 sur 4 Mo », « arrêter »; « Le réseau s'est arrêté. « garder » reprend où c'en était. », « Pas assez de place dans cet appareil. », « Rien ne peut être gardé pour l'instant. », « La commune n'a pas pu être gardée : réessayez. », « aucune commune de ce nom », « la recherche ne répond pas » (the search's) | a gesture that fails without a word is taken for done |
| Outside the kept commune: not drawn | `.mlost`'s frame: « Cette partie de la carte n'est pas gardée », « voir Bernay » | never a blank map without a word |
| « envoi au retour du réseau »: a plain label | the label « pas envoyée » has, its edge in the action's colour, whole while its camera is in view, gone with it | one label for what has not left, whatever it waits for |
| « hors ligne » bar on every screen | not on the « hors ligne » page itself; the bar's counter takes the place of « 2 en attente d'envoi » | the page's title says it; one counter, not two |
| No board for a browser that cannot draw the map | the message in `.mlost`'s frame, « chercher » under it, the place in words | an empty screen said nothing, and nothing worked |

### The filters (C-Filtres)

| Mockup | Code | Reason |
|---|---|---|
| A shape's number at the tile's corner, beside its drawing (at most three figures) | on a line of its own above it, the tile 9 px taller | « 24 388 » over a whole region hid the drawing |
| Seven shapes to a row | four in a panel under 440 px (a tablet held upright); « panora-mique » broken in two | the longest names were written over their neighbours |
| Phone: the count's label and its link on two lines, the second under the number | the second line level with the number, the first above it | « tout réafficher » comes with the first choice: the line keeps one height, nothing moves under the finger |
| « tout effacer » and « voir les 36 caméras », 16 px each side | 10 px and less under 370 px of foot, their letters closer under 335, 13 px under 300 | « voir les 76 987 caméras » stays on its one line down to 320 px |
| Nothing said of what the map shows | always a sentence under the count below the street level, a line under the operator nobody has | the board is drawn at the street level, where the map needs no explanation |

### Surveillance Go's map (lot M)

| Mockup | Code | Reason |
|---|---|---|
| The map lettered in JetBrains Mono (street names 12 px, communes 12 px, départements 20 px in `--map-zone-ink`) | the basemap's Noto Sans, its sizes; around an open commune one size, 14 px | the map's glyphs are signed-distance PBFs fetched from Protomaps into `web/public/basemap/fonts` (`web/scripts/fetch-assets.sh`, not versioned; the benches link the main checkout's): JetBrains Mono's would be built from the versioned woff2 (feasible offline, MapLibre's TinySDF settings) but must then be versioned and copied there by every checkout, and that woff2 is cut to Latin-1, « œ » and punctuation: names beyond it (the neighbours' Ł, ň, ș…) would lose letters, a static glyph folder giving no fallback stack. A follow-up lot, with the owner's word on the cut |
| The fields' grounds see through (`--cam` at 0.10, 0.28, 0.55), the plan under them | the same colours made opaque over the page's ground; the buildings and roads drawn again above the fields | DECISIONS 2026-10-08, « One palette… » (each point shows its highest level, never a sum of cameras); the buildings lifted as punk's (2026-10-08) |
| The dots of a 10, 7 and 5 px tile | détecte and the other fields a dot every 8 px (16 px tile), reconnaît two in 8 px, identifie one every 4 px | a style pattern's tile is a power of two (MapLibre: seamless patterns) |
| The fields' outlines: 3.5 px around the open camera's three levels, 3 px around the others | the open camera's as drawn; the others' 3 px seen (a 6 px line, its inner half under their fill), dashes of 9 every 6 px, half-dots every 12 | the union's edge only, never each camera's outline inside a field (DECISIONS 2026-10-08) |
| The light iris `#007a38` in the stickers | `--cam` (#006830) | the design rules' green replaces it; one green for the camera |
| The communes' five greens as first drawn (light classes 4 and 5: #2f9d55, #22a052) and the vignette at 55 % in both modes | the ramp of 2026-12-22 (tokens.css `--map-ramp-1`…`-5`): two neighbouring classes 9 apart at least (OKLab × 100); the vignette at 7 % in light, 15 % in dark | classes 4 and 5 were one green (1.2 apart), and the vignette darkened a commune at the edge by a class or more, in both modes (`theme-go.test.ts` holds that a class reads as itself in the corner) |
| The country from afar (2.26): an image of the communes, 1 500 px wide, one per theme | the same drawn from their outlines, one file for both themes | sharp at every size from the whole country to z8, where the image had a third of a phone's pixels, and no heavier (112 KB for the two themes) |
| Its ground in light, a commune without a camera: `#efebe4`; « 0 » hatched in its legend | `#e9e5dd`; « 0 » in that colour below z8, hatched closer | « < 5 % » (`#e2f3e7`) was lost on it, 1.03 to 1, the more so as those communes are small: a step darker, the smallest at which they stand out (1.09 to 1; the ground itself moves by 2.2 in CIELAB, about what an eye can tell); dark has 1.28 and keeps the board's (`#0b0a0f`, one apart from `--surface`: the change of mode swaps the colours one for one). The legend draws « 0 » as the map does there |
| Its départements' thin line in light: `#cfc7bf` | `--line` (`#d6d0c8`) | the map's change of mode swaps its colours one for one (`theme.ts` colourMap): dark has one colour for the two |
| The open camera's streets « dans son champ » bright green, the others' pale green, both 9 px | the same colours, as wide as their road (streetwidth.ts) | the streets' width since rules 3.1 (DECISIONS 2026-10-16) |
| A camera's filmed streets follow its field | those of a camera added, moved or reshaped since the build (the living layer, 1.7) are worked out on the page; the ones the build had coloured for it at its old place, or for a camera removed since, stay until the next build | data: the streets' colouring is computed by the build, merged over all the cameras that film a street |
| Surveillance Go: the three reach levels labelled when a camera is selected (G-Fiche shows all three) | the same; the old map kept one label, chosen on a ticket | the ticket no longer exists; the board shows all three |
