// The legal pages' texts (src/legal/pages.ts and fr.json's legal.*): every key a page can
// show exists, none is left unused; what shows when contributions are closed speaks of no
// account; the publisher's lines only when the API gives one; no address, host or domain
// of the site in a text (the contact comes from the build, the publisher from the API).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PAGES, type Shown, shownSections } from "../src/legal/pages.ts";

const FR = JSON.parse(
  readFileSync(new URL("../src/locales/fr.json", import.meta.url), "utf8"),
) as Record<string, string>;
const STATES: Shown[] = [true, false].flatMap((open) =>
  [true, false].flatMap((publisher) =>
    [true, false].flatMap((publish) =>
      [true, false].flatMap((index) =>
        [true, false].map((armorial) => ({ open, publisher, publish, index, armorial })),
      ),
    ),
  ),
);
const text = (s: Shown) =>
  PAGES.flatMap((p) => [
    FR[`${p.key}.title`],
    ...shownSections(p, s).flatMap((sec) => [FR[`${sec.key}.h`], ...sec.paragraphs.map((x) => FR[x.key])]),
  ])
    .join("\n")
    .replaceAll("{app}", FR["app.name"]);

test("every key a page can show is in fr.json, and every legal.<page>.* key is used", () => {
  const used = new Set<string>();
  for (const p of PAGES) {
    used.add(`${p.key}.title`);
    used.add(`${p.key}.nav`);
    for (const sec of p.sections) {
      used.add(`${sec.key}.h`);
      for (const x of sec.paragraphs) used.add(x.key);
    }
  }
  for (const k of used) assert.ok(k in FR, `fr.json has no ${k}`);
  const pages = PAGES.map((p) => `${p.key}.`);
  const unused = Object.keys(FR).filter((k) => pages.some((p) => k.startsWith(p)) && !used.has(k));
  assert.deepEqual(unused, []);
});

test("closed contributions: no word of an account, a contribution's rules or a cookie", () => {
  for (const s of STATES.filter((x) => !x.open)) {
    const all = text(s);
    // « le site compte » (counts) and « ne demande pas de compte » are said in every state.
    assert.doesNotMatch(
      all.replace(/[Ll]e site compte|Il compte|(demande pas de|sans) compte/g, ""),
      /compte|pseudonyme|cookie|classement|session/i,
    );
    assert.match(all, /\{contact\}/, "the contact stays");
  }
});

test("open contributions: the account's parts, deletion and the CC0 licence", () => {
  const all = text({ open: true, publisher: false, publish: false, index: false, armorial: false });
  for (const words of ["tout supprimer", "CC0", "30 jours", "14 jours", "pseudonyme"])
    assert.ok(all.includes(words), words);
});

test("the legal bases: the terms (6.1 b) for accounts and contributions, a legitimate interest (6.1 f) for the cameras, always", () => {
  for (const s of STATES) {
    const all = text(s);
    assert.equal(/article 6\.1[ \u00a0]b/.test(all), s.open);
    assert.match(all, /intérêt légitime[^\n]*article 6\.1[ \u00a0]f[^\n]*opposer/);
  }
});

test("the transfer: sign-in through OpenStreetMap in the United Kingdom, nothing else out of the EU", () => {
  for (const s of STATES) {
    const all = text(s);
    assert.equal(all.includes("la fondation OpenStreetMap, au Royaume-Uni"), s.open);
    assert.equal(all.includes("Rien d’autre ne sort de l’Union"), s.open);
  }
});

test("the export and the deletion are named as the settings name them", () => {
  const said = FR["legal.privacy.rights.1"].replaceAll("\u00a0", " ");
  for (const k of ["go.reglages.export", "go.reglages.delete"])
    assert.ok(said.includes(`« ${FR[k].replace(/ ↓$/, "")} »`), k);
});

test("the sources: the basemap's data, style, icons and fonts, ESA WorldCover's attribution verbatim", () => {
  const all = text({ open: false, publisher: false, publish: false, index: false, armorial: false });
  for (const words of [
    "Natural Earth (domaine public)",
    "CC BY 4.0",
    "© ESA WorldCover project 2020 / Contains modified Copernicus Sentinel data (2020) processed by ESA WorldCover consortium",
    "licence CC0",
    "licence MIT",
    "Noto Sans",
    "BSD à 3 clauses",
  ])
    assert.ok(all.includes(words), words);
});

test("the sources link the third-party licence notices (licences.txt), whatever the state", () => {
  for (const s of STATES) assert.match(text(s), /en texte complet\u00a0: \{notices\}/);
});

test("the publisher's lines only when the API gives one; the write authorisation only when offered", () => {
  for (const s of STATES) {
    assert.equal(text(s).includes("{publisher}"), s.publisher);
    assert.equal(text(s).includes("chiffrée"), s.open && s.publish);
  }
});

test("the OSM synchronisation (16/10): said only while offered — what leaves, when, check_date, public and permanent, deletion here keeps it there, what the site keeps; the terms' authorisation", () => {
  const words = [
    "publier sur OSM",
    "sans autre geste",
    "à une prochaine mise à jour de la carte, si elle n'a pas été annulée",
    "check_date",
    "Jamais une caméra de particulier",
    "sous votre nom OSM",
    "au Royaume-Uni, publique et permanente",
    "supprimer votre compte ici ne la retire pas d'OpenStreetMap",
    "le jour de votre choix",
    "le numéro de son changeset",
    "vous autorisez Surveillance Go à envoyer en votre nom",
    "Contributor Terms",
    "peut suspendre les envois",
    "n'efface jamais rien sur OpenStreetMap",
  ];
  for (const s of STATES) {
    const all = text(s).replaceAll("\u00a0", " ");
    for (const w of words) assert.equal(all.includes(w), s.open && s.publish, `${w} ${JSON.stringify(s)}`);
  }
});

test("the settings and buttons the pages name are the interface's; where a pseudonym shows, whole", () => {
  const plain = (k: string) => FR[k].replaceAll("\u00a0", " ");
  const quoted = {
    "legal.privacy.account.3": ["go.reglages.publish"],
    "legal.privacy.who.5": ["go.reglages.publish"],
    "legal.terms.publish.1": ["go.reglages.publish"],
  };
  for (const [page, names] of Object.entries(quoted))
    for (const name of names)
      assert.ok(plain(page).includes(`« ${FR[name]} »`), `${page}: ${FR[name]}`);
  assert.match(plain("legal.terms.account.1"), /classement, sur votre profil public ou sur les caméras que vous signez/);
});

test("« Vos données » says what a public profile shows of the cameras", () => {
  const said = FR["legal.privacy.who.2"].replaceAll("\u00a0", " ");
  for (const words of [
    "votre pseudonyme paraît dans le classement si vous l’avez choisi",
    "vos caméras sur un plan, même si vos ajouts ne sont pas signés",
    "les quartiers où vous passez",
    "le repasser en privé",
  ])
    assert.ok(said.includes(words), words);
});

test("« Vos données » on a camera: the account is for publishing; what is not sent yet waits on the device", () => {
  const plain = (k: string) => FR[k].replaceAll("\u00a0", " ");
  assert.ok(plain("legal.privacy.brief.2").startsWith("Pour publier une caméra, il faut un compte OpenStreetMap."));
  for (const words of ["ajoutée ou corrigée sans réseau", "avant de vous connecter", "pas encore envoyée"])
    assert.ok(plain("legal.privacy.device.2").includes(words), words);
});

test("the site's counters said in every state: what, how long, under ten, nobody followed", () => {
  for (const s of STATES) {
    const all = text(s).replaceAll("\u00a0", " ");
    for (const words of [
      "Ce sont des totaux. Rien ne les relie à une personne",
      "ne garde pas votre adresse IP",
      "heure par heure pendant 7 jours, puis par jour pendant 13 mois, puis par mois",
      "départements ouverts (jamais les communes)",
      "l’équipe lit seulement « moins de 10 »",
      "les robots qui se déclarent",
    ])
      assert.ok(all.includes(words), words);
    assert.doesNotMatch(all, /mesure pas l.audience|temps mis à répondre|durée du geste/);
  }
});

test("what concerns the team alone is on its own page, not on « Vos données »", () => {
  const team = [1, 2, 3].map((n) => FR[`go.suivi.settings.data.${n}`]).join("\n");
  for (const words of ["clé d'accès", "les entrées dans la page d'équipe", "empreinte", "une marque est écrite sur son appareil"])
    assert.ok(team.includes(words), words);
  for (const s of STATES)
    assert.doesNotMatch(text(s), /clé d.accès|une marque est écrite|mot de passe/);
});

test("the register's « Signaler une erreur » said only in a build with the index (SITE_INDEX)", () => {
  const h = FR["legal.privacy.registre.h"];
  assert.ok(h);
  for (const s of STATES) {
    const all = text(s);
    assert.equal(all.includes(h), s.index, JSON.stringify(s));
    for (let n = 1; n <= 4; n++)
      assert.equal(all.includes(FR[`legal.privacy.registre.${n}`]), s.index, `${n} ${JSON.stringify(s)}`);
  }
});

test("no address, host or domain of the site in the texts", () => {
  const all = Object.entries(FR)
    // The outward links' words name other sites (cnil.fr, openstreetmap.org/copyright).
    .filter(([k]) => k.startsWith("legal.") && !k.startsWith("legal.link."))
    .map(([, v]) => v)
    .join("\n");
  assert.doesNotMatch(all, /@|https?:|www\.|\.(org|fr|com|net|eu)\b/i);
});

test("Armorial de France is spoken of only while its drawings are on the site", () => {
  for (const s of STATES) assert.equal(/Armorial/.test(text(s)), s.armorial);
});

test("« Vos données » is the board's: its sum, its questions, the rest folded", () => {
  const p = PAGES.find((x) => x.slug === "confidentialite");
  assert.ok(p);
  const open = shownSections(p, { open: true, publisher: true, publish: false, index: false, armorial: false });
  assert.equal(FR["legal.privacy.title"], "Vos données");
  assert.deepEqual(open.map((x) => `${x.look} ${FR[`${x.key}.h`].replaceAll("\u00a0", " ")}`), [
    "brief En bref",
    "plain Quand vous regardez la carte",
    "plain Dans votre navigateur",
    "plain Si vous avez un compte",
    "plain Qui voit quoi",
    "plain Combien de temps",
    "plain Vos droits",
    "plain Une caméra est la vôtre, ou filme chez vous",
    "plain Qui est responsable",
    "detail Ce que le site compte",
    "detail Ce qui reste sur votre appareil",
    "detail Ce que voit l’équipe",
    "detail Les règles sur lesquelles le site s’appuie",
    "detail Hors de l’Union européenne",
  ]);
});

test("who is responsible: the setting's name, never one written in the repository", () => {
  assert.match(FR["legal.privacy.responsible.1"], /^\{publisher\}, /);
  assert.match(FR["legal.mentions.publisher.1"], /^\{publisher\}\. /);
});

test("the profile's sentences: each camera opens at its place, the plan places them", () => {
  const plain = (k: string) => FR[k].replaceAll("\u00a0", " ");
  assert.equal(plain("go.reglages.public_where"), "chaque caméra de votre profil s'ouvre à son endroit, et le plan les situe");
  assert.equal(plain("go.reglages.public_would"), "en public, chaque caméra de votre profil s'ouvrirait à son endroit, et le plan les situerait");
  assert.equal(plain("go.connexion.public_sub"), "votre profil montre vos badges, vos caméras et où elles sont");
});
