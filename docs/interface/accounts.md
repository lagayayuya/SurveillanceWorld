# Accounts, settings and leaderboard

Sessions, the account's screen, settings and about, the leaderboard.

## In force

### Signing in, Surveillance Go (boards C-Connexion, C-Pseudo; 2026-12-18)

`src/go/connexion/` (route `connexion`, `?compte=connexion`, in the shell's modal host; hooks
`data-go="connexion.*"`).

- Signed out: a window over the dimmed map, « Se connecter », « Un compte OpenStreetMap
  suffit. Pas encore de compte ? Il se crée au passage. », « se connecter avec OpenStreetMap ↗ »
  (`/api/osm/login?then=<the page>`, or the camera whose sheet asked: `comeBackTo`; followed,
  the window says « Chargement de votre compte » while the browser leaves), « continuer sans
  compte » and ✕ (close: Back, or the bare map), « rien n'est publié sur OpenStreetMap sans
  votre accord » (true: nothing leaves to OpenStreetMap but by the person's choice in her
  settings, and nothing unreviewed at all), « vos données → » (`?page=confidentialite`).
  Escape closes it, the focus stays inside. Signed in, `?compte=connexion` opens the account.
  An opinion on a pending proposal, signed out, opens it (Participation's `login`).
- **Publishing what was sent without an account** (boards G-Publier, G-Bienvenue;
  `go/connexion/publier.ts`): « envoyer » by a visitor opens the same window on the camera's sheet
  (`?compte=connexion&cam=`), « publier votre caméra » or « publier votre correction »: the camera (its
  sticker, name, street, points), what an OpenStreetMap account is, « continuer avec OpenStreetMap ↗ »
  (back to the camera), « plus tard » and where it stays meanwhile. An account that exists comes back
  to the camera, published. A new one sees on « Bienvenue » every camera that waits here, someone
  else's included on a shared device, and publishes them with « publier ma caméra » (« ma correction »,
  « tout publier »), or makes its account alone with « plus tard ». Counted once a page (`hit("send")`,
  without an account only). The sign-in begun waits an hour (`api/osm.py TTL_S`, the cookies too: an
  OpenStreetMap account made on the way, its email read), 6,000 at once at most, the rate a
  minute that ten minutes and 1,000 allowed: under 30 MB of memory, full.
- The way back from OpenStreetMap is read once as the page starts, by one reader
  (`go/connexion/land.ts`, called by main.ts before the router's first screen): `?osm`,
  `?osm_why` and `?compte=motdepasse` leave the address at once; the page opens the window
  saying « Chargement de votre compte » until the session is known; then `signed` (and any
  other outcome signed in) lands on the account's screen with its line, `signed` with `?cam=`
  on that camera signed in, `signup` signed out on « Bienvenue », the others signed out on the
  window with their line (what did not go through: role alert, a « ! » before it; the reason
  under `?debug=1` only).
- « Bienvenue » (first sign-in): « votre pseudonyme », the API's suggestion in the field
  (the OpenStreetMap name, `compte_<number>` for one the sign-up would refuse),
  « ↻ un autre » (the suggestion with `_2`, `_3`…, as the API numbers a taken one), « votre
  compte est » privé (chosen by default) / public, the conditions' sentence, « c'est parti »:
  POST /api/osm/signup, then POST /api/me/settings `{public: true}` when public was chosen
  (refused or offline, the account stays private), then the account's screen with « Compte
  créé : bienvenue, … ». A pseudonym taken or outside the rule is said under the field (role
  alert, the field marked); the signup expired, closed meanwhile or its OSM account linked
  meanwhile brings the window back with its line. No ✕ on it (its board has none); the
  conditions' page and Back bring it back, what was typed kept. The cursor starts in the field,
  the window at its top, title in view, on the shortest screens too: only a keyboard coming up
  scrolls it (`src/keyboard.ts`).
- The password form (`?compte=motdepasse`, an address nothing links to: the team's and test
  accounts): the same window, « Identifiant », « Mot de passe », « Entrer », its refusal said,
  « Mot de passe oublié ? Me contacter » (mailto).
- Bench: `web/bench/smoke-connexion.mjs` (Chromium wide, WebKit phone; API simulated).

### The account's page, Surveillance Go (boards G-Compte, G-Compte-droits, G-Compte-badge; 2026-12-18)

`src/go/compte/` (route `compte`, `?compte`, in the shell's page host; hooks
`data-go="compte.*"`), from GET /api/me/dashboard, asked once per opening, and quietly again once
what waited on the device has left (its points are counted then). Signed out (or the
session gone meanwhile: 401) the address is the sign-in window's. The settings
(`?compte=reglages`) are a dialog over the page (below).

- « réglages » (`src/go/compte/reglages.ts`, its own view in the account page's dialog; hooks
  `data-go="reglages.*"`; the former OpenStreetMap address of the account is an alias of it):
  the pseudonym (a field and « modifier »: POST /api/me/settings, a name taken — the team's and
  the site's are, rules/names.yaml `reserved_pseudonyms`, with digits, signs or words such as
  « officiel » beside them too, and « admin », « modo » or « officiel » as a first or last word,
  « Admin_ivo » — or invalid said under it with the sign-up's sentences, what was
  typed kept in the field; the top bar and the page follow; past 9 letters on a phone, 18 on a
  wide screen, the field has its own line, where 32 read whole),
  « compte » public / privé, « signer mes caméras », « au classement » (each choice sent alone,
  drawn from the answer, one the API did not keep said under its own row; a private account's
  « au classement » is « non » and cannot be chosen: « Le classement ne montre que les comptes
  publics. »; made public it stays « non » until she says otherwise, whatever was chosen before; under
  « compte », said first and read with its buttons. Every public profile lists the cameras, and
  each opens at its place; what is agreed to is their plan. Public: « chaque caméra de votre
  profil s'ouvre à son endroit, et le plan les situe »; private, what « public » would do, « en
  public, chaque caméra de votre profil s'ouvrirait à son endroit, et le plan les situerait »; the
  sign-up window's « public » says it too, and either choice of « public » is sent as made under
  that sentence, `places_said`. An account public since before it reads « chaque caméra de votre
  profil s'ouvre à son endroit ; le plan n'en dit que le nombre », with « les montrer sur le
  plan » under it (44 px): the plan is added without going private, so the account keeps its place
  in the leaderboard,
  `show_places`), « thème » sombre / clair / auto (kept on the device, theme.ts),
  OpenStreetMap (« compte lié » and « délier », or « compte non lié » and « relier » with the
  password asked again), « publier sur OSM » (below), « mot de passe » (« changer »: the
  current one and a new one of 12 characters at least, POST /api/me/password, the other
  sessions end), « exporter ↓ » (GET /api/me/export), « se déconnecter », « supprimer » (the
  password, or the pseudonym retyped for an account without one, and the access key of an administrator who has one, participation.md; then the sign-in window says
  « Votre compte est supprimé… »). A form opened takes the focus and comes whole into view, its
  refusal too, « ! » before it. The session ended meanwhile (401 `session`, not a wrong
  password's `credentials`): the sign-in window, « Votre session a pris fin : reconnectez-vous. ».
  Tab stays in the dialog, Escape and ✕ close it.
- « publier sur OSM » (the OpenStreetMap synchronisation; `account/osm.ts` readSync /
  startSync / stopSync, `account/syncline.ts`): drawn only when GET /api/config says `sync`
  and GET /api/osm/sync says `offered`. « non, je reste sur <le site> » (the default) or « oui,
  en mon nom » (« depuis <mois> » while on); « activer » opens the text (what leaves, what
  never leaves, public and permanent), the password asked again (none for an account without
  one) and « autoriser sur OpenStreetMap » (POST /api/osm/sync `{on: true}`, then OSM's page;
  back with `?osm=write_on`); « arrêter » opens its warning and « rester sur <le site> »
  (`{on: false}`). A state line, when it applies: suspended by the team, authorisation
  revoked (« autoriser à nouveau »), account blocked at OSM, rate limited, OSM down, OSM's test
  server. Under it « Vos envois vers OSM » lists the contributions of that GET, newest first,
  months only, each with what became of it (waiting for the review or for the next build,
  published with its changeset link, conflict, uncertain, changed at review).

- Left column: « mon compte · depuis <mois année> » (the account's `since`), the pseudonym
  drawn big (the boards' pixel title, its hatched shadow; the page's h1, hidden, says « <pseudonyme>,
  mon tableau de bord »), « classement → », « réglages → », then the line a return from
  OpenStreetMap or a first sign-in left (« Connexion réussie avec OpenStreetMap. », « Compte
  créé : bienvenue, … »: gone by itself after seven seconds, `landing.ts` leaves, and read from a
  status region that stood before its words; a refusal stays: role alert, « ! » before it). Through
  on OpenStreetMap but without a session, the sign-in window says that the browser did not keep it
  (« Ce navigateur n'a pas gardé la connexion… »), or « La connexion n'a pas abouti » when the
  server does not answer, never « réussie » (`landing.ts` landingOf).
- The centre: the town « in 3D » (`plan.ts` and `outlines.ts`, pure; `planmap.ts`, `planview.ts`;
  hooks `data-go="compte.plan-*"`): a second, small MapLibre map, tilted 58°, chosen by measure over
  an SVG blown up (on a phone slowed four times 60 images a second in the street, against 10). It
  is made only once the plan comes near the screen, asks for the streets only once zoomed in, and is
  kept, emptied, for the next time a screen shows one: an iPhone holds sixteen drawing contexts, does
  not take a removed map's back at once, and then closes the oldest, the page's own map.
  - Whole: the town's outline, its neighbours and their names. Paris, Lyon and Marseille are one town,
    their arrondissements in thin lines with their numbers, as the figures, a profile and the
    leaderboard count them. The outlines are one file per département,
    `jeu/places/<département>-outlines.json`, made by `lacarte-jeu tables`
    (`lacarte_jeu/outlines.py`: a topology, each shared border once; France 15 MB, 6 MB gzipped,
    61 KB the median département and 129 KB the largest), asked once the lists are drawn; without it
    the frame of the town's bounds.
  - Closer, down to the street: the streets and their names, the houses' numbers, each camera at its
    place with its field, over the buildings and under the names, « © OpenStreetMap ». « + » and « − » (« + » goes to the camera nearest the
    middle), the wheel, two fingers, the keyboard on the ground (arrows, `+`, `-`), up to 18.5
    on every screen: closer, the street often had no name in sight (19 cameras of 24 on a phone at
    19.5: the ground's tiles end at zoom 15). The streets are the map's own line (`--map-road`). A turn of the wheel belongs to what it began over (`plan.ts` Wheel): begun over the page it scrolls it, even when the
    plan comes under the pointer; over the plan it zooms, and scrolls the page only when the whole town
    already shows. Two fingers zoom it, the mouse drags it. One finger
    scrolls the page while the whole town shows, and moves the plan as soon as it is approached (the
    same step as « − » at rest); the browser is told which by `touch-action`, changed with the zoom,
    so before the next touch (`planmap.ts` approach). A gesture begun over the whole town and ended
    closer goes on: the finger left moves the plan. The page is scrolled beside the plan: under and
    over it, and on a phone lying down in the 48 px left on each side of it.
  - The account's cameras are links to their sheets, « <nom>, votre caméra », and what is to do nearby
    is lettered as the list (a row and its pin answer each other under the pointer). A pin is
    30 px. Two are one, with their number, when less than 14 px would be seen of the one behind in the
    view of the moment (`plan.ts` gather, measured on the screen: side by side they stand closer than
    one behind the other): a button that lists them, in the order of « mes caméras ». Set turning, it
    is 14 px at the worst of the turn, for all of the turn: none parts nor gathers while it turns, and
    nothing is computed at each image. At the closest zoom only cameras at the same spot are one. They part
    and gather once a gesture has ended and the fingers have left, so that a finger on one keeps what
    it holds. A group stands at one of its cameras and takes those near it, not those near them, the
    camera with the fewest around it first. A count that a pin in front would hide is
    at its frame's other corner. Each pin keeps 44 px under a finger (a ring under all the pins); where two meet, the pin nearest the finger is the one opened. 41 cameras around Paris 12e on
    a phone (tests/fixtures/plan-paris12.json): 26 pins or more at zoom 14, 33 or more at zoom 15,
    whatever the turn, and 40 at the closest, two being at the same spot. A name on the ground is shown whole, or not while a pin, a profile's sign, a
    button or the plan's edge would cut it.
  - It turns by itself, also under the mouse; « tourne seule » (`aria-pressed`) stops it, as does moving
    or zooming it oneself, from the gesture's first sign (two fingers down, the wheel, a key), before
    the map knows it for one: each image of the turn is a jump, which would undo it. Still while a list
    is open, a hand is on the ground, a pin is pressed or has the keyboard's focus (not the focus a
    list closed by a finger or the mouse gives back), the plan is off screen or the page hidden, and
    always with less motion asked. The button and the ground's sentence say what it does: held by a
    list or by the keyboard's focus, « tourne seule » is not pressed, and one press closes the list
    and sets it turning. A press opens the pin it began on.
  - « ‹ » and « › » go from one town to the next, the most cameras first, then by name; the name between
    them opens their list (arrows, Home, End, Enter, Escape). « ouvrir sur la carte → » opens the
    town's panel while the whole town shows, else the map at the same place. None: « Vos communes
    s'afficheront ici dès que vous aurez une caméra. ».
- The widths: three columns from 1200 px (the board); from 900 px two, the plan over the lists on
  the right; under 900 px, or under 1200 px on a window of 620 px or lower, one column that
  scrolls (three columns from 1200 px whatever the height: each scrolls); the phone (and a phone
  lying down) its board's. The dialogs stay over the page at each but the phone's.
- « Mon bilan »: this month's rank (« <n>e », « 1er »; « — » without a point this month) « en
  <mois> », only of an account that is in the leaderboard (two figures otherwise), the cameras, the
  communes (Paris, Lyon and Marseille one each, as on the plan, a profile and in the leaderboard), each
  word in the singular for one; what the older queue still holds, « n changements attendent la
  relecture de l'équipe » (the dashboard's `reviewing`: they earn nothing until then); the tier: its
  name, the points in all, said here only, a bar from this tier's threshold to the next one's (the
  share done plain, the pending share hatched after it; at the top tier, of all her points), « à
  <seuil> : <le droit suivant> → » (the next tier's name when it opens nothing, « vigie »; the top tier: « tous les droits → ») and « +N en attente ». The
  whole tier is a link to « mes droits ». Numbers are written by `go/numbers.ts`: French, the
  thousands' space one the display font holds.
- « badges · N sur 7 » and « tous les niveaux → » (the badges' table): the seven families in the
  rules' order, each medal (go/badges/medal.ts:
  the family's outline and emblem; II an inner ring, III a hatched shadow and four sparkles;
  none yet a dashed grey outline and « — »), its name, its level, a link to its dialog.
- « mes droits » (`?compte=droits`) and a badge (`?compte=badges&badge=<famille>`): dialogs
  over the page (wide: the page dimmed and inert behind, the focus on the title, Tab kept
  inside, Escape and ✕ close the dialog only, Back too); on a phone the dialog is the page.
  « mes droits »: the tier again, the four tiers (reached marked, this one outlined: aria-current)
  with their rights, then « en attente · +N » and each pending row (the camera's name, a link
  to it; its points; what changed — « forme », « ajout », « toujours là ? » —, « <jour> · attend
  une confirmation, ou le <jour> », or what it waits for:
  the team, a contest). A badge: its medal, « <famille> <niveau> », what it counts
  (« caméras ajoutées, sans celles en attente » while points of the person wait: a badge counts
  what has its points for good, rules/game.yaml; the counter alone otherwise), « n / seuil »
  and its bar, « encore N pour <famille> <niveau suivant> », the three levels with their
  thresholds; caméraphile also the seven shapes (each camera's sticker, ticked once met; « ??? »
  until then).
- « mes caméras · N » (the dashboard's `inventory`, the last added first, always: `added` is the day
  she first touched the camera, by its add or her first change that counts, and a later change moves
  nothing; 100 at most — the API's largest page): « toutes · N », « créées · N », « modifiées · N » (the API's counts; a choice
  asks the dashboard again with `which=`, an older answer arriving late dropped), each camera
  its sticker, « + » when created, its rarity bars (one lit per step: courante, peu courante,
  rare, très rare, unique), its name (« caméra sans nom » when none), the day under it (« 29 déc. », its year past
  eleven months), a link to its sheet named « <nom> <jour>, créée|modifiée, <rareté> »; none: « aucune caméra ici pour l'instant »; a choice that
  gets no answer: the list and its filter as they were, « Hors ligne : la liste reste celle
  d'avant. » or « Pas de réponse… » under the filter (role alert; a profile's too).
- « à faire tout près » (go/compte/lists.ts, tests/go-compte.test.ts): computed in the page
  from the cameras of the map's loaded tiles around the device's position, which never leaves
  the device (position.ts keeps it in memory; no request carries it). Nothing is asked at
  mount: with « Me localiser » already on and the map open around the position, the rows come
  at once; otherwise « Votre position reste sur cet appareil… » and « me localiser » (the
  browser asks on that tap). Within 500 m, nearest first, five at most (letters A…E): a camera
  with at most 2 of its 6 lines surveyed is « à compléter » (« Tube · 1 / 6 »), else a public
  camera nobody has seen on site (no `vm` month, no on-site bit `os`) is « toujours là ? », unless it was changed or seen in the
  last 180 days (the tiles' `ed`, and `GET /api/cameras/recent`, the whole list: where she stands is
  asked of nobody); a
  camera verified gone (`gm`) or removed since the build (`ctx.live`) is left out. A fix never
  moves the map (its view's requests would carry the place): a position outside the map's loaded
  view says « La carte n'est pas ouverte autour de vous… » with « ouvrir la carte autour de
  moi → », which on that tap opens the map near there, not on the spot (its middle rounded to
  1/200 of a degree, up to some 300 m away: the map's requests carry its view, never her
  position, as the card says). The map goes there before the account is left, so that Back, which gives
  a screen and its place, finds the rows. Refused or lost, a line and « me localiser » again. The
  button stays, dimmed, while the position is looked for, and what the tap gives comes in view with its own
  button.
- One's place is kept (`go/compte/kept.ts`: the account, a profile, the leaderboard, a commune's or
  a département's panel): Back from a camera, a profile or the leaderboard finds the page as it was left — what it showed at once
  (asked again quietly; a profile excepted, below), each column's scroll, the focus on the link used (the pin, for a camera
  chosen in a grouped pin's list, once the plan is drawn), the plan's town and the place looked at in it, the filter, the leaderboard's pages; a dialog closed too. In the page's memory only, under a
  mark on the history's step (its scroll noted again only once it is put back), forgotten when the account changes; opened anew, a page starts anew.
- The API failing on GET /api/me (not a 401) is not a session gone: the page says « Votre compte
  ne s'ouvre pas… », « réessayer » asks who is signed in again. Contributions closed (GET
  /api/config), the site has no account at all: the address opens the map.
- The top bar over the account's pages and a profile (`go/compte/bar.css`): the account's key
  marked; « filtres » and « ? », which act on the map, not there (the boards').
- « + ajouter une caméra » (wide only, as on the board): the map, then its own « ＋ Ajouter ».
- Bench: `web/bench/smoke-compte.mjs` (Chromium wide, WebKit phone; API simulated): the
  inventory and its filter, no geolocation call before the tap, the rows from the CI tiles,
  no request from the tap on carrying the position; the plan (`window.__plan`): its lines and names,
  no pin over another nor name under a button at any angle, what stops its turning, its zoom by
  buttons, wheel, keyboard and drag, the map at the same place and Back, the account opened and left
  twenty times with the page's map never lost.

### The leaderboard, a profile, the badges' table, Surveillance Go (boards G-Classement, G-Profil, G-Badges; 2026-12-18)

- The leaderboard (`src/go/classement/`, route `classement`, `?classement`, in the shell's modal
  host; hooks `data-go="classement.*"`): GET /api/classement, « ce mois-ci » / « depuis le
  début », the area (« France », then the person's main town's département and the town, from
  the API's `me.town`; a native select), ten rows a page: rank, pseudonym (a link to its
  profile, one's own too), its main town, cameras, towns, points; the person's own row marked « vous » (after
  the page when she is below it or not listed, the API giving it to her only; not listed, no
  rank: « hors classement : vous seriez 6e »); « les N suivants → » asks the next ten. Its ⓘ
  says who is in it and that points, cameras and towns count there once confirmed: a profile
  may show more. Anyone may open it. On a phone the dialog is the page: rank,
  pseudonym and cameras.
- A pseudonym is a link to its profile wherever it is written (the leaderboard, a camera's
  « origine », « renommée par », « participants » and history, a commune's history) when that profile is
  public, by the API's word (participation.md); a private one that signs stays text, and nothing says
  that it has a profile. Links are underlined and in the action's colour; a signature
  is in the text's.
- A public profile (`src/go/profil/`, route `profil`, `?profil=<pseudonyme>`, page host; hooks
  `data-go="profil.*"`): GET /api/profile; the account page's layout and rules (compte.css):
  « profil public · depuis <mois> », the pseudonym drawn big, its rank this month, its points in all,
  cameras, towns; « ses badges » (earned only); « ses villes » (each town's coat of arms,
  go/data.ts `blason`, in its frame, the town's initial in the empty shield until its image arrives, or without one; its count; a link to its
  commune); her towns on the account's plan; « ses caméras » (the account's inventory and filter, the last changed first as before; no day of
  hers is on the page nor in the API's answer, and their order says no more than it did).
  On the plan, when her account chose « public » under the sentence: her cameras where they stand
  (a pin each, « sa caméra », that leads to the camera; a group's list; the zoom down to the
  street; « ouvrir sur la carte → »), no « + ajouter » nor anything to do, the pins those of the
  list's page (the newest 100, the filter's). A town pinned in part says so under the plan's
  switcher, « 3 sur 41 caméras »; one with no camera among those listed has its sign, « 41
  caméras ». The account's plan says both the same way. Else (public since before it): no pin, a
  sign saying how many of her cameras each town has; it turns, and does not zoom (the list under it
  opens each camera at its place, as it always did). The four
  figures on two rows of two, all at 40 px (up to « 128 400 » on a 320 px phone); out of the
  leaderboard, three: the first across, the two others under it. Its owner may make it private at
  any time, so nothing of it is kept: the tab left, it is taken off the screen and asked again on
  its return; Back shows « chargement » until the answer, then the same town, zoom, filter and
  scroll; the network lost, « réessayer ». The keyboard comes back to the row or the pin it was
  left on, as for Back; no longer there (a group's cameras apart now, or the places no longer said), to
  « ses caméras », the list's head. A camera taken off, hidden or
  whose only change was undone is on neither; made private, the next answer is the 404 (the answer
  is kept by no cache, `no-store`). A private, unknown or closed
  account is one 404: « introuvable », « Ce profil est privé, ou n'existe pas. », « la carte → »;
  one's own, private: « C'est votre profil, et il est privé… » and
  « réglages → » (the page compares with who is signed in; the API's answer is the same 404).
  On a phone, the board's one column, read and gone through in the order it is seen: the figures
  from edge to edge, the plan, then each list under its title, unframed.
- The badges' table (`src/go/badges/table.ts`, route `compte.badges`, `?compte=badges` without
  `badge`, page host; hooks `data-go="badges.*"`): the seven families, what each counts, their
  three levels with their thresholds (rules/game.yaml), the levels reached drawn, the last one
  marked; the person's progress (GET /api/me/dashboard's badges): « n / seuil » and its bar, the
  count alone at the top level; under the title « ce qui est en attente ne compte pas encore »
  while points wait; ✕ and Escape go back to the account, also from its address. Fluid between the boards' widths
  (under 900 px the bar over its count). Signed out: the sign-in window.
- Bench: `web/bench/smoke-compte.mjs` (the three, API simulated).

### Sessions and settings (API)

- `GET /api/me` says who is signed in (`account/session.ts`): signed in (200), a visitor (401),
  unknown (offline, the API down; without network where a commune is kept, the pseudonym last signed
  in there, map.md 1.11: the screens behave as before accounts, a send waits in the
  queue). The session is a cookie the page never reads.
- The password form (`?compte=motdepasse`) and the team's sign-in at `/revue` (POST
  /api/review/session, `review/auth.ts`: a reviewer's or an administrator's password; a session
  the map opened never opens it; then the account's access key if it has one, participation.md) are separate from the map's OpenStreetMap sign-in.
- Settings: `GET /api/me/settings` and `POST` {pseudonym?, public?, history_pseudonym?,
  leaderboard?}. Every account starts private (`accounts.public` false): its profile is the
  same 404 as an unknown one, it is in no leaderboard, its pseudonym on no history unless
  chosen. A new pseudonym: the sign-up's rule, 2 to 32 of `A-Z a-z 0-9 . _ -` (422
  `pseudonym_invalid`), not another's in any case nor one of the team's (409 `pseudonym_taken`); the histories show it
  at once. `public: true` on a private account sets `leaderboard` to false unless the same request
  gives it. The score, tiers and leaderboard: participation.md, « the game ».

## Deviations from the mockup (« Écarts à la maquette »)

### Signing in (C-Connexion, C-Pseudo)

| Board | Code | Reason |
|---|---|---|
| C-Pseudo: « libre » under the pseudonym | nothing until « c'est parti »; a pseudonym taken is said then, under the field | data: the API has no availability check (POST /api/osm/signup's 409 alone says it) |
| C-Pseudo: « ↻ un autre » | the API's suggestion with `_2`, `_3`… | data: the API makes one suggestion (GET /api/osm/signup); the numbering is its own rule for a taken one (`osm.suggest`) |
| C-Pseudo: the pseudonym drawn as the box's text | a real field in the box, 20 px | WCAG 4.1.2 (a field the keyboard and a reader reach) |
| C-Pseudo: no conditions' sentence | « En validant, vous acceptez les conditions d'utilisation et de contribution. » above « c'est parti » | the launch lot's legal acceptance (an account is made by this gesture) |
| C-Pseudo: private / public as two drawn boxes | the same boxes over real radios (unseen), the box outlined on focus | WCAG 4.1.2, 2.4.7 |
| G-Bienvenue: « publier ma caméra » alone | also « plus tard » | the camera may be someone else's, left on a shared device: never published without a way to refuse |
| G-Bienvenue: one camera | each one that waits on the device, « tout publier » | data: several may wait |
| G-Publier: the camera added | « publier votre correction » for a change, a deletion asked for or « toujours là ? » | the same way for every send |
| C-Connexion: no state for a return from OpenStreetMap | the line at the top of the window, « ! » before what did not go through; `?debug=1` the reason under it | data: the OSM sign-in's outcomes (OSM lot 1); a state is never a colour alone (WCAG 1.4.1) |
| C-Connexion on a phone: 120 px of map over the window, its two keys one under the other | a phone lying down: right under the bar, the keys side by side | 390 px high, its last line was cut by its own edge |
| C-Connexion: no state while the page leaves or comes back | « Chargement de votre compte » in the window | the return is read before the session is known (lot of 2026-10-12: never the signed-out window in between) |
| C-Connexion: only OpenStreetMap's key | sign-in with OpenStreetMap off (an older API, offline): « La carte se lit sans compte. » and « Me contacter » (mailto) in the key's place; on OSM's test server « · serveur de test » in the key | data: GET /api/osm/status; an existing state of the person's access |
| C-Connexion: « Un compte OpenStreetMap suffit… » | sign-ups closed: « Les inscriptions sont fermées pour l'instant : seuls les comptes qui existent déjà peuvent entrer. » | data: GET /api/config `signups` (the lead would be false) |
| No board for the password form | the same window: two fields (« Identifiant », « Mot de passe », 20 px), « Entrer », its error, « Mot de passe oublié ? Me contacter » | an existing way in (the team's and the test accounts), at `?compte=motdepasse` only |
| The backdrop leaves the top bar lit (`.o3dim` from 40 px) | the shell's backdrop covers the bar too (the sign-in window; not the leaderboard, whose veil starts under it) | the shell's modal host (go/shell.css), not this view's |

### The account's page (G-Compte, G-Compte-droits, G-Compte-badge)

| Board | Code | Reason |
|---|---|---|
| « mes caméras » shows every camera | the 100 newest, « les N plus récentes, sur M » under them beyond | data: the dashboard pages its inventory (game.py PAGE_MAX 100); the boards draw no « more » |
| A filter's choice redraws the list | the dashboard asked again with `which=` (the list dimmed meanwhile) | data: no inventory-only route |
| A day under each camera's name, « 29 déc. » | the same; its year past eleven months, and the day in the link's name | the same day of another year read as this one's; WCAG 2.5.3 |
| The plan's pins, 38 px | 30 px, their ring 44 px | asked for: pins stand apart sooner (2026-12-29) |
| The plan on a phone: 420 px high, edge to edge | lower on a screen under 628 px high (360 px of 568); lying down, 48 px left on each side | a finger on the plan moves it once approached: the page keeps a place to be scrolled by |
| « à faire tout près »'s ⓘ: « … ou une caméra presque vide. Positions et distances d'exemple. » | the first sentence only | the second is the board's note on its sample data, false on real rows |
| « à faire tout près » always filled | « me localiser » (a `.bk`) and a line until a position is known; refused, lost or outside the map's view: a line | privacy (no prompt at mount; the position never leaves the device); the rows come from the map's loaded tiles only |
| « à faire tout près »: how near, how empty | 500 m, five rows, « presque vide » = at most 2 of 6 lines | not drawn (the boards' rows are 120 and 260 m, 1 / 6): the page's constants (go/compte/lists.ts) |
| ⓘ's box 330 px wide from the ⓘ | the box spans the card under its title | the board's box would leave the right column (and the phone's screen) |
| The rows of « à faire tout près » are live | the build's tiles: a camera added since the build is not offered, one removed since is left out (`ctx.live`) | data: the tiles are the build's |
| The tier and the badges carry aria-labels (« Niveau <palier>, <n> points… », « <famille>, niveau <n> : voir la progression ») | the links' names are their shown words with hidden ones around (« <famille>, niveau <n> : voir la progression »; the tier's words then « . Voir mes droits ») | WCAG 2.5.3 (a name holds the words shown) |
| No line for a return from OpenStreetMap | the line above « Mon bilan » (role status; a refusal role alert, « ! ») | data: the OSM sign-in's outcomes (OSM lot 1) |
| A badge: « caméras ajoutées » | « caméras ajoutées, sans celles en attente » while some wait | data: « 1 / 10 » beside « créées · 42 » in « mes caméras », the 41 others waiting |
| G-Compte: three figures, the rank first | two for an account out of the leaderboard | data: the API's rank is then « as if listed », a listed account's own number |
| G-Compte: under the bar « tous les droits → » at any tier | the next right and its threshold until the top tier, which reads as the board's | the board draws the top tier; below it the next right is what one looks for (G-Compte-droits) |
| « badges · 3 sur 7 » alone | « tous les niveaux → » at its right | the badges' table (G-Badges) has no other way in |
| « mes droits »: « Méduse Sage · 14 sept. · attend… » | what changed before the day (« forme · 14 sept. ») | data: one camera has several pending rows a day, alike without it |
| « mes caméras »: four columns, the names' letters spaced | as many columns of 76 px as hold (three under 375 px), the letters not spaced | data: « Pointilleuse », « Observatrice » touched each other |
| « mes caméras », « ses caméras »: names in one size, a tile each | a long word written smaller, down to 10 px; one of more than 15 letters, its camera over two tiles, its sticker as large as the others | data: a name written by hand may be one word of 24 letters, cut in the middle |
| No waiting nor failure state | « Chargement de votre compte »; unreachable: « Votre compte ne s'ouvre pas pour l'instant… » and « réessayer » | the page's own states |
| A pending row waits for a confirmation only | the team's decision (a deletion signal) and a contest said too | data: the API's `waits` (confirmation, contest, team) |
| Each column fixed at the board's 900 px (overflow hidden) | each column scrolls | real lists are longer than the board's |
| The level III sparkles are drawn for the diamond only (fact-checker) | the same four sparkles at the box's corners for every family | no board draws another family at III |
| The town's plan: each camera its numbered pin | the pins of which less than 14 px would be seen behind another are one with it, with their number, a button that lists them; a pin apart is a link named by its camera | a real commune's cameras stand in the same streets (17 in one centre): covered, they are neither seen nor reached |
| The town's plan on a phone: its controls on one line | « ouvrir sur la carte → » on a second line under « tourne seule »; « + » and « − » under the switcher | all at 44 px do not hold in 358 px |
| The town's plan: names lying on the ground, some upside down as it turns | the names upright, facing the reader; hidden while the plan's edge, a button or a pin cuts them | they are read at every moment of the turn |
| The town's plan: neighbours up to the plan's edges | around Paris the ground stops with its nearest neighbours | data: the outlines come one département a file (`places/<département>-outlines.json`), with the neighbouring communes that touch it |
| G-Compte-zoom: the streets' names in a monospaced face | in the map's own text face, lying along their street | the map's label glyphs are drawn once for the whole site (`basemap/fonts`) |
| G-Compte-zoom: squares' names, one-way arrows; no credit | the streets' names and the houses' numbers only; « © OpenStreetMap » | the names of places and shops hid the cameras'; the data's licence asks for the credit |
| The names of a card's title on one line | under 360 px « tous les niveaux → » goes under « badges · N sur 7 »; under 1200 px nothing else moves | at 320 px it left its frame |
| No board between 390 and 1440 px | two columns from 900 px, one under it | the three columns crushed the plan to a strip |

### « réglages » (G-Reglages)

| Board | Code | Reason |
|---|---|---|
| « animations oui / réduites » | not drawn | no setting holds it yet: the system's reduced motion is followed; a switch that stops nothing would lie |
| Password and publication on OpenStreetMap not drawn on G-Reglages | built with the board's own rows (export, OSM link, deletion form) | the board does not draw them; the rows keep the kit's vocabulary |
| No way to sign out | « session · se déconnecter » | signing out stays reachable |
| OpenStreetMap only « compte lié · délier » | « compte non lié · relier » (the password asked in the row); no « délier » without a password | data: an account made with OpenStreetMap would be locked out (API 409) |
| « supprimer » alone | its confirmation under the row (password, or the pseudonym retyped) | the API asks it; nothing undoes a deletion |
| The pseudonym a box | a field and « modifier », the answer's line under it; a long one has its own line | the change is typed; 16 px on a phone; 32 letters are allowed, the box shows 9 |
| G-Reglages on a phone: the key at the left, its value at the right | the same, the value under its key where both do not hold (320 px) | « OpenStreetMap » and « compte non lié » wrote over one another |

### The leaderboard, a profile, the badges' table (G-Classement, G-Profil, G-Badges)

| Board | Code | Reason |
|---|---|---|
| G-Classement: the dialog over the account's page | over the map (the shell's modal host) | one screen per address (the shell's router): `?classement` replaces `?compte`; ✕ and Back come back to the account |
| G-Classement: « <ville> ▾ », the person's town chosen | « France » first; the département and the town once the first answer names her town | data: the town is known from GET /api/classement's `me.town` only |
| G-Classement on a phone: the periods and the area on one line | the area under the periods when it would not be read (360 px, the commonest Android width) | « France » read « Fran » |
| G-Classement: one's own name in the text's colour | in the links' colour | it leads to one's own profile, as others see it |
| G-Classement: the area a link with « ▾ » | a native select under the same box, 16 px on a phone | WCAG 4.1.2; an iPhone zooms on a smaller field |
| G-Classement: « les N suivants → » leaves for a page | the next ten rows under the others | no address for a leaderboard's page (the router's parameters) |
| G-Profil: the cameras' numbered pins on the 3D town | for an account public since before « public » said it shows where: the plan without them nor its zoom, a sign with their number in the commune | its owner was not told (DECISIONS 2026-12-28; `/api/profile` carries no point) |
| G-Profil: a town's link named « <ville> : N caméras » | « <ville> N caméras » (the shown words, « caméras » hidden) | WCAG 2.5.3 (axe label-content-name-mismatch) |
| G-Profil on a phone: no « ses villes » | kept, after « ses badges » | the wide board has it; the same page |
| G-Badges: a sheet of reference, no way out | ✕ at the title's right | the table opens from the account and comes back to it |
| G-Badges: nothing between the title and the table | « ce qui est en attente ne compte pas encore » while some waits | as the badge's dialog |
| G-Badges: no board between 390 and 1440 px | the columns closer, under 900 px the bar over its count | at 768 px the last column left the screen |
| G-Profil: « les N autres → » | the 100 newest, « les N plus récentes, sur M » | as the account's inventory |
