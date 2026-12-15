import { inferPlantCropFamily, plantingCropFamilyLabels, type PlantingCropFamily, type PlantingRecord } from "@/lib/gardenWorkspace";
import { plantSwatches, type PlantColors } from "@/lib/planAppearance";
import { latestFamilyYear, recentFamilies, recentHistory, repeatedFamily } from "@/lib/seasonPlanner";
import { cropColors, type CropId } from "./gardenPlanScene";

/**
 * The landing page's Season Planner showcase (ADR-0089): the backyard from the Garden Plan
 * section with three seasons of planting history, and the timed sequence that plans 2027.
 * A tomato placed in Raised bed 1 is flagged by the app's own rotation check, moves to a bed
 * that rested from nightshades, and the rest of the plan fills in. The data is fixed and never
 * follows the demo workspace.
 */

export type SeasonCrop = CropId | "bean";

const cropNames: Record<SeasonCrop, string> = {
  tomato: "Tomato", lettuce: "Lettuce", basil: "Basil", marigold: "Marigold", carrot: "Carrot", bean: "Bean",
};
export const cropName = (crop: SeasonCrop) => cropNames[crop];
/** The crop family the app would infer for the plant, as the plant form does. */
export const cropFamily = (crop: SeasonCrop): PlantingCropFamily => inferPlantCropFamily(cropNames[crop]);
/** What a plant without a rotation family is, so the sheet can say why it is never flagged. */
const familyFreeKind: Partial<Record<SeasonCrop, string>> = { basil: "Herb", marigold: "Flower" };

/**
 * The family line under a plant. Long on wide screens ("Herb · no family"); short where the
 * sheet is narrow ("No family").
 */
export function familyLine(crop: SeasonCrop) {
  const family = cropFamily(crop);
  if (family !== "other") return { long: plantingCropFamilyLabels[family], short: plantingCropFamilyLabels[family] };
  return { long: `${familyFreeKind[crop] ?? "Plant"} · no family`, short: "No family" };
}

/**
 * Colours from the plan's own palette (ADR-0076). The five plants of the Garden Plan section keep
 * the colours they have there; Bean takes a swatch none of them uses.
 */
export const seasonColors: Record<SeasonCrop, PlantColors> = { ...cropColors, bean: plantSwatches.teal };

export const PLAN_YEAR = 2027;
export const HISTORY_YEARS = [2024, 2025, 2026] as const;

export type SeasonArea = {
  id: string;
  name: string;
  kind: string;
  /** What it grew in 2024, 2025, and 2026. 2026 is the planting drawn in the Garden Plan section. */
  history: [SeasonCrop, SeasonCrop, SeasonCrop];
  /** Where the 2027 plan ends. */
  plan: SeasonCrop;
};

export const seasonAreas: SeasonArea[] = [
  { id: "bed-1", name: "Raised bed 1", kind: "Raised bed", history: ["lettuce", "bean", "tomato"], plan: "carrot" },
  { id: "bed-2", name: "Raised bed 2", kind: "Raised bed", history: ["bean", "carrot", "lettuce"], plan: "tomato" },
  { id: "pot-1", name: "Pot 1", kind: "Pot", history: ["basil", "basil", "basil"], plan: "basil" },
  { id: "pot-2", name: "Pot 2", kind: "Pot", history: ["marigold", "marigold", "marigold"], plan: "marigold" },
  { id: "ground", name: "In-ground bed", kind: "In-ground bed", history: ["tomato", "lettuce", "carrot"], plan: "bean" },
];

/** The first try: a tomato where tomatoes grew last season. The rotation check flags it. */
export const firstTry = { crop: "tomato" as SeasonCrop, area: "bed-1" };

/** The sample's planting records, shaped like the app's, so the app's rotation functions read them. */
export const sampleGarden: { plantings: PlantingRecord[] } = {
  plantings: seasonAreas.flatMap((area) => area.history.map((crop, index) => ({
    id: `${area.id}-${HISTORY_YEARS[index]}`,
    commonName: cropNames[crop],
    plantType: cropNames[crop],
    plantingDate: `${HISTORY_YEARS[index]}-04-15`,
    cropFamily: cropFamily(crop),
    quantity: 1,
    growingAreaId: area.id,
    isActive: false,
  }))),
};

export type RotationRepeat = { family: PlantingCropFamily; year: number };

/**
 * The app's own three-season rotation check (ADR-0025) on the sample: the family the crop
 * repeats in the area, and the last season the area grew it. Undefined when it fits.
 */
export function checkPlacement(crop: SeasonCrop, areaId: string): RotationRepeat | undefined {
  const history = recentHistory(sampleGarden, areaId, PLAN_YEAR);
  const family = repeatedFamily({ cropFamily: cropFamily(crop) }, recentFamilies(history));
  if (!family) return undefined;
  return { family, year: latestFamilyYear(history, family)! };
}

export const repeatLabel = (repeat: RotationRepeat) => `${plantingCropFamilyLabels[repeat.family]} again`;
export const repeatReason = (repeat: RotationRepeat) => `grew here in ${repeat.year}`;
/** A plant with a known family that passes the check earns a "Fits" tag; herbs and flowers have no family to rest. */
export const earnsFit = (crop: SeasonCrop, areaId: string) => cropFamily(crop) !== "other" && !checkPlacement(crop, areaId);

export type SeasonState = {
  /** How many history columns show, 0 to 3. */
  years: number;
  /** The step card that is lit, or null when none is. */
  active: number | null;
  /** The history cell of the first try's area being read, by column. */
  scan: number | null;
  /** The 2027 plan so far, by area. */
  plan: Record<string, SeasonCrop>;
  /** The area a plant just moved into, so it glides in from the row above. */
  moved: string | null;
  /** The repeat the check found for the first try, while it shows. */
  flag: (RotationRepeat & { area: string }) | null;
  /** Areas whose plant shows "Fits". */
  fits: string[];
  finished: boolean;
};

export type SeasonAction =
  | { type: "year"; index: number }
  | { type: "step"; step: number }
  | { type: "place"; area: string; crop: SeasonCrop }
  | { type: "scan"; index: number | null }
  | { type: "flag"; area: string; repeat: RotationRepeat }
  | { type: "move"; from: string; to: string }
  | { type: "fit"; area: string }
  | { type: "finish" };

export const initialSeasonState: SeasonState = { years: 0, active: 0, scan: null, plan: {}, moved: null, flag: null, fits: [], finished: false };

export function applySeasonAction(state: SeasonState, action: SeasonAction): SeasonState {
  switch (action.type) {
    case "year": return { ...state, years: Math.max(state.years, action.index + 1) };
    case "step": return { ...state, active: action.step };
    case "place": return { ...state, plan: { ...state.plan, [action.area]: action.crop } };
    case "scan": return { ...state, scan: action.index };
    case "flag": return { ...state, scan: null, flag: { ...action.repeat, area: action.area } };
    case "move": {
      const { [action.from]: crop, ...rest } = state.plan;
      return { ...state, flag: null, moved: action.to, plan: { ...rest, [action.to]: crop } };
    }
    case "fit": return { ...state, fits: state.fits.includes(action.area) ? state.fits : [...state.fits, action.area] };
    case "finish": return { ...state, active: null, finished: true };
  }
}

export type TimedSeasonAction = { at: number; action: SeasonAction };

const YEAR_GAP_MS = 600;
const SCAN_GAP_MS = 400;
const PLANT_GAP_MS = 450;

/**
 * The whole sequence, about 11 seconds: the history fills in, the first try is flagged by the
 * rotation check, then it moves to the first area where it fits and the rest of the plan follows.
 */
export function seasonTimeline(): TimedSeasonAction[] {
  const events: TimedSeasonAction[] = [];
  const add = (at: number, action: SeasonAction) => events.push({ at, action });

  // 01: the three seasons fill in one column at a time.
  HISTORY_YEARS.forEach((_, index) => add(400 + index * YEAR_GAP_MS, { type: "year", index }));

  // 02: the first try lands, the check reads that row's seasons in order, and stops at the repeat.
  let at = 2400;
  add(at, { type: "step", step: 1 });
  add(at += 300, { type: "place", area: firstTry.area, crop: firstTry.crop });
  const repeat = checkPlacement(firstTry.crop, firstTry.area)!;
  const hit = HISTORY_YEARS.indexOf(repeat.year as (typeof HISTORY_YEARS)[number]);
  at += 200;
  for (let index = 0; index < hit; index += 1) add(at += SCAN_GAP_MS, { type: "scan", index });
  add(at += SCAN_GAP_MS, { type: "flag", area: firstTry.area, repeat });

  // 03: the plant moves to the first area where its family rested, then the rest of the plan follows.
  const home = seasonAreas.find((area) => area.plan === firstTry.crop)!;
  add(at += 2600, { type: "step", step: 2 });
  add(at += 300, { type: "move", from: firstTry.area, to: home.id });
  add(at += 800, { type: "fit", area: home.id });
  for (const area of seasonAreas.filter((candidate) => candidate.id !== home.id)) {
    add(at += PLANT_GAP_MS, { type: "place", area: area.id, crop: area.plan });
    if (earnsFit(area.plan, area.id)) add(at + 300, { type: "fit", area: area.id });
  }
  add(at += 700, { type: "finish" });
  return events.sort((a, b) => a.at - b.at);
}

/** Where the sequence ends: every season shown and every area planned, with nothing to check. */
export function finalSeasonState(): SeasonState {
  return {
    years: HISTORY_YEARS.length,
    active: null,
    scan: null,
    plan: Object.fromEntries(seasonAreas.map((area) => [area.id, area.plan])),
    moved: null,
    flag: null,
    fits: seasonAreas.filter((area) => earnsFit(area.plan, area.id)).map((area) => area.id),
    finished: true,
  };
}

/** The stage's accessible name: the history in short, the flag, and the plan it ends on. */
export function seasonDescription() {
  const first = seasonAreas.find((area) => area.id === firstTry.area)!;
  const repeat = checkPlacement(firstTry.crop, firstTry.area)!;
  const plan = seasonAreas.map((area) => `${cropNames[area.plan]} in ${area.name}`).join(", ");
  return `Sample rotation sheet for the backyard, ${HISTORY_YEARS[0]} to ${HISTORY_YEARS.at(-1)}. `
    + `${cropNames[firstTry.crop]} in ${first.name} is flagged ${repeatLabel(repeat).toLocaleLowerCase()}: it ${repeatReason(repeat)}. `
    + `The ${PLAN_YEAR} plan: ${plan}.`;
}
