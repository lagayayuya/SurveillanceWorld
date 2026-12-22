// The breadcrumb's places, one rule for every panel (the camera's, the commune's, the
// département's; the shell draws them): the département, the commune, the municipal
// arrondissement by its number after its city (« Paris › 9e »). A city that is its own
// département (Paris) is written once, as the département, whose panel lists its
// arrondissements. Pure (tests/go-crumbs.test.ts).
import { parentCommune, shortPlace } from "../arrondissements.ts";

export type PlaceStep = { label: string; dep?: string; insee?: string };

export type PlaceNames = {
  /** The place's code: a commune's or an arrondissement's (5 characters), a département's. */
  code: string;
  name: string | null;
  /** Its département's code and name, its city's name (an arrondissement's). */
  dep: string | null;
  depName: string | null;
  cityName?: string | null;
};

export function placeSteps(p: PlaceNames): PlaceStep[] {
  if (p.code.length < 5) return [{ label: p.name ?? p.code, dep: p.code }];
  const steps: PlaceStep[] = [];
  if (p.dep) steps.push({ label: p.depName ?? p.dep, dep: p.dep });
  const city = parentCommune(p.code);
  const cityName = city === p.code ? p.name : (p.cityName ?? null);
  const own = shortPlace(p.name ?? p.code);
  // « 9e » after « Paris »: the city's name is not said twice.
  const number = cityName && own.startsWith(`${cityName} `) ? own.slice(cityName.length + 1) : own;
  if (!(p.depName && p.depName === cityName)) steps.push({ label: cityName ?? city, insee: city });
  if (city !== p.code) steps.push({ label: number, insee: p.code });
  return steps;
}
