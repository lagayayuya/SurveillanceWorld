# Welcome, loading and the launch

The welcome panel, the points at send, loading, legal pages, the launch lot.

## In force

### The welcome and « Chargement » of Surveillance Go (2026-12-18)

- The welcome is the `accueil` route (`?accueil`) in the shell's modal host (`src/go/accueil/`):
  shown once per device (`lacarte.welcome`), not over a return from OpenStreetMap; its search
  goes to `?q=`, « autour de moi » to the shell's locate, « + ajouter une caméra » to the add,
  « créer un compte » to `?compte=connexion`, « kesako ? » to `?projet`. It replaces 1.9's
  panel, its poppers and its credit.
- « Chargement »: one component (index.html's template, `public/carte-chargement.js`,
  `go/chargement/chargement.css`): the first load and the account's sheet, as 1.9 and 1.10
  say of its timing.
- « le projet » is the `projet` route (`?projet`, the bar's « (?) », the welcome's « kesako ? ») in
  the shell's page host (`src/go/projet/`): the boards' texts as written (`go.projet.*`, their
  underlined words between brackets, `go/projet/text.ts`), the points of an add and of a detail
  from the game's rules, the contact link the build's address (the bare word without one). On a
  phone sections 02–04 and the three questions fold, each title a button with `aria-expanded`
  (its whole 56 px row the target), section 01 open. « Le code public → » and « licence ODbL »
  open « Sources et licences »; the three others their legal page.
- The legal pages are the `legal` route (`?page=<slug>`) in the shell's page host
  (`src/go/pages/legal.ts`): no board, « le projet »'s vocabulary (breadcrumb, title, the four
  pages' links, each section a frame). Their texts and conditions stay `legal/pages.ts`'s;
  `legal/index.ts` keeps the links other screens use and sends every `?page=` link to the router.
  « Sources et licences » ends with the coats of arms: five fixed sentences, then one row per
  file (« {file} — {licence} ↗ — page Commons ↗ — image modifiée »), read on demand from
  `/data/blasons/attributions.json`, a hundred at a time (« afficher la suite »).

### 1.9 The welcome and the points at send (lot of 2026-10-11)

- **Welcome panel** (board 28a of « Accueil Surveillance World »; the author's request of
  2026-10-11, point 9; `welcome.ts`, `cannon.ts`, `theme/punk/welcome.css`,
  `cannon.css`): punk only, on a first visit, a ticket over the map, 28a's dark one in dark
  and the same on the paper in light (the `--welcome-*` tokens, 2026-10-15) (« SURVEILLANCE »
  and WORLD's cut-out letters, « The most magical place on Earth » (2026-10-15), the pitch
  « Tu aimes être surveillé en permanence ? … rejoins l'aventure <3 »,
  « Découvrir », « Participer », « Garanties » as labels (« Questions fréquentes » not shown
  since 2026-10-14, its texts kept in `welcome.ts`), « Voir la carte → » at its foot, always
  in view: on a phone the rest scrolls above it; right of it, on its line, « imaginé par
  lagayayuya » in the muted typewriter and under it the contact address as a `mailto:` link
  (the deploy's `VITE_CONTACT_EMAIL`, never in the repository; a build without one shows the
  credit alone), underlined, 24 px high at least; where the line does not hold (a phone)
  both go under the button, from its left (2026-10-17; above the legal links since
  2026-10-15). Its content is there from the first frame (no entrance animation); two party poppers
  behind its top corners pop and throw confetti for about 2 s (a decoration that blocks
  nothing, none but the still cones under reduced motion). A dialog: named « Bienvenue sur
  Surveillance World », the focus inside, the page behind inert; closed by ×, Escape, a tap
  outside it or « Voir la carte », the focus then on the ticket's « ? », still as its
  neighbours (28a's pulse removed, 2026-10-14). The « ? » is the third of 25a's squares
  under the ticket's link (after the mode's and the account's): it opens the panel again,
  without poppers. The visit is kept on the device under `lacarte.welcome` (« 1 », nothing
  else; storage refused, the panel shows at each visit); not shown over a return from
  OpenStreetMap (`?osm=`) or the account's own address (`?compte=`). The texts are 28a's,
  each sentence checked against the product (§3, « Welcome (28a) »). Checked by
  `bench/smoke-welcome.mjs` (WebKit and Chromium; the benches' pages are returning visits,
  `bench/ui.mjs` returning).
- **Points at send** (board 8a « Envoyer et marquer des points »; the author's request of
  2026-10-11, point 11; `participate/score.ts`, its hooks in `modify.ts` and
  `participate/index.ts` done, `theme/punk/score.css`): punk only, at « Envoyer N
  modifications », the add's « Envoyer », « Toujours là ? »'s answers (« Elle est là »,
  « Je ne la trouve pas », the gone camera's two). The sheet slides down out of the way
  (400 ms; the camera sheet of « Toujours là ? » closes); « Modifier » turns the field the
  send gives on the map from the camera's direction to the one sent (700 ms on 8a's spring,
  its yellow bearing tag beside it; none when the direction is unchanged or was unknown) and
  frames the camera above the tickets; the floating buttons step aside meanwhile (as they
  do for an open sheet). A ticket per piece sent falls (on a wide screen in the column of
  the sheet that slid away; a stack higher than the screen gathers its added infos on one
  ticket, « Fiche · 5 infos ajoutées »; lot of 2026-10-12; on a phone the column, its
  stack and its total centred, a margin on each side, every ticket on the screen with its
  tilt: 2026-10-13, « 8a on a phone… », `score.css`) and lands on the one
  before (« Direction », « Correction · 180° → 299° nord-ouest »; « Hauteur », « Info
  ajoutée · ~4 m »; …), its points on its stub, raised above the part the next ticket
  covers (8a's 14 px overlap and up to 30 px more at its left with the tilts: 22 px of
  padding under the number, on every screen; 2026-10-13), its paper in its category's colour
  (the leaderboard's: tokens.css --k-*, from its first frame, told by the phone,
  `profile/award.ts`, the server's answer having the last word; lot of 2026-10-12), then the total « +N pts » and « en attente de revue », the
  cannon (`cannon.ts`; beside the total, clear of « PTS »; on a phone, where the total is
  centred, drawn at 0.65, its mouth up to 10 px from the screen's edge, its body partly
  beyond it with a four-digit total at 375 px; `score.ts` placeCannon) swings in, shakes, has its string pulled and bursts, « Voir le
  classement → » (the account's leaderboard) comes last: 8a's times from the sheet gone.
  The numbers are only those of `GET /api/me/points` (the leaderboard's own function, asked
  once the pieces have left the phone); the category it gives replaces the phone's where
  they differ, the ticket's colour and the first word of its line, the leaderboard legend's
  (`profile/categories.ts`: board.count.one.*, « Bonus caméra complète »); the total's unit
  and « en attente de revue » are the leaderboard's (board.pending.*); an add's bonus is a
  ticket of its own (« Tout y est »). A piece that earns nothing has no ticket (the launch
  lot, the author's request of 2026-10-13, point 1: « Je ne vois pas » kept for the
  statistics, a piece the server's answer gives nothing, sent again within its month); a
  send that earns nothing at all has no tickets, total, cannon nor « Voir le classement »,
  only « Envoyé · en attente de revue » (`score.sent`) in the scene's status line
  (`score.ts` hush); a « Toujours là ? » that earns nothing (from afar, « Je ne sais pas »)
  has no scene at all: the sheet stays and says « Envoyé · en attente de revue » in its
  role=status line (`participate/index.ts` done; offline the queued wording). Offline,
  the route failing, or no answer within 2 s of the request (`POINTS_TIMEOUT_MS`; the pieces' own sending, before it, is not bounded), no number at all
  (offline: the queued wording in the badge's place, no
  total, no « Voir le classement »); a send the server refuses loses its points with its
  status (`modify-refused`). Nothing blocks: the scene lets every touch through, and a touch
  on the map, a move of the map or Escape puts it away (the editor closes, its field and
  tag with it). Under reduced motion all of it at once, straight, no cannon. The field
  turned shows the send's direction before any review, only while the tickets are shown,
  under « en attente de revue » (the author's request; its DECISIONS line is proposed with
  this lot). The paper ball of 8a's earlier export was never built. Checked by
  `bench/smoke-score.mjs` (the states' servers; `bench/score-kit.mjs` answers the points
  route until the API serves it; at 375 and 390 px, WebKit and Chromium, every ticket and
  the total within 16 px of both edges and centred, no stub's number under the next
  ticket, the cannon clear of « PTS » and half on the screen); `bench/shots-fete.mjs`
  makes the stop point's captures (`--only centred`: the phone's). The screen turned or the
  window resized while the tickets are shown (lot V, the author's « étiquettes décentrées
  après l'ajout d'une caméra… parfois un bouton sort de l'écran »): on a wide screen the
  column stays where the sheet stood, anchored to the right edge as the sheets are
  (`score.ts` columnOf: it was a left offset measured once, the sheet hidden since, and the
  tickets and « Voir le classement » went off the screen once it turned); narrowed to a
  phone's layout it is centred; a stack now higher than the screen gathers its added infos
  then, and the cannon is placed again. Checked by `bench/smoke-formats-add.mjs` (« ＋
  Ajouter » chained on the formats of `bench/smoke-formats.mjs`, the scene watched, cut
  short by Escape or a touch, the operator's search typed, the direction aimed, the screen
  turned; the column, every landed ticket and every button on the visible screen, the page
  neither scrolled nor zoomed, nothing left once put away, the floating controls apart).
  Open: on a phone held sideways 375 px high or less, an add's stack does not fit even
  gathered (its first ticket 5 to 60 px above the screen; said, not failed, by that bench).

### 1.10 The launch lot (2026-10-13)

The lot's contract (the author's request of 2026-10-13; its `DECISIONS.md` lines come with
the lot's merge).

- **What the site says of itself** (`config.ts` loadConfig, parseConfig): `GET
  /api/config`, asked once as the page starts, beside the session, answered before the
  account square, the welcome and the participation are built: `contributions` open or
  not, `publish` offered or not, `publisher` (the publisher's identity, shown when set).
  Offline, a failure, a malformed answer or more than 2.5 s: contributions open, no
  publishing, no publisher (the API's own 403 stays the guard). A change of the server's
  setting is followed at the next page load, without a rebuild. `?debug=1` shows what the
  page read (« site »).
- **Contributions closed** (`contributions: false`; point 4; `main.ts`, `welcome.ts`
  Welcome): absent, not greyed: the account square, « Compte », the OSM sign-in, the
  account's screen and its leaderboard, « ＋ Ajouter », « Modifier », « Toujours là ? »,
  « Vos contributions », the proposals (the others' pending ones too: they are
  contributions under review) and their tape, the send counter, 8a; `?osm=`, `?osm_why=`
  and `?compte=` are removed from the address unread (no sheet opens, no welcome over
  them). The welcome loses « Participer » and the two questions that speak of accounts
  (« Comment agrandir la collection ? », « Et mes données à moi ? »): four questions (none
  shown since 2026-10-14); and
  the pitch's « et rejoins l'aventure » (`welcome.pitch.closed`) and the promise
  « Contributions vérifiées » (2026-10-13; its title, which invites no one since 2026-10-15,
  stays). What
  stays: the map, the filters, the ticket's sun / moon and « ? » squares, every sheet,
  the camera sheet as a visitor's with « Corriger sur OpenStreetMap ↗ », the welcome, the
  legal pages without their account parts, the contact address (in the legal pages).
  /revue is untouched (its own sign-in). Open, everything is as before the lot.
- **Publishing offered or hidden** (point 5; since 2026-10-16 `profile/sync.ts`
  syncSection, the OSM synchronisation, 1.7): not offered (GET /api/config `sync: false`, or
  GET /api/osm/sync `offered: false`), the account's screen has no « Publier sur
  OpenStreetMap » section at all; its code stays. The public site does not offer it at the
  launch: it signs in on OSM's live server and writes to the test server
  (`OSM_WRITE_SERVER=dev`) until /revue switches writing to the live server (2026-10-14,
  superseding 2026-10-13's opening; `smoke-launch` checks that neither Compte nor the privacy
  page and the terms speak of it then).
- **Legal pages** (point 6; `legal/index.ts` openLegal, `legal/pages.ts`,
  `theme/punk/legal.css`): « Mentions légales », « Confidentialité et traceurs »,
  « Conditions d'utilisation et de contribution », « Sources et licences », each at its
  own address (`/?page=mentions-legales`, `confidentialite`, `conditions`, `sources`),
  indexable text, no board: the welcome panel's ticket as ported, dark or light with the
  mode (its backdrop, torn
  paper, ×, foot and « Voir la carte → »), the welcome's labels for the section headings,
  its typewriter for the text. A dialog named by its title, over the map or over what
  opened it (the welcome panel, a sheet), everything behind inert; the four pages linked
  under the title (« Pages légales », the current one `aria-current`), one replacing the
  other; closed by ×, Escape, a tap outside or « Voir la carte », the focus back on the
  link that opened it (else the « ? »); the page's title in the tab while open, `?page=`
  in the address while open and removed on close. An address with `?page=` opens it at
  start, in place of a first visit's welcome. The texts are `fr.json`'s (`legal.*`), as
  data in `pages.ts`: the parts that speak of accounts only while contributions are open
  (closed, the privacy page says the device keeps display settings only); the sections
  that name the publisher only when `/api/config` gives `publisher` (a text node, nothing
  in its place otherwise); the parts on publishing to OSM only while it is offered and
  contributions are open (`pages.ts` holds); the contact address only from
  `VITE_CONTACT_EMAIL` (a `mailto:` link). Since the return on Temps 1 (2026-10-13):
  « Confidentialité » gives its legal bases, the terms accepted at sign-up for the
  accounts and contributions (RGPD 6.1 b, while contributions are open) and a legitimate
  interest, informing the public about video surveillance, for the cameras and the
  OpenStreetMap data, with the right to object through the contact (6.1 f, always); says
  that sign-in and, when one publishes, the publications go through OpenStreetMap (OSM
  Foundation, United Kingdom, an adequacy the European Commission recognises) and that
  nothing else leaves the European Union; that « Télécharger mes données » only signals
  the technical secrets (hashes, tokens); and « la position, les réponses et le mois »
  (the map's dating). « Conditions » has « Publier sur OpenStreetMap » (publishing one's
  on-site surveys under one's own OSM account, each change reviewed, nothing in
  Surveillance World's name; public for good in OSM's history) while publishing is
  offered. « Sources et licences » names the basemap's sources and licences, read from
  Protomaps' own files: « construit avec Protomaps » from OpenStreetMap and Natural Earth
  (public domain), ESA WorldCover's land cover at small scales with its CC BY 4.0
  attribution verbatim, the style's CC0, its icons' MIT (Tangram Icons), Noto Sans's OFL,
  and MapLibre GL JS, PMTiles and Protomaps' styles under BSD-3 (`legal.test.ts`). cnil.fr and
  openstreetmap.org/copyright in a new window, said. Linked from: the welcome panel, after
  its labels, above « Voir la carte »; the foot of « Compte » (28a and 25a's stamp);
  the foot of the account's screen, after « Supprimer mon compte »; the pseudonym screen
  (below). A plain click or tap opens the page in place; a new tab or window follows the
  address. Checked by `bench/smoke-launch.mjs`; captures by `bench/shots-legal.mjs`.
- **Accepting the conditions** (point 6; `account/index.ts` signupForm): the pseudonym
  screen says « En validant, vous acceptez les conditions d'utilisation et de
  contribution. » between the field's rule and « Valider → », which it describes; its link
  opens « Conditions » over the sheet, the pseudonym typed kept. The link stays inline in
  its sentence on a phone (WCAG 2.5.8's exception for a link in a sentence).
- **« Télécharger mes données »** (point 6; `profile/leaderboard.ts` exportLink,
  `profile/api.ts` exportData): on the account's screen between « Changer le mot de passe »
  (or the OSM links) and « Se déconnecter », a link as the others: `GET /api/me/export`
  fetched as bytes, then saved by the browser as `surveillance-world-mes-donnees.json` (the
  API's name); the link off while it is fetched. A session gone (401): « Votre session a
  pris fin : reconnectez-vous pour télécharger vos données. »; anything else:
  « Téléchargement impossible pour l'instant (hors ligne ?) : réessayez plus tard. »; both
  under the link (role status), nothing saved. Checked by `bench/smoke-profile.mjs`;
  « Supprimer mon compte » end to end on the real API for both kinds of account by
  `bench/smoke-delete.mjs`; the button against the real API, both kinds of account, by
  `bench/smoke-export.mjs`.

### 1.11 The return on the launch's Temps 1 (2026-10-13)

The author's return on the launch lot; its `DECISIONS.md` lines are dated 2026-10-13. Each
point is written where it applies:

- the small dome's tilt in the punk editor (1.6, 1.8;
  `modify-dome-tilt`);
- the possible field while placing, the aimed field after (1.6; `modify-possible-field`);
- 8a centred on a phone, its cannon smaller, each stub's number above the next ticket
  (1.9; `score-phone-centred`);
- the filmed streets wider past z17, where they lie on a field of their own level (1.3; `map-street-wide`);
- the basemap's roads above the fields from z15, its paths from z16 (1.3, 2026-10-15; `map-roads-lifted`);
- the basemap's water over the fields from z15, see through, with a shore line (1.3, 2026-10-15; `map-water-over`);
- a pending proposal dated by its month (1.6; the `prop-*` and
  `add-pending-*` rows);
- the legal pages' legal bases, transfer, export sentence, « Publier sur OpenStreetMap »
  and Sources' licences (1.10; `legal-privacy`, `legal-terms`, `legal-publish`,
  `legal-sources`);
- the closed welcome without « et rejoins l'aventure » (1.10; `closed-welcome`);
- publishing in one's own name offered on the public site once /revue switches writing to
  OSM's live server (1.7, 1.10; `board-sync-not-offered`).

## Deviations from the mockup (« Écarts à la maquette »)

### Welcome (V-Accueil)

Boards V-Accueil (1440 × 900) and V-Accueil-tel (390 × 844), light and dark, ported as drawn
(`src/go/accueil/`).

| Mockup | Code | Reason |
|---|---|---|
| The count « 76 987 » | the cameras' count of the build's tables (`go/data.ts`), « non lu » without them | sample data on the boards is never text (the common brief) |
| On a phone, the field's placeholder centred on two lines, about 14 px | one line at 16 px, cut with an ellipsis | phone inputs at 16 px at least (no zoom on focus); an input's placeholder cannot wrap |
| The old welcome's credit line | none | the boards draw no credit; no person's name in the product |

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
| « La France »: a map of the departments coloured by count | the map's five ramp swatches (the kit's `.sw`) | no department outlines nor counts are served to the page; sample data on the boards is never drawn as data |
| « 21 % » over the gauge; « 6 m · 12 m · 56 m » beside the ranges | the gauge and the ranges without figures, as pictograms | no national share of filmed streets nor a camera's ranges are served to the page; figures never hard-coded |
| « +100 » for an add (dark board) | « +20 », an empty line's points from the game's rules (`rules.json`), as the light board; the detail's « +5 » a surveyed line's | figures from the rules, never written in the catalogue |
| « Le code public → », « licence ODbL » | links to « Sources et licences » (`?page=sources`), which names the code's and the data's licences | the code's public address names a person's account; the → of the board is an inside destination |
| « mail » always a link | a link to the build's contact address, the bare word in a build without one | the address comes from the deploy (`VITE_CONTACT_EMAIL`), never the repository |

### The launch lot (2026-10-13)

No board draws the legal pages, their links, « Télécharger mes données » nor contributions
closed: each is built from the boards' own vocabulary as ported (1.10).

| Mockup | Code | Reason |
|---|---|---|
| No legal pages (« écran absent de la maquette ») | the welcome panel's dark ticket as ported (28a: its backdrop, torn paper, ×, foot and « Voir la carte → »), its labels as the section headings (pink and yellow in turn), its typewriter for the text on a 64-character measure, the title in Archivo 900 at 62 % in capitals with the light blue shadow; the four pages' links the typewriter's words wavy-underlined in pink, the page shown on 28a's yellow; the same in light and dark, as the welcome | écran absent de la maquette: the launch lot's contract (four pages over the map, « like the welcome », linkable and indexable), built from 28a's own vocabulary (CLAUDE.md: the mockup's vocabulary before a new component); the links 44 px under a finger (CLAUDE.md, what is touched) |
| 28a (« Compte ») and 25a's stamp: nothing under « Me contacter » or the OSM line | the four legal pages' links on one wrapped line at the foot, the sheet's own links (32 px with a mouse, 44 px under a finger) | the launch lot's contract (the pages linked from « Compte »); CLAUDE.md (44 px for what is touched) |
| 26a's foot: « Se déconnecter », « Supprimer mon compte » | « Télécharger mes données » before « Se déconnecter », a link as the foot's others; the four legal pages' links after « Supprimer mon compte », as in « Compte » | the launch lot's contract, point 6 (the person's data as a file from the account's screen, which the privacy page names; the pages linked from it) |
| 28a's welcome: the questions, then « Voir la carte » | the four legal pages' links after the labels (the questions not shown, 2026-10-14), under a dashed rule, as on the pages themselves | the launch lot's contract (the pages linked from the welcome) |
| The pseudonym screen (no board; 25a's form) | « En validant, vous acceptez les conditions d'utilisation et de contribution. » in the form's hint style between the rule and « Valider → », its link inline in the sentence on a phone too (not a 44 px box) | the launch lot's contract (accepting the conditions at sign-up); WCAG 2.5.8's exception for a link in a sentence (a box of its own broke the sentence on a 390 px phone) |
| 25a's three squares; 28a's pitch, « Participer », « Contributions vérifiées » | contributions closed: the sun / moon and « ? » squares only; the welcome's pitch without « et rejoins l'aventure », without « Participer » and « Contributions vérifiées » (2026-10-13: the invitation and the promise too); the camera sheet without « Modifier » nor « Toujours là ? » — absent, nothing greyed in their place | the launch lot's contract (contributions closed: « absent — not greyed ») |
