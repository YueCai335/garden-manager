import { describe, expect, it } from "vitest";

import { createGarden, createGardenWorkspace, type CareEvent, type CareTask, type GardenWorkspace, type SeedSettings } from "./gardenWorkspace";
import {
  addSeedReminder, applySeedSettings, recordSowing, removeSeedReminder, seedCities, seedCropFor, seedCrops, seedRows,
  seedTimeline, seedYear, sowingPeriod, suggestedSeedCrops, undoSowing,
} from "./seedCalendar";

const city = (id: string) => seedCities.find((item) => item.id === id)!;
const crop = (id: string) => seedCrops.find((item) => item.id === id)!;
const settings: SeedSettings = { cityId: "montreal", shiftWeeks: 0, crops: ["tomato", "leek", "cucumber"] };
const workspace = (extra: Partial<GardenWorkspace> = {}): GardenWorkspace => ({ ...createGardenWorkspace("Backyard"), seedSettings: settings, ...extra });
const task = (extra: Partial<CareTask> = {}): CareTask => ({ id: "t", type: "sowing", dueDate: "2027-03-28", note: "", targetScope: "all-gardens", plantName: "Tomato", ...extra });
const event = (extra: Partial<CareEvent> = {}): CareEvent => ({ id: "e", type: "sowing", date: "2027-04-01", note: "", targetScope: "all-gardens", plantName: "Tomato", ...extra });
const row = (space: GardenWorkspace, id: string, today: string) => seedRows(space, space.seedSettings!, today).find((item) => item.crop.id === id)!;

describe("sowing periods (ADR-0090)", () => {
  // The two dates per city, checked against docs/seeds-page-plan.md section 4.2.
  it("uses the seven cities' measured dates", () => {
    expect(Object.fromEntries(seedCities.map(({ name, lastFrost, warmNights }) => [name, `${lastFrost} ${warmNights}`]))).toEqual({
      "Montréal": "05-09 05-23", "Québec City": "05-25 06-12", Ottawa: "05-17 05-29", Waterloo: "05-21 06-06",
      Toronto: "05-03 05-24", Winnipeg: "06-03 06-10", Vancouver: "04-15 05-24",
    });
  });

  it.each([
    ["onion", "2027-02-14", "2027-02-28"], ["leek", "2027-02-14", "2027-02-28"], ["broccoli", "2027-03-21", "2027-03-28"],
    ["cabbage", "2027-03-21", "2027-03-28"], ["lettuce", "2027-03-28", "2027-04-04"], ["eggplant", "2027-03-14", "2027-03-28"],
    ["pepper", "2027-03-14", "2027-03-28"], ["tomato", "2027-03-28", "2027-04-11"], ["cucumber", "2027-05-02", "2027-05-09"],
    ["zucchini", "2027-05-02", "2027-05-09"],
  ])("dates %s in Montréal", (id, from, to) => {
    expect(sowingPeriod(crop(id), city("montreal"), 0, 2027)).toEqual({ from, to });
  });

  it("gives every city and crop a period inside one spring, at the farthest shifts too", () => {
    for (const place of seedCities) for (const item of seedCrops) for (const shift of [-2, 0, 2]) {
      const { from, to } = sowingPeriod(item, place, shift, 2027);
      expect(from < to, `${place.name} ${item.name}`).toBe(true);
      expect(from >= "2027-01-01" && to <= "2027-06-30", `${place.name} ${item.name}: ${from} to ${to}`).toBe(true);
    }
  });

  it("moves with the garden's shift", () => {
    expect(sowingPeriod(crop("tomato"), city("montreal"), 1, 2027)).toEqual({ from: "2027-04-04", to: "2027-04-18" });
    expect(sowingPeriod(crop("tomato"), city("montreal"), -2, 2027)).toEqual({ from: "2027-03-14", to: "2027-03-28" });
  });
});

describe("compared with published calendars (docs/seeds-page-plan.md section 4.3)", () => {
  // First and last day each calendar gives. Québec City's names one day per crop.
  const published: Record<string, Record<string, [string, string?]>> = {
    montreal: { onion: ["03-01", "03-10"], leek: ["03-01", "03-10"], broccoli: ["04-01", "04-10"], cabbage: ["04-01", "04-10"], lettuce: ["04-11", "04-20"], eggplant: ["03-11", "03-20"], pepper: ["03-11", "03-31"], tomato: ["03-21", "04-20"], cucumber: ["05-11", "05-20"], zucchini: ["05-01", "05-10"] },
    "quebec-city": { onion: ["03-13"], leek: ["02-27"], broccoli: ["04-08"], cabbage: ["04-08"], lettuce: ["04-10"], eggplant: ["04-06"], pepper: ["04-06"], tomato: ["04-06"], cucumber: ["04-27"], zucchini: ["05-07"] },
    ottawa: { onion: ["03-03", "03-18"], leek: ["03-03", "03-18"], broccoli: ["04-01", "04-15"], lettuce: ["03-18", "04-01"], eggplant: ["03-18", "04-01"], pepper: ["03-03", "03-18"], tomato: ["03-18", "04-01"], cucumber: ["04-22", "04-29"], zucchini: ["04-22", "04-29"] },
    toronto: { onion: ["02-22", "03-08"], leek: ["02-22", "03-08"], broccoli: ["03-23", "04-06"], lettuce: ["03-08", "03-23"], eggplant: ["03-08", "03-23"], pepper: ["02-22", "03-08"], tomato: ["03-08", "03-23"], cucumber: ["04-13", "04-20"], zucchini: ["04-13", "04-20"] },
    winnipeg: { onion: ["03-11", "03-26"], leek: ["03-11", "03-26"], broccoli: ["04-09", "04-23"], lettuce: ["03-26", "04-09"], eggplant: ["03-26", "04-09"], pepper: ["03-11", "03-26"], tomato: ["03-26", "04-09"], cucumber: ["04-30", "05-07"] },
    vancouver: { onion: ["01-01", "03-31"], broccoli: ["03-01", "04-02"], cabbage: ["03-01", "04-02"], lettuce: ["03-01", "04-02"], eggplant: ["04-01", "04-20"], pepper: ["03-01", "04-20"], tomato: ["03-01", "04-20"], cucumber: ["05-01", "05-12"], zucchini: ["04-12", "05-10"] },
  };
  const days = (later: string, earlier: string) => (Date.parse(later) - Date.parse(earlier)) / 86_400_000;

  it("stays within a week for 46 of 55 pairs, and the nine others are the known late ones", () => {
    const gaps = Object.entries(published).flatMap(([cityId, crops]) => Object.entries(crops).map(([cropId, [first, last = first]]) => {
      const { from, to } = sowingPeriod(crop(cropId), city(cityId), 0, 2027);
      const [start, end] = [`2027-${first}`, `2027-${last}`];
      return [`${cityId} ${cropId}`, from > end ? days(from, end) : to < start ? -days(start, to) : 0] as const;
    }));
    expect(gaps).toHaveLength(55);
    expect(Object.fromEntries(gaps.filter(([, gap]) => Math.abs(gap) > 7))).toEqual({
      "quebec-city tomato": 11, "quebec-city cucumber": 25, "quebec-city zucchini": 15,
      "ottawa cucumber": 9, "ottawa zucchini": 9, "toronto cucumber": 13, "toronto zucchini": 13,
      "winnipeg lettuce": 13, "winnipeg cucumber": 13,
    });
  });
});

describe("rows and their status", () => {
  it.each([
    ["2027-03-27", "soon"], ["2027-03-28", "now"], ["2027-04-11", "now"], ["2027-04-12", "past"],
  ])("on %s tomato is %s, with both ends included", (today, status) => {
    expect(row(workspace(), "tomato", today).status).toBe(status);
  });

  it("looks at next spring from July 1", () => {
    expect([seedYear("2027-06-30"), seedYear("2027-07-01"), seedYear("2027-12-23"), seedYear("2028-01-01")]).toEqual([2027, 2028, 2028, 2028]);
    expect(row(workspace(), "tomato", "2027-06-30")).toMatchObject({ from: "2027-03-28", status: "past" });
    expect(row(workspace(), "tomato", "2027-07-01")).toMatchObject({ from: "2028-03-28", status: "soon" });
  });

  it("sorts by date, whatever today is, and skips unknown crops and cities", () => {
    const order = (today: string) => seedRows(workspace(), { ...settings, crops: ["cucumber", "tomato", "fig", "leek"] }, today).map((item) => item.crop.id);
    expect(order("2027-01-05")).toEqual(["leek", "tomato", "cucumber"]);
    expect(order("2027-05-05")).toEqual(["leek", "tomato", "cucumber"]);
    expect(seedRows(workspace(), { ...settings, cityId: "atlantis" }, "2027-01-05")).toEqual([]);
  });

  it("reads sowing records from the workspace and every garden, showing the earliest of this spring", () => {
    const garden = { ...createGarden("Front"), id: "front", careEvents: [event({ id: "g", date: "2027-03-20", targetScope: "garden", plantName: "番茄" })] };
    const space = workspace({ careEvents: [event(), event({ id: "old", date: "2026-04-02" })], gardens: [garden], selectedGardenId: "front" });
    expect(row(space, "tomato", "2027-05-01")).toMatchObject({ status: "sown", sownOn: "2027-03-20" });
    expect(row(space, "leek", "2027-05-01").status).toBe("past");
  });

  it("ignores another care type, another spring, and a record without a known name", () => {
    const space = workspace({ careEvents: [event({ type: "planting" }), event({ id: "a", date: "2026-04-01" }), event({ id: "b", plantName: "Tomatillo" }), event({ id: "c", plantName: undefined })] });
    expect(row(space, "tomato", "2027-04-02").status).toBe("now");
  });

  it("matches whole names only", () => {
    expect(seedCropFor(" Tomatoes ")?.id).toBe("tomato");
    expect(seedCropFor("茄子")?.id).toBe("eggplant");
    expect(seedCropFor("番茄")?.id).toBe("tomato");
    for (const name of ["Tomatillo", "Peppermint", "", undefined]) expect(seedCropFor(name)).toBeUndefined();
  });

  it("covers whole months and places a date between them", () => {
    const { months, position } = seedTimeline([{ from: "2027-03-14", to: "2027-03-28" }, { from: "2027-05-02", to: "2027-05-09" }]);
    expect(months).toEqual(["2027-03-01", "2027-04-01", "2027-05-01"]);
    expect(position("2027-03-01")).toBe(0);
    expect(position("2027-06-01")).toBe(100);
    expect(position("2027-02-01")).toBeLessThan(0);
  });
});

describe("reminders and records", () => {
  const today = "2027-04-02";

  it("adds one reminder on the first day, and takes it away again", () => {
    const base = workspace();
    const reminded = addSeedReminder(base, row(base, "cucumber", today), "r1");
    expect(reminded.careTasks).toEqual([{ id: "r1", type: "sowing", dueDate: "2027-05-02", note: "", targetScope: "all-gardens", plantName: "Cucumber" }]);
    expect(addSeedReminder(reminded, row(reminded, "cucumber", today), "r2")).toBe(reminded);
    expect(removeSeedReminder(reminded, row(reminded, "cucumber", today)).careTasks).toEqual([]);
  });

  it("completes the open reminder when sown, and undo puts it back", () => {
    const base = workspace({ careTasks: [task({ plantCount: 6 })] });
    const { workspace: sown, sowing } = recordSowing(base, row(base, "tomato", today), today, "e1");
    expect(sown.careTasks).toEqual([]);
    expect(sown.careEvents).toEqual([event({ id: "e1", date: today, plantCount: 6 })]);
    expect(row(sown, "tomato", today)).toMatchObject({ status: "sown", sownOn: today });
    expect(undoSowing(sown, sowing)).toEqual(base);
  });

  it("completes a reminder that was made in a garden there", () => {
    const garden = { ...createGarden("Front"), id: "front", careTasks: [task({ targetScope: "garden" })] };
    const base = workspace({ gardens: [garden], selectedGardenId: "front" });
    const { workspace: sown, sowing } = recordSowing(base, row(base, "tomato", today), today, "e1");
    expect(sown.careEvents).toEqual([]);
    expect(sown.gardens[0]).toMatchObject({ careTasks: [], careEvents: [{ id: "e1", targetScope: "garden", plantName: "Tomato" }] });
    expect(undoSowing(sown, sowing)).toEqual(base);
  });

  it("writes a record when there is no reminder", () => {
    const base = workspace();
    const { workspace: sown, sowing } = recordSowing(base, row(base, "tomato", today), today, "e1");
    expect(sown.careEvents).toEqual([event({ id: "e1", date: today })]);
    expect(undoSowing(sown, sowing)).toEqual(base);
  });
});

describe("changing the settings", () => {
  const cucumber = task({ id: "c", plantName: "Cucumber", dueDate: "2027-05-02" });
  const dates = (space: GardenWorkspace) => space.careTasks.map(({ dueDate }) => dueDate);

  it("moves reminders that are still ahead to the new first day", () => {
    const base = workspace({ careTasks: [cucumber] });
    expect(dates(applySeedSettings(base, { ...settings, shiftWeeks: 1 }, "2027-04-02"))).toEqual(["2027-05-09"]);
    expect(dates(applySeedSettings(base, { ...settings, cityId: "ottawa" }, "2027-04-02"))).toEqual(["2027-05-08"]);
  });

  it("leaves a due reminder and a date the gardener changed", () => {
    const base = workspace({ careTasks: [task(), { ...cucumber, dueDate: "2027-05-04" }] });
    expect(dates(applySeedSettings(base, { ...settings, shiftWeeks: 1 }, "2027-04-02"))).toEqual(["2027-03-28", "2027-05-04"]);
  });

  it("never moves a reminder into the past", () => {
    const base = workspace({ careTasks: [cucumber] });
    expect(dates(applySeedSettings(base, { ...settings, shiftWeeks: -2 }, "2027-04-25"))).toEqual(["2027-04-25"]);
  });

  it("only saves when nothing about the dates changed", () => {
    const base = workspace({ careTasks: [cucumber] });
    const next = applySeedSettings(base, { ...settings, crops: ["leek"] }, "2027-04-02");
    expect(next.careTasks).toBe(base.careTasks);
    expect(next.seedSettings?.crops).toEqual(["leek"]);
  });

  it("suggests what grows now and what the coming spring's plan holds", () => {
    const planting = { id: "p", growingAreaId: "a", cropFamily: "nightshade" as const, plantingDate: "2026-05-20", isActive: true, commonName: "Tomatoes" };
    const garden = {
      ...createGarden("Front"),
      plantings: [planting, { ...planting, id: "q", commonName: "Leek", isActive: false }],
      seasonPlans: [
        { id: "s", seasonYear: 2027, plantings: [{ id: "x", growingAreaId: "a", cropFamily: "other" as const, commonName: "Lettuce" }] },
        { id: "o", seasonYear: 2026, plantings: [{ id: "y", growingAreaId: "a", cropFamily: "other" as const, commonName: "Onion" }] },
      ],
    } as Parameters<typeof suggestedSeedCrops>[0][number];
    expect(suggestedSeedCrops([garden], "2026-12-23")).toEqual(["lettuce", "tomato"]);
    expect(suggestedSeedCrops([createGarden("Empty")], "2026-12-23")).toEqual([]);
  });
});
