import { expect, it } from "vitest";
import { cropColors } from "./gardenPlanScene";
import {
  applySeasonAction,
  checkPlacement,
  earnsFit,
  familyLine,
  finalSeasonState,
  firstTry,
  initialSeasonState,
  repeatLabel,
  seasonAreas,
  seasonColors,
  seasonDescription,
  seasonTimeline,
} from "./seasonScene";

function run() {
  const states = [initialSeasonState];
  for (const { action } of seasonTimeline()) states.push(applySeasonAction(states.at(-1)!, action));
  return states;
}

it("flags the first try with the app's own rotation check: nightshade, grown here in 2026", () => {
  expect(checkPlacement(firstTry.crop, firstTry.area)).toEqual({ family: "nightshade", year: 2026 });
  expect(repeatLabel(checkPlacement(firstTry.crop, firstTry.area)!)).toBe("Nightshade again");
  // The in-ground bed grew tomatoes in 2024, still inside the three-season window.
  expect(checkPlacement("tomato", "ground")).toEqual({ family: "nightshade", year: 2024 });
});

it("ends on a plan where nothing repeats, and only plants with a family earn Fits", () => {
  for (const area of seasonAreas) expect(checkPlacement(area.plan, area.id), area.id).toBeUndefined();
  expect(seasonAreas.filter((area) => earnsFit(area.plan, area.id)).map((area) => area.id)).toEqual(["bed-1", "bed-2", "ground"]);
  expect(familyLine("basil")).toEqual({ long: "Herb · no family", short: "No family" });
  expect(familyLine("tomato").long).toBe("Nightshade");
});

it("plays from an empty sheet to the final plan, flagging once and moving the tomato", () => {
  const states = run();
  const last = states.at(-1)!;
  const final = finalSeasonState();
  expect({ ...last, fits: [...last.fits].sort() }).toEqual({ ...final, fits: [...final.fits].sort(), moved: "bed-2" });
  const timeline = seasonTimeline();
  expect(timeline.every((event, index) => index === 0 || event.at >= timeline[index - 1].at)).toBe(true);
  expect(timeline.at(-1)!.at).toBeLessThanOrEqual(12_000);
  // The history is complete before the first try lands.
  const placed = states.findIndex((state) => Object.keys(state.plan).length > 0);
  expect(states[placed].years).toBe(3);
  // The flag shows on Raised bed 1 with the tomato there, and the check read 2024 and 2025 first.
  const flagged = states.find((state) => state.flag)!;
  expect(flagged.flag).toMatchObject({ area: "bed-1", family: "nightshade", year: 2026 });
  expect(flagged.plan).toEqual({ "bed-1": "tomato" });
  expect(states.map((state) => state.scan).filter((scan) => scan !== null)).toEqual([0, 1]);
  // The step cards light 01, 02, 03 in turn, then all show as done.
  const actives = states.map((state) => state.active).filter((active, index, all) => index === 0 || active !== all[index - 1]);
  expect(actives).toEqual([0, 1, 2, null]);
});

it("keeps the Garden Plan section's plant colours and gives Bean its own", () => {
  for (const crop of Object.keys(cropColors) as (keyof typeof cropColors)[]) expect(seasonColors[crop]).toEqual(cropColors[crop]);
  expect(Object.values(cropColors)).not.toContainEqual(seasonColors.bean);
});

it("uses the Garden Plan section's planting as the 2026 season", () => {
  expect(seasonAreas.map((area) => area.history[2])).toEqual(["tomato", "lettuce", "basil", "marigold", "carrot"]);
});

it("describes the sheet for screen readers", () => {
  expect(seasonDescription()).toBe(
    "Sample rotation sheet for the backyard, 2024 to 2026. Tomato in Raised bed 1 is flagged nightshade again: it grew here in 2026. "
    + "The 2027 plan: Carrot in Raised bed 1, Tomato in Raised bed 2, Basil in Pot 1, Marigold in Pot 2, Bean in In-ground bed.",
  );
});
