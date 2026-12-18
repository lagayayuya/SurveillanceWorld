// The register's blocks at the end of a commune's or a département's panel (with the index only:
// index-flag.ts; commune.ts asks them only then): the « manque » block (gap.ts), the two doors
// (drones in 3D, the place's page in the register) and, for a département, « Les N communes, dans
// the registre ». Punk, as before the panels' redesign: commune.ts puts them in a data-ui="punk"
// container (go-registre), styled by theme/punk/area.css. Figures from the département's file
// (placedata.ts), « non lu » for what it does not serve.
import { artDep, dansDep, type Etat, gapBlock, registreLien } from "../../gap.ts";
import { t } from "../../i18n.ts";
import { SITE_INDEX } from "../../index-flag.ts";
import {
  aCommune,
  actesCam,
  autOf,
  type DepFile,
  depuis,
  etatCam,
  euros,
  isArrondissement,
  loadDep,
  parentCommune,
  tops,
} from "../../placedata.ts";

/** What the map's tile says of the place: its cameras, its public ones (null: not read here). */
export type RegistreInput = {
  code: string;
  departement: boolean;
  depCode: string;
  /** The place's name as the panel writes it. */
  name: string;
  n: number | null;
  nPub: number | null;
  onAdd?: () => void;
};

function el(tag: string, cls = "", text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function door(href: string, v: string, k: string, drones = false): HTMLAnchorElement {
  const a = el("a", `rdoor${drones ? " dr" : ""}`) as HTMLAnchorElement;
  a.href = href;
  const words = el("span", "t");
  words.append(el("span", "v", v), el("span", "k", k));
  const arrow = el("span", "go", "→");
  arrow.setAttribute("aria-hidden", "true");
  a.append(words, arrow);
  return a;
}

function communeBlocks(input: RegistreInput, dep: DepFile | null): HTMLElement[] {
  const unit = parentCommune(input.code);
  const stats = dep?.stats.communes[unit];
  const parentNom = isArrondissement(input.code)
    ? (dep?.communes[unit]?.nom ?? input.name.replace(/ \d+(er|e) Arrondissement$/i, ""))
    : input.name;
  // An arrondissement's commune in the register: its map count is the register's, its split
  // unknown here.
  const own = unit === input.code;
  const out: HTMLElement[] = [
    gapBlock({
      lieu: aCommune(parentNom),
      carte: own ? input.n : (stats?.carte ?? null),
      publiques: own ? input.nPub : null,
      autres: own && input.n !== null && input.nPub !== null ? input.n - input.nPub : null,
      aut: autOf(stats?.cam_aut),
      etat: etatCam(dep, unit),
      onAdd: input.onAdd,
      registre: stats
        ? registreLien(parentNom, actesCam(dep, unit), `/registre/commune/${unit}`)
        : null,
    }),
  ];
  if (!stats) return out;
  const box = el("div", "doors");
  const drEtat: Etat = (stats.couverture_actes?.dr as Etat | undefined) ?? "non_lu";
  const dr = stats.dr ?? 0;
  const acts = actesCam(dep, unit);
  box.append(
    door(
      `/registre/commune/${unit}/carte`,
      dr === 0 && drEtat !== "lu"
        ? t("area.v3.door.drones_nl")
        : t("area.v3.door.drones", { n: dr }),
      t("area.v3.door.drones_k"),
      true,
    ),
    door(
      `/registre/commune/${unit}`,
      t("area.v3.door.registre"),
      acts === undefined
        ? t("area.v3.door.registre_k_nl")
        : t(acts.min ? "area.v3.door.registre_k_min" : "area.v3.door.registre_k", {
            eur: euros(stats.montant ?? 0),
            n: acts.n,
          }),
    ),
  );
  out.push(box);
  return out;
}

function departementBlocks(input: RegistreInput, dep: DepFile | null): HTMLElement[] {
  const { code } = input;
  const ds = dep?.stats.depStats;
  const an = dep ? depuis(dep) : null;
  const camLu = Boolean(dep && an !== null && ds?.cam !== undefined);
  const drC = ds?.dr_commune ?? 0;
  const drA = ds?.dr_autorite ?? 0;
  // A département not collected (no year of collection) has no drone count to say: « non lu ».
  const drLu = ds !== undefined && (drC > 0 || drA > 0 || an !== null);
  const nom = dep?.departement.nom ?? input.name;
  const out: HTMLElement[] = [];
  if (dep) {
    const all = el("a", "sheet-link go", t("area.v3.tops.all", { n: tops(dep).communes }));
    (all as HTMLAnchorElement).href = `/registre/communes?dep=${encodeURIComponent(code)}`;
    out.push(all);
  }
  out.push(
    gapBlock({
      lieu: dansDep(code, nom),
      carte: input.n,
      publiques: input.nPub,
      autres: input.n !== null && input.nPub !== null ? input.n - input.nPub : null,
      aut: autOf(ds?.cam_aut),
      // Every act of a département is its own: read when it is collected.
      etat: an !== null ? "lu" : "non_lu",
      onAdd: input.onAdd,
      registre: dep
        ? registreLien(
            artDep(code, nom),
            camLu ? { n: ds?.cam ?? 0, min: false } : undefined,
            `/registre/departement/${code}`,
            true,
          )
        : null,
    }),
  );
  if (dep && ds) {
    const box = el("div", "doors");
    box.append(
      door(
        `/registre/departement/${code}`,
        drLu ? t("area.v3.door.drones", { n: drC > 0 ? drC : drA }) : t("area.v3.door.drones_nl"),
        t("area.v3.door.drones_k"),
        true,
      ),
      door(
        `/registre/departement/${code}`,
        t("area.v3.door.registre"),
        ds.con === undefined
          ? t("area.v3.door.registre_k_nl")
          : t("area.v3.door.registre_k_dep", { eur: euros(ds.montant ?? 0), n: ds.con }),
      ),
    );
    out.push(box);
  }
  return out;
}

/** Fill the panel's register slot; nothing without the index (no file asked, nothing drawn). */
export async function fillRegistre(slot: HTMLElement, input: RegistreInput): Promise<void> {
  if (!SITE_INDEX) return;
  const dep = await loadDep(input.depCode).catch(() => null);
  slot.replaceChildren(
    ...(input.departement ? departementBlocks(input, dep) : communeBlocks(input, dep)),
  );
}
