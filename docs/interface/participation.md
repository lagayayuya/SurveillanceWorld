# Participation and /revue

Journeys (« Toujours là ? », add, « Modifier »), the send queue and the review screen.

## In force

### 1.6 Journeys

- « Toujours là ? »: three answers, « Je ne la trouve pas » confirmed in two steps
  (2026-09-29); punk, on a camera verified gone, two: « Elle n'est plus là (je confirme) »
  and « Elle est toujours là » (2026-10-08, « Punk, until further notice… »).
- « Modifier » and the punk « ＋ Ajouter », one component (2026-10-08): a sheet whose
  lines — the shape (five tiles, « Multi-boules » last, then its « Nombre de boules »: « Je
  ne sais pas », 2 to 6, 2026-10-23), the direction (« Je ne sais pas », or a crosshair posed
  on the map from where the send puts the camera), the height (every shape but the big
  ball), the tilt (a tube or a small dome, on the line under it: 2026-10-13, « The tilt is
  asked for a tube and a small dome… », rules/questions.yaml tilt.kinds, questions@5), who
  films — show their choices
  under them (2026-10-08, « The add / « Modifier » sheet shows each line's choices under
  it… »: all of them in an add; in « Modifier » what the camera assumes, the others
  unfold on a tap); « Je ne sais pas » first on every line, checked when nothing else is
  (2026-10-09: an add sends it, the absence of information; « Modifier » sends nothing for
  it and shows the camera's own value pressed); the position ticket opens the map; the
  sheet is the summary. The
  position is always free (no magnet), its field computed once the pin stops when its
  direction is known (the lot of 2026-10-12, `modify-field-under`); until then, the pin
  being placed or no direction chosen, only its possible field, thin and dotted over a very
  light fill (2026-10-13, « While a camera is placed and no direction is chosen… »,
  `modify-possible-field`); an add starts
  there and lists the cameras within 5 m. « Modifier »'s changed pieces leave in one send
  (one batch, idempotent, in the queue), the review decides it whole and its author
  withdraws it whole; a validated send wins over the OSM version it saw and is a conflict
  when the node changes since (2026-10-05, « Corriger »). The add and its answers leave in
  one queue transaction, « je ne sais pas » included.
- Proposals (moves, « introuvable », adds) for every account: a dot, then a badge and a pale
  pictogram; « Je confirme » / « Ce n'est pas ça »; « Valider » / « Rejeter » in two steps for
  the review account (2026-09-29); « Retirer » (2026-10-02); a pending add's field from its
  answers (2026-10-05), in punk outlined and its answers listed on its sheet (2026-10-08).
  A pending proposal is dated by its month: `GET /api/proposals` gives
  the public its month, never its day (2026-10-13, « The public API dates a pending
  proposal by its month… », refining 2026-09-30); the reviewers' routes and the person's
  own « Vos contributions » keep the day.
- The send queue (IndexedDB, resent on reconnect) and its counter (2026-09-29); « sur place »
  from « Me localiser »'s last fix only (2026-10-02). A send answered 401 (no session) is
  never dropped: the queue keeps it and sends nothing more until a login; punk's counter
  says « Reconnectez-vous pour envoyer N contributions » and leads to the login
  (`queue-relogin`; lot « comptes », 1.7).
- « Vos contributions »: what is stored and what never is, every contribution with its
  status, « Retirer » (2026-09-29, 2026-10-02). Punk, the OSM synchronisation offered
  (2026-10-16): under a contribution that went or may still go to OSM, a line of its own
  « OSM : partira après relecture », « OSM : publiée · changeset n° N ↗ »… (1.7's words),
  matched by uuid in GET /api/osm/sync's history, asked when « Vos contributions » opens
  (never when a sheet opens) and kept for the page; one sent since, from its send's answer
  (`osm: "will_publish"`): « partira après relecture » (`mine-sync`).
- `/revue`, reviewers and administrators only, by its own entry (POST /api/review/session;
  anyone else reads its sign-in): the suivi since 2026-12-18 (« Suivi: the page » below,
  boards V-Suivi-*). The old views (« File », a camera, « Statistiques », « Retraits »,
  « Comptes », « Réglages », « Journal »; lots 1, 2 and 4 of 2026-10-16) left with it.
- The site's counters (`hit.ts`): the map page sends POST /api/hit
  {"event":"map"} once it is shown (at once, at its first visibilitychange to visible, after
  a prerender's activation; never for a page never shown), the punk welcome
  {"event":"welcome"} each time it shows; nothing under navigator.webdriver, no cookie
  (credentials omitted), nothing stored on the device, fire and forget.
- « Me localiser »: off, « Localisation… » (from the tap to the first position, `aria-busy`; a tap cancels), « Suivi », « Recentrer », « Position indisponible » (2026-10-02), « Pas de position : réessayez » (no position 15 s after permission, 4 s, then off). The first position known moves the map in a 400 ms ease (a jump when it is out of view or under reduced motion), a coarse one first then the precise one; later positions move it only beyond max(5 m, half the accuracy radius) (lot M, 2026-10-17). Any gesture on the map (a drag, a pinch, the wheel, the keyboard, the zoom buttons, a tap) leaves « Suivi » for « Recentrer »: no position moves the map after it (lot U, 2026-10-18; `locate.ts` movestart and wheel).
- Punk, signed in (lot « comptes », board 26a; 2026-10-10: the account's screen is the
  leaderboard and only it — 25b's profile is not shipped, one's contributions stay in each
  camera's « Vos contributions » with « Retirer »): the account square opens in place of the
  camera sheet the pseudonym cut out, « Compte · depuis <mois> », this month or « Depuis le
  début », Total or one sort with its colour, the podium rising (none under reduced motion),
  « Vous · Ne » with its detail and its points awaiting review, ranks, pseudonyms and points
  only, « Apparaître dans le classement des autres » (off by default), the scale the API
  reads from rules/leaderboard.yaml, « Changer le mot de passe » (the current one and a new
  one of 12 characters at least), « Se déconnecter », « Supprimer mon compte » with the
  password. `src/profile/leaderboard.ts` openLeaderboard(ctx), called by the account square
  (`account/index.ts`). Lot U (2026-10-18): « Afficher mon pseudonyme sur les caméras que
  j'ai relevées » under the first switch, off by default, what it reveals said under it;
  « Mes caméras ↓ » before the scale unfolds the person's collection (its numbers, the
  stickers by kind, a little map drawn on the paper, 25b's cameras by commune and their
  journal, each contribution « en attente », « acceptée », « sur la carte », « publiée sur
  OSM » or « refusée »), GET /api/me/contributions asked when it unfolds; a tap on a camera
  opens its sheet in place of the screen, « ← Mes caméras » back: a button of the head's
  top row beside ↑ and ×, as high, the sticker and the title under it where every camera
  sheet has them (lot U2; `src/profile/cameras.ts` backLink, theme/punk/sheet.css
  `.has-return`).

### Surveillance Go: the lifecycle and the living layer (2026-12-17, migration 028)

The API's core; the map draws the living layer (map.md 1.7), the other screens come with the
new interface. The mode is the API's (rules/participation.yaml `validation: live`, read by
`lacarte.api.lifecycle.mode()`; `/api/config` and `/api/me` say it as `validation`, the
tiles' meta.json does not). The interface above still runs on it.

- Received (`POST /api/contributions`): an add or a change is `published` at once, its day
  and publication number written by the database (published_on, published_seq); a
  deletion signal stays `pending` for the team — « Je ne la trouve pas » (`verify`
  `not_found`) and the explicit request (`kind: "remove"`, stored as one with
  `payload.request: "remove"`); an opinion stays `pending`. New: `kind: "name"` (after a
  published change of one's own on the camera) and an add's `name`; both `live` only (422
  `live_only` otherwise). The tier's rights answer 403 `tier_rename`, `tier_move_other`
  (not one's own add), `tier_request_removal`, and `rename_needs_change`; the brake 429
  `brake` (an account under 7 days old, `site_thresholds.brake_per_day`, 50) or
  `daily_limit` (the team's, per account). `prior` keeps what a change replaced.
- Undone, never deleted: `POST /api/contributions/undo` and `/restore` {uuid: a
  contribution or a send}, its author, any time (« Rétablir » only what she undid). The
  team, under `/api/review/suivi/` (reviewers and administrators): `pending` {uuid,
  decision: publish | refuse} for the old queue's rows (with their send, or an add with
  its author's answers), `removal` {camera, decision: grant | refuse}, `undo` {uuids, why:
  team | account_sweep | alert}, `restore` {uuids}; journalled `publish`, `refuse`,
  `revert`, `restore`. Each undo and « Rétablir » is a line of `contribution_events`.
- The effective state (`lacarte.api.state`): the build's camera, or a published add, with
  every published change applied in publication order; six lines (position, shape, owner,
  height, direction, tilt) each `surveyed`, `assumed`, `empty` or `offered` (a kind with no
  direction or tilt to ask), « relevés » n/6. Its field is computed when a change is
  published, undone or restored (`live_fields`), never on read.
- Read by everyone, signed in or not, `no-store`: `GET /api/camera?camera=` (the state, the
  stored field when it differs from the tiles', the game's extras, the history; 404 unknown
  or hidden, 410 removed), `GET /api/camera/history?camera=`, `GET /api/live?bbox=`
  (bounded as /api/proposals: the added, moved, reshaped and removed cameras of a view,
  with who films in the tiles' code and their field). The history: each published, undone or accepted change with what it
  replaced, each undo and « Rétablir » (by the team or by its author), each refused
  deletion (« conservée »), the OSM fact last; days only; the author's pseudonym only when
  she signs, else anonymous, counted.
- Nothing published without review leaves for OSM (the selection keeps every row that was
  ever published) or for the build (db/export_contributions.sql reads accepted rows only).
- Old client: `/api/proposals` shows a published move or add (`s: "published"`), never an
  undone one; « Vos contributions » says « publiée », « annulée »; « Retirer » answers 409
  on a published row (« Annuler » replaces it).

### Suivi: the team page's API (2026-12-17, migration 030)

The API (`lacarte.api.suivi`), read by the page below, at /revue, behind the same
protection. Every route under `/api/review/suivi/`, a privileged
session (as /revue's). Days only, never a time of day; a test account's rows out of the
figures.

- Roles: a reviewer has the header, « à regarder » and the journal, with every gesture they
  offer; an administrator also « comptes » and « réglages » (403 `admin` otherwise); the
  whole sweep of an account, a role, blocking, deleting and the settings after the password
  again (403 `reauth`). `GET summary` says the role and its `tabs`.
- A change: a contribution that is no opinion, no « je ne sais pas » (unknown, not_visible,
  unsure), neither withdrawn nor refused; its day the server's (`received_on`; the phone's
  for the rows before 028).
- Header (`GET summary`): « à regarder » = the list's items, as requests (deletions, held
  names, the old queue) and alerts (bursts, disagreements, duplicates, published names);
  « changements depuis hier » = the changes of yesterday and today, and the share of them
  undone; « sur place » = the share of the changes of the last 30 days made on site;
  « comptes actifs » = the accounts with a change in the last 30 days, neither disabled nor
  test, and « arrivés aujourd'hui » those of them created today. Shares in whole percents,
  half up.
- « À regarder » (`GET watch`), one list in this order, each item typed (`type`, `group`,
  `day`, `camera` and its `label`: street, commune, kind; `account`; `facts`; `detail`;
  `dismiss` for an alert):
  - `burst` (« rafale »): an account younger than 7 days on the day it made more than
    `burst_per_day` changes still published or pending, the latest such day of the last 7;
    detail: changes by kind, on-site share, communes and streets with counts, how many
    another account already confirmed (a published « toujours là ? oui » or the same answer
    on or after its day; a move within 3 m, a direction within the confirmation's degrees),
    `published`;
  - `removal` (« suppression »): per camera, its pending deletion signals: people, on site,
    from afar, explicit requests;
  - `disagreement` (« désaccord »): a camera's line (or name) published at least
    `disagreement_changes` times with two values at least in the last 7 days: its values in
    order, the accounts, the first day, its rows;
  - `duplicate` (« doublon »): a published add closer than `duplicate_m` metres, where each
    was placed, to a tiles' camera or another published add, neither removed nor hidden: the
    distance, the adds' accounts, whether an add's author said it was another camera;
  - `name` (« nom retenu »): a camera's current name, published, or held (a `name` received
    undone while « noms » is on, a rename's or an add's: « the game » below), that
    `lacarte_jeu.names.maybe_person` flags;
  - `queue` (« ancienne file »): the old review's pending rows, one item per send (a
    « Modifier » batch, an add with its author's answers, else the row), its pieces;
    `publishable` false when it holds only « je ne sais pas ».
  « C'est normal » (`POST dismiss` {alert, subject, day}: the item's `dismiss`) hides an
  alert until a newer day: a new burst, a new disputed change, a newer add.
- Gestures (POST, each one transaction and journalled with the actor and the day):
  `removal` {camera, decision: grant | refuse} and `undo` / `restore` {uuids} (the
  lifecycle's); `queue` {uuid, decision: publish | refuse} (its « je ne sais pas » refused
  with it); `sweep` {account, day, keep_confirmed} (« tout annuler, sauf les n
  confirmées »: undone `account_sweep`; without a day, every change of the account:
  administrator); `settle` {camera, line, keep} (« trancher »: the line's other values of
  the 7 days undone); `merge` {keep, drop} (« fusionner »: the dropped add and every change
  published on it undone, its pending rows refused); `name` {uuid, decision: refuse | keep}
  (a held name kept — restored, its alert dismissed — or refused, `game.decide_held`;
  reversed, a kept one undone again, a refused one published; a published `name` undone; an
  add's own name replaced
  by a `name` of the team giving the camera its drawn name, since an add's payload never
  changes; kept: its alert dismissed); `limit` {account, per_day} (the account's own cap,
  429 `daily_limit` beyond it); `group` {key, action: undo | restore} (a journal group);
  `reverse` {seqs} (« défaire » a team gesture: what it changed put back, 409
  `not_reversible` for a role, a block, a deletion, a setting, or one reversed already).
  Role, blocking and deleting an account are /revue's routes (`/api/review/account/role`,
  `/state`, `/delete`: its contributions stay, signed « anonyme »).
- « Voir » (`GET map?account=&day=` or `?cameras=a,b`): the cameras at their effective
  position (an undone add where it was placed), with the changes asked about.
- Journal (`GET journal?filter=all|adds|changes|removals|team&days=7|30&before=`): newest
  first by whole days, at least 60 entries a page, `next` the day to ask `before` for, `left`
  the entries after it. The changes of one account, one day, one kind (add, change, seen,
  removal) and one commune are one `group` from 3 (« a ajouté 41 caméras »: its `statuses`,
  « tout défaire » / « tout rétablir » by its `key`), else one `change` each (its line,
  `prior` → `value`, an add's name, its street; « défaire » / « rétablir » by its uuid); the
  team's lines then (`team`: the actor, `you`, the action, how many, the account and camera
  when one, `undoable`, `reversed`; those written one per contribution together by day,
  actor and action).
- Comptes (`GET accounts?q=&scope=active|all&offset=`, `GET account?id=`): pseudonym, role,
  month, created today, changes, undone, on site, adds, modifications, verifications,
  points (the game's score, `game.score`: legacy and counted), whether « à regarder » holds it; the most changes first, 50 a page.
- Réglages (`GET`/`POST settings` {key, value}): contributions and sign-ups open, the morning
  e-mail (a stored switch: the server has no mail relay and its configuration is frozen, so
  nothing is sent; `GET digest` is what it would say, `quiet` when nothing waits), the
  thresholds within their bounds (422 `bounds`: burst and brake 1–1000, disagreement 2–50,
  duplicate 1–100 m), « noms » (`names_hold`, 0 or 1).

### Suivi: the page (2026-12-18, boards V-Suivi-*)

/revue is the suivi (`web/src/review/main.ts`, `web/src/go/suivi/`): Surveillance Go's
tokens (`data-ui="go"`), the boards' markup through the template engine, every string in
`fr.json` (`go.suivi.*`). Its sign-in (C-Connexion's vocabulary) opens only a reviewer's or an
administrator's session; a contributor signed in on the map is told so.

- The head: « Suivi », « équipe · vous êtes {role} · au jour près, jamais l'heure », the
  morning e-mail (an administrator's: what it would say, as a section under the tabs; it is
  never sent) and « se déconnecter »; four figures from `GET summary`; the tabs (a reviewer's
  two, an administrator's four; « registre » fifth in a build with the index).
- « à regarder » (`GET watch`): one row per item (rafale, suppression, désaccord, doublon,
  nom retenu, and « ancienne file » for what waits from before the suivi), its gestures in
  the row, its detail beside the list (on a phone under it): figures, rows, the gestures in
  words, « sur la carte → » for a small map of its cameras (`GET map`).
- journal (`GET journal`): filters, 7 or 30 days, a line per group, change or team gesture;
  « défaire », « tout défaire », « rétablir » where the API allows them; « les N autres → ».
- comptes (`GET accounts`, `GET account`): the active accounts (their count in the title),
  a search among every account (`scope=all`: one that never contributed is found), a sheet with its
  figures and gestures (its cameras on the map, role, limit or block, undo all, delete).
- réglages (`GET`/`POST settings`): the switches as oui/non, the thresholds as fields.
- After every gesture the lists and the head are read again; a gesture the API refuses is
  said in the status line under the tabs, in the catalogue's words; a destructive one asks
  the password again (403 `reauth`: the dialog, then the gesture once more).
- What left the page with the old /revue: statistics, withdrawals (hidden cameras), the CSV
  export and the camera view; their API routes stay. The old queue's waiting sends are
  « ancienne file » rows (accepter, refuser).
- The register's reports (`review/registre.ts`) stay as the fifth tab in a build with the
  index, in their punk skin inside their container (`.review-punk[data-ui="punk"]`,
  `review/review.css` restates the punk tokens it reads, light and dark).
- Bench: `web/bench/smoke-suivi.mjs` (the gate's step « suivi »), on the API run live.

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
  never a sighting —, moving another's camera 300, a deletion request 1000.
- Names: drawn from the camera's id and its build kind (an add, an unknown kind: its first
  surveyed shape; never renamed by a correction) and the draw an add kept (`name_draw`);
  a written name is checked (422 `name_link`, `name_number`, `name_too_short`,
  `name_too_long`, `name_characters`). One that may be a person's waits for the team while
  the « noms » switch is on (`site_thresholds.names_hold`, 1): a `name` row received
  undone, why `alert`, by no one, `payload.held`, no event, 0 points, in no history; a
  rename answers `{status: "held"}` (a resend: `held`, `refused` or its status), an add is
  published with its drawn name and `name_held: true`, the name held beside it (its add as
  target). The team keeps it (restored: the camera bears it) or refuses it (an undo event
  of the team's), from the team page. Switch off, published with `payload.name_alert`.
- `POST /api/contributions` in `live` mode adds `game`: points, lines, rarity, pending,
  counts_on, the camera's name and « relevés », the account's counted and pending points.
  `GET /api/camera` adds rarity, commune, the points each line would earn the caller, her
  rights, and her pending points on it (`pending_points`, with the undo).
- `GET /api/me/dashboard` (signed in): points (total, month, legacy, pending), ranks (this
  month, all time; as if listed when she is not), tier, badges (7 families, counted rows
  only), her cameras (`which=all|created|modified`, paged) and communes, pending rows with
  their day. `GET /api/profile?pseudonym=`: the same without pending, legacy or
  `which`, only for a public account (404 `unknown_profile` otherwise, the same as an unknown
  one). `GET /api/classement?period=month|all&area=` (a département, a commune or an
  arrondissement code): public accounts that chose it, the caller's own row aside. Days only.
- Game tables: `lacarte-jeu tables` writes `tables.json`, `cameras.json` (each camera's
  unit) and `units.wkb` (outlines, to place an add) in the build's `jeu/`; deploy copies
  them into the API release's `jeu/`, read when the served build is theirs.
- Static game files (`web/src/go/data.ts`, each asked once with `?v=<build id>`, null when
  missing): `/data/jeu/` serves `tables.json` and `places/<dép>.json` (the panels' figures)
  only, never `cameras.json` nor `units.wkb` (deploy refuses a site holding them);
  `/data/blasons/` serves `index.json`, `c/<insee>.png`, `d/<code>.png` and
  `attributions.json` from `data/blasons/site` (`lacarte-blasons build`, checked by deploy)
  when made, otherwise nothing and the views draw an empty shield. Linked by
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
  {insee, dep, units}, `total` and `counts` by kind (the whole area), `kind`, `sort`,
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
- `GET /api/area/history?insee=|dep=&before=YYYY-MM-DD`: `area`, `history` newest first,
  `next`. The camera history's entries (`what`: moved, added, named, shape, direction,
  operator, height, tilt, seen, removed, undone, restored, kept; `status` published, undone
  or accepted; the same rows: never pending, rejected but a kept deletion, withdrawn, held,
  nor a test account's), each with `day`, `by` (the pseudonym only if its author signs,
  else null), `camera` {camera, name, position: null once removed or undone}, `count` 1;
  `prior` and `value` for named, shape, operator (its class), height, tilt, direction;
  `on_site`. A signed author's entries of one day, one `what` and one status on several
  cameras are one entry: `count`, `cameras` [{camera, position}]. Anonymous rows are never
  grouped: nothing links two of them to one author. The OSM facts close each month:
  {month, what: osm, count} (the area's build cameras whose element was last edited then),
  sorted at the month's first day. About 20 entries a page, a day never split; `before`
  keeps what is strictly older, `next` is the next page's `before` (null at the end). 422
  `before` when not a date.
- `GET /api/search?q=&limit=` (`limit` per group, 4 by default, 20 at most): `communes`,
  `cameras`, `places`, each {total, rows}; q folded (case, accents, punctuation as spaces),
  under 2 characters nothing. Rows: the name starts with q, then a word of it does, then q
  is inside; `match` [start, end) in the original name. Communes: every unit and city of
  the tables {insee, name, dep, dep_name, population, cameras, parent} — `dep_name`,
  `population` and `cameras` null (`jeu/places/` is the site's, not the API release's; the
  browser reads them there). Cameras: by their name now (a drawn name, a published rename,
  an add's), {camera, name, kind, street, insee, commune, position}; a renamed camera by
  its new name only; not by its street. Places: a commune's street from the build
  (`cameras.street`), {name, insee, commune, position (its cameras' centroid), cameras,
  match},
  without its hidden or removed cameras. The build cameras' drawn names and the streets
  are indexed in memory once per served tables (France: about 0.7 s and 30 MB, a query a
  few ms); no tables: nothing found.

## Deviations from the mockup (« Écarts à la maquette »)

### Participation (lot 3.4)

Boards: 3a (wide screen) and 4a (phone): step 1 for the position, step 2 for the add's
sheet, its tiles and tickets, step 3 for the direction, screen 4 « Corriger » for
« Modifier »; 16a for the stickers; 8a for the send; 17a for the button. Adding and
« Modifier » are one component (DECISIONS 2026-10-08); « Toujours là ? » is the current
screen in the punk tokens.

| Mockup | Code | Reason |
|---|---|---|
| « Corriger » (3a, 4a screen 4, 8a); 17a's « Compléter » and « Déplacer » on the sheet | « Modifier », one button always shown, in place of both | DECISIONS 2026-10-08 « « Modifier » replaces « Compléter », « Déplacer » and « Corriger »… » |
| 17a's « ? » on « Compléter » always | on « Modifier » only while a value is assumed that it asks (a dome's height included) | the « ? » means « à compléter » (the lot 3.2 row above); the button itself is always there (DECISIONS 2026-10-08) |
| The add's sheet holds every choice inline (tiles, tickets, « Viser sur la carte › »), « Corriger »'s rows open their tickets under them | the same for both: an add shows every line's choices, « Modifier » the lines the camera assumes and the touched ones, the others unfold on a tap; only the direction opens the map | DECISIONS 2026-10-08 « The add / « Modifier » sheet shows each line's choices under it… » |
| « Corriger »: four rows, no position | the position ticket first (4a step 2's card: the sticker, the street, « Position actuelle » or « Déplacée de N m » and the commune, « Modifier ») | DECISIONS 2026-10-08 (the position included in « Modifier ») |
| 4a step 2's card: « Allée Baltard · Position posée · Les Halles » | the nearest named street within 50 m (the basemap's streets and paths; railways, tramways and metro lines left out), « Position posée · » the commune (ours, IGN: a Paris arrondissement in place of its commune), never a district; « Position posée » alone when no street is near | DECISIONS 2026-10-08 « The add / « Modifier » sheet shows each line's choices under it… » (from the tiles already loaded); no geocoder, no third-party runtime service (CLAUDE.md) |
| Forme: five tiles and more (Je ne sais pas, Petit dôme, Tube, Grosse boule, Œil 360°, Lecteur de plaques, Sonnette) in a scrolled row, « Je ne sais pas » first (4a), last (3a) | five tiles, Je ne sais pas, Petit dôme, Tube, Grosse boule (4a's order), then Multi-boules, on one row | DECISIONS 2026-10-08 (four answers); 2026-10-09 « « Je ne sais pas » comes first… »; 2026-10-04 (the rare kinds are not told apart from the pavement); the user's decision of 2026-10-23 (DECISIONS 2026-10-23, the multi-dome: a new category, last so that 4a's four keep their places) |
| No multi-dome anywhere (16a's stickers, 3a/4a's tiles, no number of domes) | its own sticker in 16a's vocabulary (the dome's half-disc three times under one housing bar, its ceiling plate and rod, the middle eye half-closed); « Nombre de boules » on a line under « Forme » when the shape is « Multi-boules »: « Je ne sais pas » first, then « 2 » to « 6 » as tickets, no direction line choices (« toutes (plusieurs boules) »), no tilt | the user's decision of 2026-10-23 (DECISIONS 2026-10-23: a new category, published with its number of domes only); the line in 4a's own vocabulary (a line and its tickets, « Je ne sais pas » first: DECISIONS 2026-10-09) |
| 8a: the badge alone under the tickets | for a multi-dome sent without its number by someone who publishes on OSM, a line under the badge: « Sans le nombre de boules, cette réponse reste sur Surveillance World : elle ne sera pas publiée sur OpenStreetMap. » (the « Sera publiée sur OSM… » strip's place and look) | DECISIONS 2026-10-23 (camera:count only with a known number: the API answers `osm: "kept"`); the strip is the OSM synchronisation's own (`score-osm`) |
| Hauteur: RDC / 1er étage / 2e et + / Poteau | « Je ne sais pas » first, then « ~2 m », « ~4 m », « 6 m et + » (the same three classes, ground, first, upper, 2, 4 and 7 m), no « Poteau », for every shape but the big ball (rules/questions.yaml height.modify_excludes); the tilt under it for a tube or a small dome (questions@5), its line absent otherwise | the author's request of 2026-10-12, point 5 (« Poteau » did not say the height; a pole is stored as ~4 m, no `camera:mount` published), its DECISIONS line proposed with this lot (it supersedes, for the punk editor, the classes of 2026-10-08 « … the height classes (RDC, 1er, 2e et +, poteau, je ne sais pas)… »); DECISIONS 2026-10-13 « The tilt is asked for a tube and a small dome… » (supersedes 2026-10-08 « The tilt is asked for a tube only… ») |
| Values in capitals, metres included (17a's « ~3 M ») | in the editor the height's three choices and its value in metres keep a lower-case m (« ~2 m », « ~4 m », « 6 m et + »), the rest in capitals | « 4 M » reads mega: the unit is the metre's symbol, m (SI); the author's request of 2026-10-12, point 5 (the choices in metres) |
| Exploitant: Public / Commerce / Particulier, « Public » preselected | Je ne sais pas / Public / Commerce ou entreprise / Particulier, « Je ne sais pas » checked when nothing else is (never « Public »), then (not after « Particulier ») 20a's « Exploitant précis » search over every listed name, the names around first, a name setting its class; a name not listed proposed after « Public » or « Commerce ou entreprise » only, « Nom (à relire) », shown nowhere before /revue accepts it | DECISIONS 2026-10-09 « « Je ne sais pas » comes first… »; 2026-10-08 (the operator's four answers, nothing preselected, then the nearby operators); 2026-10-06 « No answer is preselected… »; the author's request of 2026-10-12, point 6 (RATP could not be chosen; no private individual's name in the database), its DECISIONS line proposed with this lot; the search is 20a's own component (its tokens, machine.css #adv-operator) |
| « Je ne sais pas » preselected for the direction (4a step 2) | the same: « Je ne sais pas » first on every line, checked when nothing else is; in « Modifier » a line whose value a choice says shows that choice, and « Je ne sais pas » sends nothing; « Je ne vois pas » in the direction's view too | DECISIONS 2026-10-09 « « Je ne sais pas » comes first… » (supersedes « nothing preselected ») — no deviation left |
| A line a kind does not take | no choices, no button, its value said (a big ball's direction « toutes (motorisée) », its height « — ») | data: a direction rule and a height rule per kind (rules/direction.yaml, rules/questions.yaml) |
| Rows 34 px and tickets 40 px high (4a), about 30 px on a wide screen (3a) | rows 44 px; tickets 44 px on a phone, 36 px on a wide screen | DECISIONS 2026-10-07 « Fidelity to the mockup comes first… » (44 px for what is touched on a phone); with a mouse, 44 px tickets pushed « Viser sur la carte › » under « Je ne sais pas » in 3a's 336 px |
| « Envoyer 1 correction » | « Envoyer N modifications », off while nothing changed; the add: « Envoyer » | DECISIONS 2026-10-08 (the changed pieces leave in one send; the sheet is its summary) |
| 8a (export of 2026-10-09): the sheet crumpled into a paper ball, thrown, a « Correction envoyée » ticket stamped « Reçu » | none: 8a as redrawn for the lot of 2026-10-11 (« Envoyer et marquer des points »), the paper ball removed everywhere (it was never built) | the author's request of 2026-10-11, point 11 |
| 8a: « Envoyer » pressed 120 ms, then the sheet slides down in 440 ms | the slide starts at the tap and lasts 400 ms (the press is the buttons' own, 90 ms); 8a's later times counted from the sheet gone | DECISIONS 2026-10-06, « Animations: at most 400 ms… » (the map behind is a content the slide reveals) |
| 8a: the field a conic wedge (56°) turning from 27° to 300° | the field the send gives (POST /api/modify/preview, cut by the buildings, its three levels) turned around the camera from its direction to the one sent, 700 ms on 8a's spring; none when the direction is unchanged, not sent, or was unknown, nor for an add | data: the map draws exact fields, never wedges (DECISIONS 2026-10-05, « Redesign "Carte punk"… »); a turn needs a direction before |
| 8a: the three tickets and the total at fixed places of its 390 × 844 frame | a column at the bottom of a phone, centred (the row « 8a's phone frame » below); on a wide screen the column of the sheet that just slid away (its left and width: « Modifier »'s or the add's paper, the camera sheet for « Toujours là ? »); more than three tickets share 8a's 990 ms; a stack higher than the screen gathers its added infos on one ticket, « Fiche · 5 infos ajoutées »; « Voir le classement » 346 px wide at most | data: an add sends up to six pieces and a bonus (seven tickets: higher than a 581 px screen); the author's request of 2026-10-12, point 2 (the tickets pressed against the left edge of a wide screen; the stack too high) |
| — (8a draws no bonus) | « Tout y est · Bonus caméra complète » as a ticket of its own after the add's answers, when the server gives it; the add's own ticket « Ajout · Caméra ajoutée » | data: the leaderboard's bonus is an award of its own (DECISIONS 2026-10-10, « Points (26a…) »: « every info its shape asks 10 more »), and the tickets must add up to the total; no word twice on a ticket (« Caméra · Caméra ajoutée », « Bonus · Bonus caméra complète »): the author's request of 2026-10-12, point 2 |
| 8a: the tickets pink, light blue, yellow in the order they fall (two corrections in two colours) | each ticket in its category's colour, the leaderboard's (add pink, info light blue, correction yellow, verification the paper, bonus yellow on ink), the line starting with the legend's word, from its first frame: the category told by the phone (profile/award.ts, the server's rule over the camera's tile), the server's answer replacing it where they differ | the author's retouch of 2026-10-11 (« mêmes valeurs, mêmes couleurs, mêmes mots que la légende du classement »): one source, tokens.css --k-*; the author's request of 2026-10-12, point 2 (white tickets until the server answered) |
| 8a: the cannon at (324, 640), over « PTS » | to the right of « PTS » (8a's 324 px when the total leaves room, further right when it is wider), 28 px under the total's top; on a phone smaller (the row below) | the author's request of 2026-10-11 (« le canon recouvre « PTS » : évite-le ») |
| 8a's phone frame: the stack and the total at the left (22 px, its tickets 18 px), the cannon at full size beside the total | on a phone the column centred, its stack and its total centred in it, a margin on each side; the cannon at 0.65, at least 34 px right of « PTS », its mouth up to 10 px from the screen's edge (its body partly beyond with a four-digit total at 375 px); on every screen each stub's number raised by 22 px of padding, above the part the next ticket covers | DECISIONS 2026-10-13, « 8a on a phone… » (the author's iPhone capture: the stack off the left edge, « +50 » cut by the ticket under it: 8a's 14 px overlap and the tilts cover about 30 px of the stub) |
| 8a: online only | offline, the points route failing, or no answer within 2 s of the request (`POINTS_TIMEOUT_MS`; the pieces' own sending, before it, is not bounded), the tickets without points, no total; offline the queued wording in the badge's place and no « Voir le classement » | the contract of the lot (« never a number the server did not give »); the leaderboard needs the network; the author's request of 2026-10-12, point 2 (a short delay, then no numbers, as offline: 2 s, the API answering in tens of ms) |
| 8a: no reduced-motion version | under reduced motion the tickets, the total and « Voir le classement » at once, straight, the field at its new direction, no cannon | the author's request of 2026-10-11; DECISIONS 2026-10-06, « Animations… » |
| 8a: « Modifier »'s send only | the same scene for the add and for « Toujours là ? » on site (one ticket: « Toujours là · Vérification · vue sur place », « Disparue · Vérification · introuvable sur place »); a piece that earns nothing has no ticket, and a send that earns nothing no scene: « Envoyé · en attente de revue » alone (from afar, the sheet stays and says it) | the author's request of 2026-10-11 (« partout où elle a le même sens »); the launch lot, the author's request of 2026-10-13, point 1 (the author's iPhone showed a white « Direction · je ne vois pas » ticket without points) |
| 8a's live line « Envoyé. Direction corrigée +20, … Total +50 points, en attente de revue. » | the send's existing thanks (« Merci, 3 modifications envoyées : elles attendent la revue. ») then each ticket and the total as shown, in the scene's role=status line (`#modify-done`, where a refusal is said) | the thanks were the improvised state's words, kept for the refusal and the offline wording |
| 8a: the field turned to the new direction, with no end drawn | turned only while the tickets are shown, under « en attente de revue »; put away, the map draws the camera as the last build did and the send as a proposal (its ghost) | DECISIONS 2026-10-06, « Every state… » (nothing shown as accepted before the review), relaxed for the scene by the author's request (a DECISIONS line proposed with the lot) |
| The position (step 1): « Nouvelle caméra », « Placez l'épingle… », « Annuler » / « Ici » | the same for an add; for « Modifier »: « ← », « Position », the same sentence and buttons; no façade / libre, no magnet, no « Me localiser »; « Ici » off past 50 m for « Modifier » | DECISIONS 2026-10-08 « Placing a camera is always free… »; rules/participation.yaml move_max_m (a camera moved farther is another camera) |
| The direction (step 3): the target posed, the dotted line, the yellow tag | the same; with a mouse the target follows it until a click poses it, a drag on it moves it; on a phone it is fixed at the free map's centre and the map slides under it (a tap brings its point there), the dotted line from the camera to the centre, the field following live, « Valider » on once the target is 48 px from the camera on the screen, whatever the zoom (direction.min_target_px; 5 m, direction.min_target_m, refused at z21 a target clearly away); the arrows on it from the keyboard (on a phone they move the map) | DECISIONS 2026-10-09 « « Je ne sais pas » comes first… » (the aim under a fixed centre, after the iPhone test); 2026-10-08 (« the direction's aim a dotted line with a crosshair »); WCAG 2.1.1 (the keyboard), 2.5.7 (a tap as the drag's alternative); the author's request of 2026-10-12, point 4 (only the bearing counts) |
| 3a, 4a: the field drawn in the map's pink | each level's outline (dotted, dashed, solid) under its fill, the map's halftone pattern when the theme has it (chantier A's), else --map-field-N, else the field's pink | DECISIONS 2026-10-08 « One palette… » (the levels told by the halftone and the outline) |
| 3a, 4a: the field a pink shape laid over the map's picture | in the editor, under the buildings, the streets and every name (drawn where the map draws its own fields), its fill at 0.55 opacity, its outline kept; drawn only once its direction is known (aimed, chosen, the camera's own in « Modifier »); before, the possible field (the row below) | the author's request of 2026-10-12, point 3 (the field hid the streets and their names; a large star around a pin not aimed yet); DECISIONS 2026-10-08 « Unknown direction leaves no trace on the punk map… » |
| 3a, 4a: no field while the pin is placed nor before the direction (step 1, step 2) | the possible field: the preview's « détecte » level without a direction, a 1.5 px dotted outline over a fill of the fields' pink at 0.1, under the buildings, the streets and every name; gone once aimed | DECISIONS 2026-10-13, « While a camera is placed and no direction is chosen… » (the author's point 4 of the return on Temps 1; supersedes, for the placement, « not at all before a direction is known » of 2026-10-12) |
| 3a: the other cameras small and grey behind the paper | the same: the cameras, fields and filmed streets around dimmed as in focus (16a's dimmed stickers, the fields' one dimmed colour), the camera at hand its pin (16a's sticker whole on the stem) with the field the send gives; the proposals hidden (a pending ghost or field would read as the one at hand) | DECISIONS 2026-10-09 « « Je ne sais pas » comes first… » (supersedes for punk 2026-10-01 « During "Compléter" every field, pictogram and proposal is hidden… »); 2026-10-08 (the sticker whole, as on the map) |
| The direction's tag says only the bearing | the same, and its words said to screen readers (« Direction : 68°, à l'est »), « Visez plus loin de la caméra. » while too close, and why a field is missing (out of the region, offline, the server failing or busy, slow, a wall, the camera inside a building), each said and shown under the target on the tag's yellow paper | WCAG 4.1.3 (status messages); the author's request of 2026-10-12, point 4 (the message near the target, every case without a field its own words); « Valider » waits only while too close (DECISIONS 2026-10-01, in screen pixels since this lot) |
| The map's zoom buttons beside the paper (3a) | hidden while a paper over the map's right is open; back for the position and the direction | they would sit under the paper's right edge (WCAG 2.4.11), as lot 3.2 measured for the sheet |
| No pending add's sheet | « Caméra proposée » lists the answers its field is computed from, « pas de réponse » where none; the field outlined in the ink, dashed | DECISIONS 2026-10-08 « … a pending add draws on the map the field computed from its proposed answers and its sheet lists those answers » |
| « Rechercher un exploitant » in « Modifier » 14 px (20a) | 14 px, 16 px on a phone | an iPhone zooms the whole page on a focused field whose text is under 16 px (WebKit, `WKWebViewIOS.mm` `_zoomToFocusRect`: scale = 16 / the field's font size, on a phone only) and does not zoom back out when it is let go: the page stayed zoomed, the controls off the screen (the author's report of 2026-10-23, « Zoom bloqué ») |

### Suivi (boards V-Suivi-*)

Boards: V-Suivi-{sombre,clair,tel-sombre,tel-clair}--{a-regarder,journal,comptes,reglages}.

| Board | Code | Reason |
|---|---|---|
| « vous êtes administratrice », « contributrice » | inclusive words: « administrateur·rice », « relecteur·rice », « contributeur·rice » | data: the API knows no gender |
| « un compte créé ce matin » | « créé aujourd'hui », « hier », « il y a N jours » | the page's rule (« au jour près, jamais l'heure ») and the API's days |
| the top bar: search, filtres, ?, theme, account | the brand (to the map) and the theme only; « se déconnecter » beside « l'e-mail du matin » | the map's tools have no use here; a phone's bar has no room for the sign-out |
| the logo L3 | the shell's logo (`go/brand.ts` LOGO, by mode) since 2026-12-18 | the logo's assets are the shell's |
| the alerts' values in a box | the same box, a number field | the thresholds are settings to change |
| « limiter ce compte à 10 par jour » | N is the burst threshold (`burst_per_day`) | data: the API serves no proposed limit |
| the phone boards cut long lines (« au jour prè… ») | the lines wrap | WCAG 1.4.10 (reflow): nothing hidden |
| fields at 13 px | 16 px on a phone | an iPhone zooms the page on a smaller field |
| no line for what a gesture did | a status line under the tabs, read aloud | WCAG 4.1.3 (status messages) |
| the morning e-mail as a link | a section under the tabs, « fermer » | no board for its content; nothing is sent |
| the five types | a sixth, « ancienne file » (accepter, refuser) | data: sends waiting from before the suivi |
| details for rafale and suppression | a detail for each type, in the same grammar | no board for the others |
| a row's title | a button holding the row's words | the keyboard opens the detail |
| no map in the detail | « sur la carte → » opens a small map in the detail | the brief: the small map of the old /revue, reused |
| no tab drawn as the current one (its `.on` rule unused) | the current tab filled, `aria-pressed` | WCAG 2.4.8 / 4.1.2: where the reader is, shown and said |
| « Surveillance Go » in the brand | the site's name from the catalogue (`app.name`) | the name is the shell's to change |
| the nav's label « Sections de la fiche » | kept as drawn (a sheet's word on a page) | board text kept; to decide |

### « modifier » and « ajouter » (Surveillance Go)

| Board | Code | Reason |
|---|---|---|
| « modifier » (the sheet): the choices are links | buttons (`aria-pressed`) | accessibility: an action that does not change the address is a button |
| « modifier », tilt: four tiles in degrees | « je ne sais pas » and the API's three classes in words | data: the API knows three classes (`rules/`), not degrees |
| « modifier », who films: two tiles (public / private) | « je ne sais pas » and three classes | the rules have one class more; a rules value the board does not draw stays offered |
| « modifier »: the operators' names list, « proposer » and the « nombre de boules » legend are not on the boards | kept, in the open line's vocabulary | existing functions kept |
| « ajouter », « déjà sur la carte ? »: a bubble above the map | a block in the panel | a bubble set on a map point must go through the shared overlay (`participate/overlay.ts`; production bug no. 1); the panel says the same without a risk of offset |
| « ajouter », breadcrumb | « carte › nouvelle caméra » only | the camera has no commune until it is placed |
| « ajouter », the name's window on a phone held sideways | the sticker hidden, the margins reduced | otherwise « garder », « ↻ un autre » and « écrire le mien » leave the screen (the formats bench, five landscape formats) |
| « ajouter », verdicts | words added to the catalogue for cases the boards lack: waiting, refused, rights too low, offline, add refused | to reread (tone) |
