# Fonts of the themes

Self-hosted. Archivo and Special Elite are loaded only by the register, in a build with the index (`../fonts.ts` through `index-flag.ts`; the families are named in `../punk/tokens.css`); the public build ships neither; VT323 and JetBrains Mono by the Surveillance Go theme (`../go/fonts.css`, the families named in `../go/tokens.css`). Every file is a
**modified** version of the upstream font: cut by `web/scripts/fonts.sh` (fontTools 4.66.1) to the
Latin set (`U+0000-00FF`, French punctuation, `U+2000-206F`, `€`…) and, for Archivo, to the
axes the theme uses; Surveillance Go's also keep the other characters its screens show (→ ↔ ↗ │ └ ├ █ ░ ▒ ▴ ▶ ▸ ▾ ◎ ● ✕, those each font has).

| File | Font | Upstream (pinned commit) | Licence | Change |
|---|---|---|---|---|
| `archivo-800-900-62-100.woff2` | Archivo, © 2020 The Archivo Project Authors | github.com/Omnibus-Type/Archivo @ b5d63988 `fonts/variable/Archivo[wdth,wght].ttf` | SIL Open Font License 1.1 (`OFL-Archivo.txt`) | variable axes limited to weight 800–900 and width 62–100 % (`fontTools.varLib.instancer`), Latin subset, woff2 |
| `archivo-400-900-62-100.woff2` | Archivo, the same upstream file (SHA-256 `664bbeb10522dac35c174a3860aaecad7b1ad3a0fc8b0d26888e26c824ec556d`) | the same | SIL Open Font License 1.1 (`OFL-Archivo.txt`) | variable axes limited to weight 400–900 and width 62–100 % (the register's text, `web/src/registre`), Latin and Latin Extended subset, woff2: 100 948 bytes |
| `special-elite.woff2` | Special Elite, © 2010 Brian J. Bonislawsky DBA Astigmatic (AOETI) | github.com/google/fonts @ 0c423079 `apache/specialelite/SpecialElite-Regular.ttf` | Apache License 2.0 (`LICENSE-SpecialElite.txt`) | Latin subset, woff2 (`pyftsubset`) |
| `vt323.woff2` | VT323 2.000, © 2011 The VT323 Project Authors (SHA-256 `cf4de751ada78ceac033dbe16a687742939995b77bc2a052ae17a4957958594d`) | github.com/google/fonts @ 2da41909 `ofl/vt323/VT323-Regular.ttf` | SIL Open Font License 1.1 (`OFL-VT323.txt`) | Latin subset and the characters above it has, woff2: 17 624 bytes |
| `jetbrains-mono-400.woff2`, `jetbrains-mono-700.woff2` | JetBrains Mono 2.211, © 2020 The JetBrains Mono Project Authors (SHA-256 `48715a42ec242c21e9f02692891e147d022299a52e48d5e413e1a942193ffeda`) | github.com/google/fonts @ 5b2a790a `ofl/jetbrainsmono/JetBrainsMono[wght].ttf` | SIL Open Font License 1.1 (`OFL-JetBrainsMono.txt`) | the variable file instanced at weight 400 and 700 (`fontTools.varLib.instancer`), Latin subset and the characters above, woff2: 20 260 and 20 976 bytes |

Notice (Apache License 2.0, section 4 b): `special-elite.woff2` was changed by the la-carte
project on 2026-10-05: glyphs outside the Latin set above were removed and the font was
converted to woff2. "Special Elite" is a trademark of Astigmatic (AOETI); "Archivo" is a
trademark of Omnibus-Type. No Reserved Font Name is declared by Archivo's, VT323's or
JetBrains Mono's licence.
