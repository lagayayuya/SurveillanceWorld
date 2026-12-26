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
  A contribution started signed out opens it (Participation's `login`).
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
  publics. »; made public it stays « non » until she says otherwise, whatever was chosen before), « thème » sombre / clair / auto (kept on the device, theme.ts),
  OpenStreetMap (« compte lié » and « délier », or « compte non lié » and « relier » with the
  password asked again), « publier sur OSM » (below), « mot de passe » (« changer »: the
  current one and a new one of 12 characters at least, POST /api/me/password, the other
  sessions end), « exporter ↓ » (GET /api/me/export), « se déconnecter », « supprimer » (the
  password, or the pseudonym retyped for an account without one; then the sign-in window says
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
  OpenStreetMap or a first sign-in left (« Vous êtes entré avec OpenStreetMap. », « Compte
  créé : bienvenue, … », a link refused: role alert, « ! » before it).
- The centre: the commune « in 3D » (`plan.ts`, `outlines.ts`, `planview.ts`; hooks
  `data-go="compte.plan-*"`): the commune's outline, its neighbours around it and their names on
  the ground, tilted in CSS, turning by itself (« tourne seule », a button, `aria-pressed`;
  stopped under the pointer, while the focus is in it, off screen, with less motion asked). The
  outlines are one file per département, `jeu/places/<département>-outlines.json`, made by
  `lacarte-jeu tables` (`lacarte_jeu/outlines.py`: a topology, each shared border once; France
  15 MB, 6 MB gzipped, 61 KB the median département and 129 KB the largest), asked once the
  lists are drawn; without it the frame of the commune's bounds. The account's cameras stand on
  it, each a link to its sheet named « <nom>, votre caméra », and what is to do nearby, lettered
  as the list (a row and its pin answer each other under the pointer). Pins that would cover one
  another at any moment of the turn are one, with their number: a button that lists them, each
  a link. The ground ends on a circle (`plan.ts` REACH) well before the eye: a layer that ran
  behind it was painted by Chrome over the page's own buttons, twenty-four communes in sixty-four.
  A name is written where it holds inside its own commune, clear of every other, as far as it can
  be from the pins; the commune's own is placed first; one that does not hold is not written, and
  one a pin passes over as the plan turns fades meanwhile. « ‹ » and « › » go from one of the account's communes to the next, one dash each, past
  eight « 3 / 24 »; « ouvrir sur la carte → » opens the commune's panel. None: « Vos communes
  s'afficheront ici dès que vous aurez une caméra. ».
- The widths: three columns from 1200 px (the board); from 900 px two, the plan over the lists on
  the right; under 900 px, or under 1200 px on a window of 620 px or lower, one column that
  scrolls (three columns from 1200 px whatever the height: each scrolls); the phone (and a phone
  lying down) its board's. The dialogs stay over the page at each but the phone's.
- « Mon bilan »: this month's rank (« <n>e », « 1er »; « — » without a point this month) « en
  <mois> », only of an account that is in the leaderboard (three figures otherwise), the points
  in all (the tier's own figure), the cameras, the communes (Paris, Lyon and Marseille one each,
  as on a profile and in the leaderboard), each word in the singular for one; a number of five signs or
  more drawn smaller to hold in its column (`go/numbers.ts`: French, the thousands' space one the
  display font holds); what the older queue still holds, « n changements attendent la
  relecture de l'équipe » (the dashboard's `reviewing`: they earn nothing until then); the tier: its name, the counted points, « +N
  en attente », a bar from this tier's threshold to the next one's (the share done plain, the
  pending share hatched after it), « à <seuil> : <le droit suivant> → » (the top tier: « le
  palier le plus haut : tous les droits »). The whole tier is a link to « mes droits ».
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
- « mes caméras · N » (the dashboard's `inventory`, newest first, 100 at most — the API's
  largest page): « toutes · N », « créées · N », « modifiées · N » (the API's counts; a choice
  asks the dashboard again with `which=`, an older answer arriving late dropped), each camera
  its sticker, « + » when created, its rarity bars (one lit per step: courante, peu courante,
  rare, très rare, unique), its name (« caméra sans nom » when none), a link to its sheet named
  « <nom>, créée|modifiée, <rareté> »; none: « aucune caméra ici pour l'instant »; a choice that
  gets no answer: the list and its filter as they were, « Hors ligne : la liste reste celle
  d'avant. » or « Pas de réponse… » under the filter (role alert; a profile's too).
- « à faire tout près » (go/compte/lists.ts, tests/go-compte.test.ts): computed in the page
  from the cameras of the map's loaded tiles around the device's position, which never leaves
  the device (position.ts keeps it in memory; no request carries it). Nothing is asked at
  mount: with « Me localiser » already on and the map open around the position, the rows come
  at once; otherwise « Votre position reste sur cet appareil… » and « me localiser » (the
  browser asks on that tap). Within 500 m, nearest first, five at most (letters A…E): a camera
  with at most 2 of its 6 lines surveyed is « à compléter » (« Tube · 1 / 6 »), else a public
  camera nobody has seen on site (no `vm` month, no on-site bit `os`) is « toujours là ? »; a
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
  (asked again quietly), each column's scroll, the focus on the link used (the pin, for a camera
  chosen in a grouped pin's list, once the plan is drawn), the plan's commune, the filter, the leaderboard's pages; a dialog closed too. In the page's memory only, under a
  mark on the history's step (its scroll noted again only once it is put back), forgotten when the account changes; opened anew, a page starts anew.
- The API failing on GET /api/me (not a 401) is not a session gone: the page says « Votre compte
  ne s'ouvre pas… », « réessayer » asks who is signed in again. Contributions closed (GET
  /api/config), the site has no account at all: the address opens the map.
- The top bar over the account's pages and a profile (`go/compte/bar.css`): the account's key
  marked; « filtres » and « ? », which act on the map, not there (the boards').
- « + ajouter une caméra » (wide only, as on the board): the map, then its own « ＋ Ajouter ».
- Bench: `web/bench/smoke-compte.mjs` (Chromium wide, WebKit phone; API simulated): the
  inventory and its filter, no geolocation call before the tap, the rows from the CI tiles,
  no request from the tap on carrying the position; the plan's buttons over the ground at twelve
  angles, by what a finger meets and by what is painted. Playwright's WebKit draws the tilted
  plan without its perspective in a screenshot (software painting); its layout and its hits have
  it, and so has an iPhone's Safari: judge the plan's look in Chromium or on an iPhone.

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
  that it has a profile. Links are underlined, told from a signature by more than their colour.
- A public profile (`src/go/profil/`, route `profil`, `?profil=<pseudonyme>`, page host; hooks
  `data-go="profil.*"`): GET /api/profile; the account page's layout and rules (compte.css):
  « profil public · depuis <mois> », the pseudonym drawn big, its rank this month, its points in all,
  cameras, towns; « ses badges » (earned only); « ses villes » (each town's coat of arms,
  go/data.ts `blason`, in its frame, the town's initial in the empty shield until its image arrives, or without one; its count; a link to its
  commune); her communes on the account's plan, a sign saying how many of her cameras each has,
  never where; « ses caméras » (the account's inventory and filter). A private, unknown or closed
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
  unknown (offline, the API down: the screens behave as before accounts, a send waits in the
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
| « à faire tout près »'s ⓘ: « … ou une caméra presque vide. Positions et distances d'exemple. » | the first sentence only | the second is the board's note on its sample data, false on real rows |
| « à faire tout près » always filled | « me localiser » (a `.bk`) and a line until a position is known; refused, lost or outside the map's view: a line | privacy (no prompt at mount; the position never leaves the device); the rows come from the map's loaded tiles only |
| « à faire tout près »: how near, how empty | 500 m, five rows, « presque vide » = at most 2 of 6 lines | not drawn (the boards' rows are 120 and 260 m, 1 / 6): the page's constants (go/compte/lists.ts) |
| ⓘ's box 330 px wide from the ⓘ | the box spans the card under its title | the board's box would leave the right column (and the phone's screen) |
| The rows of « à faire tout près » are live | the build's tiles: a camera added since the build is not offered, one removed since is left out (`ctx.live`) | data: the tiles are the build's |
| The tier and the badges carry aria-labels (« Niveau <palier>, <n> points… », « <famille>, niveau <n> : voir la progression ») | the links' names are their shown words with hidden ones around (« <famille>, niveau <n> : voir la progression »; the tier's words then « . Voir mes droits ») | WCAG 2.5.3 (a name holds the words shown) |
| No line for a return from OpenStreetMap | the line above « Mon bilan » (role status; a refusal role alert, « ! ») | data: the OSM sign-in's outcomes (OSM lot 1) |
| A badge: « caméras ajoutées » | « caméras ajoutées, sans celles en attente » while some wait | data: « 1 / 10 » beside « créées · 42 » in « mes caméras », the 41 others waiting |
| Four figures, the rank first | three for an account out of the leaderboard | data: the API's rank is then « as if listed », a listed account's own number |
| « badges · 3 sur 7 » alone | « tous les niveaux → » at its right | the badges' table (G-Badges) has no other way in |
| « mes droits »: « Méduse Sage · 14 sept. · attend… » | what changed before the day (« forme · 14 sept. ») | data: one camera has several pending rows a day, alike without it |
| « mes caméras »: four columns, the names' letters spaced | as many columns of 76 px as hold (three under 375 px), the letters not spaced | data: « Pointilleuse », « Observatrice » touched each other |
| No waiting nor failure state | « Chargement de votre compte »; unreachable: « Votre compte ne s'ouvre pas pour l'instant… » and « réessayer » | the page's own states |
| The top tier (vigie) not drawn | the bar full, « le palier le plus haut : tous les droits » | data: a state the board does not show |
| A pending row waits for a confirmation only | the team's decision (a deletion signal) and a contest said too | data: the API's `waits` (confirmation, contest, team) |
| Each column fixed at the board's 900 px (overflow hidden) | each column scrolls | real lists are longer than the board's |
| The level III sparkles are drawn for the diamond only (fact-checker) | the same four sparkles at the box's corners for every family | no board draws another family at III |
| The commune's plan: each camera its numbered pin | the pins that would cover one another are one, with their number, a button that lists them; a pin apart is a link named by its camera | a real commune's cameras stand in the same streets (17 in one centre): covered, they are neither seen nor reached (44 px on a phone) |
| The commune's plan on a phone: its three controls on one line | « ouvrir sur la carte → » on a second line under « tourne seule » | both at 44 px do not hold in 358 px |
| The commune's plan: seven neighbours, each named | the names that hold inside their commune, clear of the others and of the pins, each whole or hidden while the plan's edge, a button or a pin cuts it in the turn; the ground cut on a circle | data: real communes are small and many (Besançon has 100 around it): their names wrote over one another and over hers |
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
| G-Classement: the area a link with « ▾ » | a native select under the same box, 16 px on a phone | WCAG 4.1.2; an iPhone zooms on a smaller field |
| G-Classement: « les N suivants → » leaves for a page | the next ten rows under the others | no address for a leaderboard's page (the router's parameters) |
| G-Profil: the cameras' numbered pins on the 3D commune | the account's plan without them: a sign with their number stands in the commune, « ouvrir sur la carte → » under it | privacy: a profile lists communes, not places (DECISIONS 2026-12-21; `/api/profile` carries no point) |
| G-Profil: a town's link named « <ville> : N caméras » | « <ville> N caméras » (the shown words, « caméras » hidden) | WCAG 2.5.3 (axe label-content-name-mismatch) |
| G-Profil on a phone: no « ses villes » | kept, after « ses badges » | the wide board has it; the same page |
| G-Badges: a sheet of reference, no way out | ✕ at the title's right | the table opens from the account and comes back to it |
| G-Badges: nothing between the title and the table | « ce qui est en attente ne compte pas encore » while some waits | as the badge's dialog |
| G-Badges: no board between 390 and 1440 px | the columns closer, under 900 px the bar over its count | at 768 px the last column left the screen |
| G-Profil: « les N autres → » | the 100 newest, « les N plus récentes, sur M » | as the account's inventory |
