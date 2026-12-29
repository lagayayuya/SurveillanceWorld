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
    assert.doesNotMatch(all, /compte|pseudonyme|cookie|classement|session/i);
    assert.match(all, /\{contact\}/, "the contact stays");
  }
});

test("open contributions: the account's parts, deletion and the CC0 licence", () => {
  const all = text({ open: true, publisher: false, publish: false, index: false, armorial: false });
  for (const words of ["supprime votre compte", "CC0", "30 jours", "14 jours", "pseudonyme"])
    assert.ok(all.includes(words), words);
});

test("the legal bases: the terms (6.1 b) for accounts and contributions, a legitimate interest (6.1 f) for the cameras, always", () => {
  for (const s of STATES) {
    const all = text(s);
    assert.equal(all.includes("article 6.1\u00a0b"), s.open);
    assert.match(all, /intérêt légitime[^\n]*article 6\.1\u00a0f[^\n]*opposer[^\n]*\{contact\}/);
  }
});

test("the transfer: sign-in through OpenStreetMap in the United Kingdom, nothing else out of the EU", () => {
  for (const s of STATES) {
    const all = text(s);
    assert.equal(all.includes("OSM Foundation, au Royaume-Uni"), s.open);
    assert.equal(all.includes("Rien d'autre ne sort de l'Union européenne"), s.open);
  }
});

test("the export: the account, its contributions, points and sessions, its secrets only signalled", () => {
  const all = text({ open: true, publisher: false, publish: false, index: false, armorial: false });
  const said =
    "votre compte, de vos contributions, de vos points et de vos sessions\u00a0; les secrets techniques (empreintes, jetons) y sont seulement signalés";
  assert.ok(all.includes(said));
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
    "legal.privacy.account.3": ["go.reglages.sign", "go.fiche.history.anonymous"],
    "legal.privacy.account.4": ["go.reglages.publish"],
    "legal.privacy.recipients.6": ["go.reglages.publish"],
    "legal.privacy.rights.1": ["go.reglages.export", "go.reglages.delete"],
    "legal.terms.publish.1": ["go.reglages.publish"],
  };
  for (const [page, names] of Object.entries(quoted))
    for (const name of names)
      assert.ok(plain(page).includes(`« ${FR[name]} »`), `${page}: ${FR[name]}`);
  assert.match(plain("legal.terms.account.1"), /classement, sur votre profil public ou sur les caméras que vous signez/);
  assert.match(plain("legal.privacy.recipients.2"), /dans le classement et sur votre profil public/);
});

test("« Confidentialité » says what a public profile shows of the cameras, and what is kept of the choice", () => {
  const plain = (k: string) => FR[k].replaceAll("\u00a0", " ");
  const shown = plain("legal.privacy.recipients.2");
  for (const words of [
    "Le profil public, visible de tous",
    "les caméras que vous avez ajoutées ou modifiées",
    // Every public profile: its list opens each at its place. The plan of them is what is agreed to.
    "chacune s'ouvre à sa place",
    "même si vous ne signez pas vos caméras",
    "Repassé en privé, le profil disparaît",
    "il les place aussi sur un plan",
    `« ${FR["go.reglages.public"]} »`,
    `« ${FR["go.reglages.show_places"]} »`,
  ])
    assert.ok(shown.includes(words), words);
  assert.ok(!shown.includes("il montre aussi où elles sont"));
  assert.match(plain("legal.privacy.account.2"), /profil public ou non/);
  assert.match(plain("legal.privacy.account.2"), /le jour où vous l'avez accepté/);
});

// 2026-12-28: « Rien n'est lu ni écrit » became « Rien n'est écrit »: the page now reads its
// layout and the address it comes from, to send one word of each.
test("the site's counters said in every state (lot 4): what, where, nothing written on the device, 13 months; no answering time", () => {
  for (const s of STATES) {
    const all = text(s);
    for (const words of [
      "combien de fois la carte a été chargée",
      "combien de fois l'accueil s'est affiché",
      "Rien n'est écrit sur votre appareil",
      "Votre navigateur lit l'adresse de la page précédente et n'en envoie qu'un mot",
      // Not « ne quitte pas votre appareil »: the browser itself tells the server the page it
      // comes from (Referer), which the site neither logs nor keeps.
      "Le nom d'un site hors de la liste n'est ni envoyé avec ce mot ni gardé",
      "jamais une commune",
      "sans identifiant ni adresse",
      "les robots qui se déclarent",
      "ceux du jour, 13\u00a0mois entiers, puis ajoutés à ceux du mois",
      // The first review of the screen (2026-12-28): what is kept by the day, which
      // département, how often at most, and what the floor does and does not promise.
      "Jour par jour, sans l'heure",
      "où un département a été ouvert, et lequel",
      "une fois au plus chacun par page chargée",
      "un nombre peut venir d'une seule personne",
      "des ouvertures, pas des personnes",
      // The second and third reviews: how a detail is said, whose visits are left out and
      // from when, when the mark goes.
      "arrondi à la dizaine",
      "Les visites de l'équipe connectée",
      "la page ouverte avant la marque peut encore entrer dans les nombres",
      "effacée à la déconnexion",
      "Rien n'est écrit sur votre appareil pour ces nombres si vous n'êtes pas de l'équipe",
    ])
      assert.ok(all.includes(words), words);
    assert.doesNotMatch(all, /mesure pas l'audience|temps mis à répondre|durée du geste/);
    assert.doesNotMatch(all, /rien qui relie/);
    assert.match(all.replaceAll("\u00a0", " "), /qu'à partir de 10 ouvertures/);
  }
});

test("the counters by the hour (the « go » of 17/10): 7 days, then the day 13 months, then the month; sign-ins counted, never who; the administrators' feed of contributions", () => {
  for (const s of STATES) {
    const all = text(s);
    assert.ok(all.includes("heure par heure"));
    assert.ok(all.includes("gardés 7\u00a0jours, puis ajoutés à ceux du jour"));
    assert.equal(all.includes("sans rien garder de qui se connecte"), s.open);
    assert.equal(
      all.includes("les contributions reçues\u00a0: qui, quoi, quel jour"),
      s.open,
    );
    assert.doesNotMatch(all, /deux nombres par jour/);
  }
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

// 2026-12-28, third review: the page says the day where the base keeps the day
// (accounts.created_on, osm_write.consent_day); only the public profile says a month.
test("the day where the day is kept; the month only on the public profile", () => {
  const plain = (k: string) => FR[k].replaceAll("\u00a0", " ");
  assert.match(plain("legal.privacy.account.2"), /le jour de son ouverture \(le mois pour les plus anciens\)/);
  assert.match(plain("legal.privacy.recipients.1"), /de votre compte \(le mois pour les plus anciens\)/);
  // A deletion asked for and a name held wait for the team.
  assert.match(plain("legal.privacy.account.3"), /sauf si l'équipe doit d'abord la relire/);
  assert.match(plain("legal.privacy.account.4"), /le jour de votre choix/);
  assert.match(plain("legal.privacy.recipients.1"), /relecteurs[^.]*le jour d'ouverture de votre compte/);
  assert.match(plain("legal.privacy.recipients.1"), /Les administrateurs[^.]*s'il est public/);
  assert.match(plain("legal.privacy.recipients.1"), /limite de contributions par jour/);
  for (const k of ["account.2", "account.4", "recipients.1"])
    assert.doesNotMatch(plain(`legal.privacy.${k}`), /le mois de/, k);
  assert.match(plain("legal.privacy.recipients.2"), /le mois d'ouverture du compte/);
});

// What « Sur votre appareil » lists is what the sources write (theme.ts, accueil/visit.ts,
// theme/fonts.ts): no setting of an « interface » is written any more.
test("the settings the page names are those the site writes", () => {
  const said = FR["legal.privacy.device.1"].replaceAll("\u00a0", " ");
  assert.ok(
    said.includes("le mode clair ou sombre, le mode léger, l'accueil déjà vu, et les polices déjà chargées"),
  );
  assert.doesNotMatch(said, /interface/);
});

test("what a kept commune leaves on the device, and what erases it: in every state; the pseudonym with accounts only", () => {
  for (const s of STATES) {
    const all = text(s).replaceAll("\u00a0", " ");
    for (const w of ["sa carte, ses caméras", "le site lui-même", "« retirer », sur la page « hors ligne »"])
      assert.ok(all.includes(w), w);
    assert.equal(all.includes("votre pseudonyme reste avec elle"), s.open);
  }
  // The words of the page it names.
  const plain = (k: string) => FR[k].replaceAll("\u00a0", " ");
  const said = plain("legal.privacy.device.5");
  for (const k of ["go.horsligne.remove", "go.horsligne.title"]) assert.ok(said.includes(plain(k)), k);
  // A copy is brought in line at each visit with network (offline/keep.ts agree), not between two.
  assert.match(said, /À chaque visite avec réseau, l'appareil demande au site ce qu'il montre encore de cette commune ;/);
  assert.match(said, / sans réseau, la copie peut encore montrer une caméra ou un nom retirés depuis\./);
});

test("the profile's sentences: each camera opens at its place, the plan places or counts them", () => {
  const plain = (k: string) => FR[k].replaceAll("\u00a0", " ");
  assert.equal(plain("go.reglages.public_where"), "chaque caméra de votre profil s'ouvre à son endroit, et le plan les situe");
  assert.equal(plain("go.reglages.public_unshown"), "chaque caméra de votre profil s'ouvre à son endroit ; le plan n'en dit que le nombre");
  assert.equal(plain("go.reglages.public_would"), "en public, chaque caméra de votre profil s'ouvrirait à son endroit, et le plan les situerait");
  assert.equal(plain("go.connexion.public_sub"), "votre profil montre vos badges, vos caméras et où elles sont");
  assert.equal(plain("go.reglages.show_places"), "les montrer sur le plan");
});
