# Surveillance Go

**<https://surveillancego.com>**

> **In English.** A map of the video surveillance cameras mapped in OpenStreetMap, and of
> what each one can film, street by street: its field of view cut by the buildings, and
> where it can identify, recognise or detect a person (IEC 62676-4). Everything is computed
> ahead of time from open data; the site shows vector tiles, with no tracker and no
> third-party service. Code AGPL-3.0-or-later, data ODbL. The site and the docs are in French.

![Surveillance Go, la carte des caméras](docs/images/hero.jpg)

**La carte des caméras de surveillance, et de ce qu'elles peuvent filmer, rue par rue.**

## Ce que c'est

Les contributeurs d'OpenStreetMap ont recensé des dizaines de milliers de caméras en France.
Surveillance Go les place sur une carte et calcule, pour chacune, la zone qu'elle peut
filmer et les rues qu'elle couvre, en tenant compte des bâtiments qui lui bouchent la vue.
La carte couvre la France métropolitaine, Corse comprise ; l'outre-mer viendra plus tard.

| La carte | En mode sombre |
|---|---|
| ![La carte au niveau de la rue, en clair](docs/images/carte-clair.png) | ![La même vue en sombre](docs/images/carte-sombre.png) |

| La fiche d'une caméra | Au téléphone |
|---|---|
| ![Une caméra ouverte : son champ sur la carte, ses distances et ses caractéristiques](docs/images/fiche-camera.png) | <img src="docs/images/telephone.png" alt="La fiche d'une caméra sur un téléphone" width="280"> |

![Toucher une caméra : sa fiche s'ouvre et son champ s'affiche](docs/images/toucher-une-camera.gif)

*Captures prises à La Défense.*

## Comment ça marche

```mermaid
flowchart LR
  OSM[(OpenStreetMap)] --> P[Pipeline Python<br/>champs, rues, communes]
  IGN[(Communes IGN)] --> P
  P --> T[Tuiles vectorielles<br/>PMTiles]
  T --> C[Carte<br/>MapLibre]
  C -- ajout ou correction --> B[(Contributions<br/>PostGIS)]
  B -- visible aussitôt --> C
  B -- construction suivante --> P
  B -. si la personne le choisit .-> OSM
```

- **Une estimation optique.** Pour chaque type de caméra, une distribution de résolutions et
  d'angles de champ tirée des fiches des fabricants (`catalogue/`, `rules/optics.yaml`) donne
  la distance à laquelle elle peut **identifier**, **reconnaître** ou **détecter** une
  personne (niveaux de la norme IEC 62676-4).
- **Deux hypothèses.** « Standard » montre ce qu'une caméra filme avec une probabilité d'au
  moins 50 % ; « Prudent », au moins 10 % : la zone qu'une caméra plutôt haut de gamme
  pourrait couvrir.
- **Un champ exact.** Chaque champ est découpé par les bâtiments d'OSM, puis reporté sur les
  rues. Chaque valeur garde son degré de certitude (connue, estimée ou supposée), jusque
  dans la fiche.

## Le registre

Le second volet du site, sous `/registre/` : les documents publics de la vidéosurveillance,
liés aux communes, aux entreprises et aux acheteurs. Les contrats publics (données
essentielles de la commande publique, data.gouv.fr) et les avis de marché (BOAMP, DILA), les
arrêtés des préfectures (recueils des actes administratifs, le Rhône d'abord) et les
subventions (listes des régions et des préfectures). Les entreprises sont vérifiées dans le
répertoire SIRENE (INSEE) ; un particulier ou un commerçant en nom propre n'est jamais nommé.

Le registre s'ouvre sur la carte, qui reste derrière : une fenêtre au grand écran, une feuille
au téléphone. Chaque fiche dit son type (territoire, acheteur, entreprise, document) par un
pictogramme, un mot et une couleur, suit la même ossature (l'essentiel, dans le temps, avec qui,
documents, sources) et se partage par un lien. Toute mention d'une fiche est un lien vers elle.

- **Lu par un programme.** Personne ne relit les arrêtés ; le site le dit, publie la liste de
  ceux qui n'ont pas pu être lus entièrement, et chaque document mène à sa source. « Signaler
  une erreur » corrige le registre : un formulaire sans compte, relu dans `/revue`, et une
  correction acceptée est appliquée à la construction suivante ; la page du document dit
  « corrigé le … » et garde, barrée, la valeur publiée par la source. Rien n'est gardé sur
  l'expéditeur, sauf le contact s'il en donne un (effacé à la décision, au plus tard après
  90 jours).
- **Daté.** La page « Ce que couvre le registre » dit, source par source, jusqu'à quelle date
  vont les documents et quand ils ont été collectés.
- **Une règle de calcul.** Un total additionne le montant prévu de chaque contrat signé, sans
  les contrats d'acheteurs nationaux, les plafonds de centrales d'achat, les contrats mixtes,
  les montants à vérifier ni les doublons (`pipeline/lacarte_registre/`).
- **Aucun PDF hébergé** : l'identifiant de l'acte, l'adresse du recueil, sa page et son
  empreinte seulement. Aucun croisement avec la délinquance.

Les données sont construites hors ligne et servies en fichiers statiques :

```bash
uv run lacarte-registre importer-pilote <dossier de l'export pilote>
LACARTE_ROBOT_CONTACT=<contact> uv run lacarte-registre collecter   # la France entière
uv run lacarte-registre construire   # data/registre/site, servi sous /data/registre/
```

`collecter` lit les sources nationales (DECP, SIRENE, communes) par un seul module
(`fetch.py`) qui respecte les `robots.txt` (RFC 9309), dit qui il est
(`SurveillanceWorld/<version> (+<contact>)`, le contact venant de `LACARTE_ROBOT_CONTACT`), règle
sa cadence par adresse IP et non par nom d'hôte (une seule file par serveur, partagée entre
processus : 10 s pour le serveur commun des préfectures et pour attrap.fr, 1 s pour les
archives de la DILA et data.gouv.fr), ralentit sur 429 et 5xx, laisse 45 min de repos à une
adresse qui l'a coupé trois fois de suite, note chaque requête dans un journal et s'arrête sur
un refus ; `--resume` reprend une collecte coupée.
Il ne lit plus l'API du BOAMP (DILA, Opendatasoft), que son `robots.txt` interdit aux robots
depuis au moins le 31/10/2026 ; les avis déjà collectés restent servis.
Les sorties ne sont mises en place que si toutes les sources ont répondu. `construire` reste
hors ligne : il fusionne la commande publique nationale et ce qui vient du pilote (arrêtés,
zones de drones, subventions), écrit les fichiers servis, la page d'entrée et l'image d'aperçu
de chaque fiche, et les lignes de la recherche, chargées dans la base au déploiement
(`db/load_registre.sh`). `lacarte-registre comparer AVANT APRÈS` sort le tableau des chiffres
du pilote avant et après une construction.

`construire` exporte d'abord, depuis la base (par SSH vers `DEPLOY_TARGET`, ou `--ssh`, ou
`--dsn`), les corrections acceptées dans `/revue` vers `data/registre/corrections.yaml` (jamais
versionné, comme `lacarte contrib export`), puis les applique après
`rules/registre_corrections.yaml` ; il s'arrête sur une correction qu'il ne sait pas appliquer.
Sans la base, il refuse, sauf `--sans-corrections` (un essai) : un registre ainsi construit n'est
jamais déployé (`lacarte-registre verifier`, que lance `deploy/deploy.sh`). Les données essentielles de la commande publique, le BOAMP et SIRENE sont
sous Licence Ouverte 2.0 ; chaque document est cité avec sa source.

La collecte nationale (arrêtés, BOAMP, subventions) tourne sur le serveur, jamais depuis la
machine de développement : ses requêtes partent d'une seule adresse, celle du serveur. Une fois,
en root, `sudo deploy/collecte-bootstrap.sh --deploy-user <utilisateur>` crée l'utilisateur
sans privilèges `lacarte-collecte`, ses dossiers, `/etc/lacarte-collecte.env` (le contact du
robot, écrit à la main, jamais versionné), l'unité systemd et son timer (chaque nuit). Ensuite,
sans root, depuis la machine qui déploie : `deploy/collecte-sync.sh envoyer` (le code),
`lancer`, `etat`, puis `rapatrier`, qui ne ramène que les fichiers dérivés
(`data/registre/collecte/`), jamais les données brutes.

Les arrêtés sont lus par des règles, puis par un modèle de langue sur le serveur
(`pipeline/lacarte_collecte/modele.py`, `nouveaux.py`) : chaque champ cite le passage qui le
prouve et n'est gardé que si un contrôle déterministe le vérifie dans le texte ; il n'est publié
que si sa justesse, mesurée par département contre des lectures de référence, atteint le seuil
de `rules/collecte_seuils.yaml`. Les envois au modèle se font à la main (`lacarte-collecte
modele lire`, `completer`, `suivre`), jamais en fin de passage tant qu'une consigne n'est pas
calibrée. Les lieux qu'un arrêté de drones cite sont placés à la construction, avec les seules
données locales (Admin Express, l'extrait OpenStreetMap de la carte), jamais par un service de
géocodage (`pipeline/lacarte_registre/lieux.py`).

## Vie privée par construction

- Aucun traceur, aucun cookie de mesure : la carte n'appelle aucun service tiers. Le fond de
  carte, les polices et les tuiles sont servis par le site lui-même.
- Aucune adresse IP gardée : le serveur web ne les journalise pas et l'API ne les reçoit
  jamais.
- La recherche du registre n'est donc pas limitée par lecteur (rien ne les distingue), mais
  pour tous à la fois : deux recherches en même temps, quelques autres attendent un instant,
  au-delà « 503 » ; ses réponses sont gardées une minute en mémoire, par leur question seule.
- Des totaux seulement, sans identifiant et jamais croisés entre eux : les ouvertures de la
  carte et de l'accueil par heure ; tout le reste (téléphone ou ordinateur, provenance dans
  une liste courte, fiches et départements ouverts, ajouts, connexions) par jour, jamais à
  l'heure ; puis par mois. Aucun détail n'est affiché sous 10 ouvertures ; au-delà, un détail
  est arrondi à la dizaine, ou dit « moins de 10 ». Seul un appareil de l'équipe garde de quoi
  ne pas être compté.
- « Me localiser » : la position reste sur l'appareil, elle n'est ni envoyée ni gardée.
- Les contributions ne gardent que le jour (jamais l'heure) et, sur la carte, le mois.

## Lancer en local

Il faut [uv](https://docs.astral.sh/uv/), Node 22, `osmium-tool`, `tippecanoe` et
`pmtiles` (macOS : `brew install osmium-tool tippecanoe pmtiles`).

```bash
make install                 # dépendances Python et web
make check                   # lint et tests (Python et web)
mkdir -p data/contrib && cp tests/fixtures/contrib-ci.jsonl data/contrib/ci.jsonl
make build REGION=ci         # le pipeline complet sur l'extrait de test (La Défense, ~10 s)
make web REGION=ci           # la carte sur http://localhost:5173
```

Pour essayer aussi les contributions, les comptes et la revue (il faut en plus PostgreSQL
avec PostGIS : `initdb` et `pg_ctl` dans le PATH, ou `PG_BIN`) :

```bash
make try                     # http://127.0.0.1:4470/ — Ctrl-C arrête tout
```

`make try` lance l'API sur une base jetable, remplie avec les données de test. Un compte
contributeur fictif est connecté d'office ; `?as=rev` passe sur le compte administrateur,
qui ouvre `/revue`.

### Toute la France métropolitaine

La France se construit par morceaux : les 22 anciennes régions (`fr-*` dans `regions.yaml`),
chacune découpée dans l'extrait France avec une marge de 480 m, puis fusionnées
(`pipeline/lacarte/merge.py`). Comptez quelques heures et 24 Go de mémoire ; la commande
reprend là où elle s'est arrêtée avec `--from parts --resume`, et s'arrête d'elle-même sous
50 Go libres (`LACARTE_MIN_FREE_GB`). Le contour de la France (la relation OSM de niveau 2,
mer territoriale comprise) est tiré du même extrait : les caméras de Monaco, de Genève ou de
Sarrebruck prises dans la marge sortent dès l'extraction, celles d'une jetée ou d'une plage
vont à la commune la plus proche à moins de 500 m (`rules/admin.yaml`).

```bash
curl -L -o data/france/src/france-latest.osm.pbf \
  https://download.geofabrik.de/europe/france-latest.osm.pbf
uv run lacarte contrib export --region france     # sur le serveur : la base suivie
make build REGION=france       # tuiles dans data/build/france/tiles
pmtiles extract https://build.protomaps.com/<YYYYMMDD>.pmtiles data/france/basemap/france-full.pmtiles \
  --region=<contour de la métropole, GeoJSON> --maxzoom=15
uv run lacarte basemap strip data/france/basemap/france-full.pmtiles data/basemap/france.pmtiles \
  --drop pois --names fr en --undrawn   # sans ce que le style ne dessine pas (rules/basemap.yaml)
uv run lacarte basemap check data/basemap/france.pmtiles   # fait par ce code ?
make web REGION=france
```

Le fond de carte a son propre identifiant, hors de celui de la construction : `strip`
l'écrit dans l'archive (le code de `pipeline/lacarte/basemap.py`, `rules/basemap.yaml`, les
options et l'en-tête de l'archive source). Un changement du fond ne demande pas de
reconstruire, ni l'inverse ; après un changement de `basemap.py` ou de `rules/basemap.yaml`,
`check` refuse l'ancienne archive et le déploiement s'arrête : refaites le `strip`.

### Toute l'Île-de-France

Comptez environ 16 minutes sur un portable à 8 cœurs.

```bash
curl -L -o data/src/ile-de-france-latest.osm.pbf \
  https://download.geofabrik.de/europe/france/ile-de-france-latest.osm.pbf
B=https://data.geopf.fr/telechargement/download/ADMIN-EXPRESS-COG-CARTO/ADMIN-EXPRESS-COG-CARTO_4-0__GEOPARQUET_WGS84G_FRA_2026-01-01
for f in commune arrondissement_municipal departement; do   # communes IGN, 133 Mo
  curl -L --create-dirs -o data/src/admin-express-2026/$f.parquet $B/$f.parquet; done
make build REGION=idf        # tuiles dans data/build/idf/tiles, contrôles dans qa/out/idf
pmtiles extract https://build.protomaps.com/<YYYYMMDD>.pmtiles data/basemap/idf-full.pmtiles \
  --bbox=1.44,48.12,3.56,49.24 --maxzoom=15   # le fond de carte, auto-hébergé
uv run lacarte basemap strip data/basemap/idf-full.pmtiles data/basemap/idf.pmtiles \
  --drop pois --names fr en --undrawn
uv run lacarte basemap check data/basemap/idf.pmtiles
make web REGION=idf
```

Les régions sont déclarées dans `regions.yaml` ; les valeurs par défaut et les règles de
classement, chacune avec son identifiant et sa justification, dans `rules/`.

## Contribuer

Une caméra manque, est mal placée ou n'existe plus ? Elle se corrige dans OpenStreetMap :
la carte est reconstruite à partir d'OSM. Pour le code et les signalements, voir
[CONTRIBUTING.md](CONTRIBUTING.md). Pour une faille de sécurité, voir [SECURITY.md](SECURITY.md).

## Limites

Les zones et les distances sont des **estimations**, calculées à partir des données d'OSM et
d'hypothèses optiques : ce n'est ni un constat qu'une caméra filme un lieu, ni un avis
juridique sur sa conformité. Une caméra absente d'OSM n'apparaît pas sur la carte.

## Licences et crédits

- Code : [AGPL-3.0-or-later](LICENSE).
- Données dérivées (tuiles, fichiers intermédiaires) : [ODbL 1.0](LICENSE-DATA),
  © les contributeurs d'OpenStreetMap.
- Contributions faites sur le site : CC0, pour que la couche puisse être publiée sous ODbL.
- Communes, arrondissements et départements : IGN – Admin Express COG Carto, édition du
  1er janvier 2026, Licence Ouverte 2.0.
- Codes postaux (la recherche) : La Poste – Base officielle des codes postaux, mise à jour du
  8 décembre 2026, Licence Ouverte 2.0.
- Catalogue des caméras (`catalogue/`) : [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/),
  tiré des fiches techniques des fabricants et des appels d'offres publics des communes,
  chaque ligne avec sa source.
- Blasons des communes et des départements (hors dépôt) : Wikimedia Commons, chaque image sous la
  licence de son fichier (domaine public, CC0, CC BY ou CC BY-SA), réduite et pixelisée ; la liste
  est sur la page « Sources et licences » du site.
- Blasons que Commons ne donne pas (hors dépôt) : dessins d'[Armorial de France](https://armorialdefrance.fr/),
  réduits et pixellisés, **usage non commercial**. Ils ne sont sous aucune des licences ci-dessus
  (ni ODbL, ni CC, ni AGPL) et ne figurent dans aucun export de données. Une ligne de
  `rules/blasons.yaml` les retire tous.
- Fond de carte : [Protomaps](https://protomaps.com) (données OSM, ODbL), glyphes Noto Sans
  (SIL OFL 1.1) et icônes tangrams (MIT) de `basemaps-assets`. Rendu par
  [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause).
- Polices de l'interface : Archivo (SIL OFL 1.1) et Special Elite (Apache 2.0), modifiées
  (voir [`web/src/theme/fonts/README.md`](web/src/theme/fonts/README.md)). Le site sert
  toutes les notices tierces à `/licences.txt`.
- Fixtures de test (`tests/fixtures/`) : extrait OSM et extrait du fond Protomaps sur
  La Défense (ODbL), communes IGN découpées (Licence Ouverte 2.0), contributions inventées ;
  extrait du registre (`tests/fixtures/registre/` : contrats, avis, arrêtés et subventions sous
  Licence Ouverte 2.0, couches de carte de Mions sous ODbL).
- Sources consultées : les données, le wiki et taginfo d'OSM, les fiches des fabricants, les
  normes et la documentation des bibliothèques. Aucun code, texte ni jeu de données d'autres
  projets de cartographie des caméras n'est lu ni repris.

Imaginé par lagayayuya.

## Héberger une instance

`deploy/` contient les scripts d'un déploiement auto-hébergé (Caddy, PostgreSQL et PostGIS,
une API Python), réglés uniquement par des variables d'environnement : voir
[`deploy/deploy.env.example`](deploy/deploy.env.example). Rien du serveur n'est écrit dans
le dépôt.

`deploy/deploy.sh` demande, avant de rien construire ni envoyer, les tuiles de la région
(`data/build/<région>/tiles`) et son fond de carte (`data/basemap/<région>.pmtiles`), fait
par le code en place : `uv run lacarte basemap check`, sinon refaites le `strip` (plus haut).
Le registre, ses drones et son graphe ne sont construits, envoyés et servis qu'avec
`SITE_INDEX=on` ; sans ce réglage (le défaut, celui du site public), le déploiement n'en
demande, n'en construit ni n'en sert rien, et le fichier Caddy reste le même.

**Les pages écrites.** Après la construction du site, `lacarte-pages ecrire` écrit une page par
département et par commune d'au moins cinq caméras, les pages de texte, les images de partage,
`sitemap.xml` et `robots.txt` ; elles partent avec la version et reviennent avec elle
(`deploy/rollback.sh`). Les calculs et les dessins restent dans `data/pages/<région>` : le
déploiement suivant ne refait que ce qui a changé. Prévenir les moteurs des adresses changées
(IndexNow) est une commande à part, jamais lancée par un déploiement :
`uv run lacarte-pages prevenir --region <région> --site https://<adresse>` (`--essai` dit lesquelles
sans rien envoyer).

**Changer d'adresse.** `PREVIEW_HOST` prend la nouvelle, `OLD_HOSTS` garde l'ancienne : elle et
son `www` redirigent alors vers la même page de la nouvelle, tant qu'elle y figure. L'URI de
retour des applications OSM est à ajouter avant ; les clés d'accès de l'équipe, liées au nom du
site, sont à oublier (`uv run lacarte accounts forget-keys <pseudonyme>`) et à refaire.

**Hors ligne : l'arrêt d'urgence.** Une personne qui garde une commune hors ligne garde aussi,
dans son navigateur, le programme qui ouvre le site sans réseau (`/sw.js`). S'il se révélait
mauvais, `deploy/offline.sh stop` le retire en une commande, sans construction ni déploiement :
à leur visite suivante avec du réseau, les navigateurs l'effacent, avec les communes gardées ;
les envois en attente restent. `deploy/offline.sh start` le rend, `deploy/offline.sh status` dit
lequel est servi.

- **Comptes.** On entre avec son compte OpenStreetMap (OAuth 2.0 avec PKCE, portée
  `openid` ; le jeton est révoqué aussitôt et seul l'identifiant OSM numérique est gardé). Les
  comptes à mot de passe (administration, revue) se gèrent en ligne de commande :
  `uv run lacarte accounts --help`. Un mot de passe ne passe jamais en argument.
- **Applications OSM.** Une application confidentielle par serveur OSM (test et réel), avec
  l'URI de retour `https://<votre hôte>/api/osm/callback`. Leurs identifiants vont dans
  l'environnement du déploiement, jamais dans le dépôt.
- **Publication sur OSM.** Seulement si la personne le choisit, sous son propre compte OSM.
  Seules partent ses observations faites sur place, une fois acceptées une à une par la revue
  et appliquées par une construction : `rules/publish.yaml`.
- **Contributions acceptées.** Elles entrent à la construction suivante :
  `uv run lacarte contrib export` écrit `data/contrib/<région>.jsonl`, que l'étape `apply`
  applique (`rules/contributions.yaml`).
