# Interface

What the web interface shows today, every state its code can be in, and every place where
it differs from the mockup. One file per screen or zone; the state catalogue stays whole in
`states.md`, because `web/bench/shots-states.mjs` reads it as one table per screen against
`web/bench/states/catalogue.mjs`.

A change to the interface updates, in the same commit, its zone's file here (what is in
force, its deviations) and, when it adds, alters or removes a state, that state's row in
`states.md` and its entry in `web/bench/states/catalogue.mjs`.

| File | Holds | Was in `docs/interface.md` |
|---|---|---|
| [shared.md](shared.md) | Surveillance Go as the one interface: what every screen keeps, the tokens and kit, the shell, the router and the registry | §1.1, §1.2; §3 « All screens » |
| [map.md](map.md) | the map by zoom, the filters and the legend, focus and the zoom-out marker, the living layer, the search | §1.3, §1.5; §3 « Map, filters and legend » |
| [sheets.md](sheets.md) | the camera sheet, the commune and département panels, the register's block on them | §1.4; §3 « Camera sheet », « Commune and département sheets », « Map sheets v3 » |
| [participation.md](participation.md) | the journeys on a camera's sheet, add and edit, the lifecycle, the game, the team's page (suivi) and their APIs | §1.6; §3 « Participation », « /revue » |
| [accounts.md](accounts.md) | sign-in, the account's page and its settings, the leaderboard, a profile, the badges | §1.7; §3 « Account », « Settings and about », « The account's screen » |
| [welcome.md](welcome.md) | the welcome, loading, the project page, the legal pages | §1.9 to §1.11; §3 « Welcome », « Loading », « The launch lot » |
| [register.md](register.md) | the register (registre): lots R0 to R3, v2, the redesign v3 | §1.12 to §1.22; §3 « The register … » |
| [planned.md](planned.md) | decided, not yet built | §1.8 |
| [states.md](states.md) | the state catalogue (§2): counts, one table per screen, how captures are made (cut from the redrawn screens' states) | §2 and the old preamble |

The section numbers kept in the headings (« 1.4 The camera sheet ») are those of the old
single file, so that a reference such as « §1.4 » or « §3 « Map sheets v3 » » in the code,
the journal or a commit still finds its text through the table above.

## Journeys end to end

`web/bench/smoke-parcours.mjs` (the gate's steps « parcours-ordi » and « parcours-tel ») plays
thirteen stories as a person plays them, with a mouse on a wide screen and a finger on a phone, on
the real API publishing on receipt (`web/bench/parcours/`). `--parcours 5,6` plays a part,
`--site <url>` plays on a test site of the whole of France, `--captures <folder>` keeps the
screens, `--casse all` breaks one thing in each journey to prove it can fail.

## In force

Each point gives the `DECISIONS.md` line (by date) it rests on. A line cited by its date
and first words that is no longer in `DECISIONS.md` is in the journal,
`docs/archive/decisions-journal-2026.md`.

## Deviations from the mockup (« Écarts à la maquette »)

Surveillance Go ports the boards of the mockup (the product owner's file, not in the
repository) as they are drawn; every place where the code differs has a
row in its zone's « Deviations » table with its reason — a DECISIONS line, an accessibility
criterion that cannot be met otherwise, or real data that does not fit (DECISIONS
2026-10-07, « Fidelity to the mockup comes first… »). A deviation without a row is a bug. One
table per screen, filled by the screen's lot; `shared.md` holds what every screen shares.
