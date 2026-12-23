import cityDates from "./seedCityDates.json";
import { completeCareTask, careEventForTask, undoCareTaskCompletion, updateCareOwner, type CareOwner } from "./careViews";
import { addDays, type CareEvent, type CareTask, type Garden, type GardenWorkspace, type SeedSettings } from "./gardenWorkspace";

/**
 * The Seeds calendar (ADR-0090). A sowing period is the day a seedling can go outside minus the
 * weeks it grows indoors. Everything here is a fixed rule over committed data: no request, no AI.
 */

export type SeedCity = { id: string; name: string; /** MM-DD */ lastFrost: string; /** MM-DD */ warmNights: string };
export const seedCities: readonly SeedCity[] = cityDates.cities;

export type SeedCrop = {
  id: string;
  name: string;
  /** Cool-season seedlings stand a frost; warm-season ones wait for nights of 10 °C. */
  group: "cool" | "warm";
  /** Fewest and most weeks indoors. */
  weeks: readonly [number, number];
  aliases: readonly string[];
};

/** Weeks and season group: Rutgers NJAES FS787, table 3 (zucchini is its "Squash" row). */
export const seedCrops: readonly SeedCrop[] = [
  { id: "onion", name: "Onion", group: "cool", weeks: [10, 12], aliases: ["onion", "onions", "洋葱"] },
  { id: "leek", name: "Leek", group: "cool", weeks: [10, 12], aliases: ["leek", "leeks", "韭葱"] },
  { id: "broccoli", name: "Broccoli", group: "cool", weeks: [6, 7], aliases: ["broccoli", "西兰花"] },
  { id: "cabbage", name: "Cabbage", group: "cool", weeks: [6, 7], aliases: ["cabbage", "cabbages", "卷心菜"] },
  { id: "lettuce", name: "Lettuce", group: "cool", weeks: [5, 6], aliases: ["lettuce", "生菜"] },
  { id: "eggplant", name: "Eggplant", group: "warm", weeks: [8, 10], aliases: ["eggplant", "eggplants", "aubergine", "茄子"] },
  { id: "pepper", name: "Pepper", group: "warm", weeks: [8, 10], aliases: ["pepper", "peppers", "bell pepper", "hot pepper", "chili pepper", "辣椒", "甜椒", "彩椒"] },
  { id: "tomato", name: "Tomato", group: "warm", weeks: [6, 8], aliases: ["tomato", "tomatoes", "cherry tomato", "番茄", "西红柿"] },
  { id: "cucumber", name: "Cucumber", group: "warm", weeks: [2, 3], aliases: ["cucumber", "cucumbers", "黄瓜"] },
  { id: "zucchini", name: "Zucchini", group: "warm", weeks: [2, 3], aliases: ["zucchini", "zucchinis", "courgette", "summer squash", "西葫芦"] },
];

/** The crop a whole name stands for ("Tomatoes", "番茄"); a partial match is never a guess. */
export function seedCropFor(name: string | undefined) {
  const normalized = name?.trim().toLowerCase();
  return normalized ? seedCrops.find(({ aliases }) => aliases.includes(normalized)) : undefined;
}

/** From July 1 the page looks at next spring. A sowing record belongs to a spring by the same rule. */
export function seedYear(date: string) {
  const year = Number(date.slice(0, 4));
  return date.slice(5) <= "06-30" ? year : year + 1;
}

export type SowingPeriod = { from: string; to: string };
export function sowingPeriod(crop: SeedCrop, city: SeedCity, shiftWeeks: number, year: number): SowingPeriod {
  const outside = addDays(`${year}-${crop.group === "cool" ? city.lastFrost : city.warmNights}`, shiftWeeks * 7);
  return { from: addDays(outside, -7 * crop.weeks[1]), to: addDays(outside, -7 * crop.weeks[0]) };
}

export type SeedStatus = "soon" | "now" | "past" | "sown";
export type SeedRow = SowingPeriod & {
  crop: SeedCrop;
  status: SeedStatus;
  /** The earliest sowing record of this spring. */
  sownOn?: string;
  /** The earliest open sowing task, wherever it was made. */
  reminder?: { task: CareTask; owner: CareOwner };
};

type CareSource = Pick<GardenWorkspace, "careEvents" | "careTasks" | "gardens">;

function sowingRecords(workspace: CareSource) {
  const events: CareEvent[] = [...workspace.careEvents];
  const tasks: { task: CareTask; owner: CareOwner }[] = workspace.careTasks.map((task) => ({ task, owner: { ownerScope: "workspace" } }));
  for (const garden of workspace.gardens) {
    events.push(...garden.careEvents);
    tasks.push(...garden.careTasks.map((task) => ({ task, owner: { ownerScope: "garden" as const, gardenId: garden.id } })));
  }
  return { events: events.filter(({ type }) => type === "sowing"), tasks: tasks.filter(({ task }) => task.type === "sowing") };
}

/** One row per chosen crop, earliest first. The order never depends on today, so rows stay put. */
export function seedRows(workspace: CareSource, settings: SeedSettings, today: string): SeedRow[] {
  const city = seedCities.find(({ id }) => id === settings.cityId);
  if (!city) return [];
  const year = seedYear(today);
  const { events, tasks } = sowingRecords(workspace);
  return seedCrops.filter(({ id }) => settings.crops.includes(id)).map((crop): SeedRow => {
    const period = sowingPeriod(crop, city, settings.shiftWeeks, year);
    const sownOn = events.filter((event) => seedCropFor(event.plantName) === crop && seedYear(event.date) === year).map(({ date }) => date).sort()[0];
    const reminder = tasks.filter(({ task }) => seedCropFor(task.plantName) === crop && seedYear(task.dueDate) === year)
      .sort((a, b) => a.task.dueDate.localeCompare(b.task.dueDate))[0];
    const status = sownOn ? "sown" : today < period.from ? "soon" : today > period.to ? "past" : "now";
    return { crop, ...period, status, ...(sownOn ? { sownOn } : {}), ...(reminder ? { reminder } : {}) };
  }).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}

/** The months the rows cover, and where a date falls between them, from 0 to 100. */
export function seedTimeline(rows: Pick<SeedRow, "from" | "to">[]) {
  const starts = rows.map(({ from }) => from).sort();
  const ends = rows.map(({ to }) => to).sort();
  const from = `${starts[0].slice(0, 7)}-01`;
  const months: string[] = [];
  let month = from;
  while (month <= ends[ends.length - 1]) {
    months.push(month);
    month = `${addDays(month, 31).slice(0, 7)}-01`;
  }
  const start = Date.parse(from), length = Date.parse(month) - start;
  return { months, position: (date: string) => (Date.parse(date) - start) / length * 100 };
}

/** Crops already growing in the gardens or planned for the coming spring, for the first visit. */
export function suggestedSeedCrops(gardens: Garden[], today: string) {
  const year = seedYear(today);
  const names = gardens.flatMap((garden) => [
    ...garden.plantings.filter(({ isActive }) => isActive),
    ...(garden.seasonPlans ?? []).filter(({ seasonYear }) => seasonYear === year).flatMap(({ plantings }) => plantings),
  ]).flatMap(({ plantType, commonName }) => [seedCropFor(plantType) ?? seedCropFor(commonName)]);
  return seedCrops.filter((crop) => names.includes(crop)).map(({ id }) => id);
}

const workspaceOwner: CareOwner = { ownerScope: "workspace" };

/** "Remind me": one workspace task on the first day of the period. */
export function addSeedReminder(workspace: GardenWorkspace, row: SeedRow, id: string): GardenWorkspace {
  if (row.reminder) return workspace;
  const task: CareTask = { id, type: "sowing", dueDate: row.from, note: "", targetScope: "all-gardens", plantName: row.crop.name };
  return { ...workspace, careTasks: [...workspace.careTasks, task] };
}

export function removeSeedReminder(workspace: GardenWorkspace, row: SeedRow): GardenWorkspace {
  const { reminder } = row;
  if (!reminder) return workspace;
  return updateCareOwner(workspace, reminder.owner, (records) => ({ ...records, careTasks: records.careTasks.filter(({ id }) => id !== reminder.task.id) }));
}

/** What "I sowed it" wrote, so it can be taken back while the page is open. */
export type SeedSowing = { eventId: string; owner: CareOwner; task?: CareTask };

/** "I sowed it": completes the crop's open reminder, or writes a record when there is none. */
export function recordSowing(workspace: GardenWorkspace, row: SeedRow, today: string, eventId: string): { workspace: GardenWorkspace; sowing: SeedSowing } {
  if (row.reminder) {
    const { task, owner } = row.reminder;
    return {
      workspace: updateCareOwner(workspace, owner, (records) => completeCareTask(records, task, careEventForTask(task, today, owner, eventId))),
      sowing: { eventId, owner, task },
    };
  }
  const event: CareEvent = { id: eventId, type: "sowing", date: today, note: "", targetScope: "all-gardens", plantName: row.crop.name };
  return { workspace: { ...workspace, careEvents: [...workspace.careEvents, event] }, sowing: { eventId, owner: workspaceOwner } };
}

export function undoSowing(workspace: GardenWorkspace, { eventId, owner, task }: SeedSowing): GardenWorkspace {
  return updateCareOwner(workspace, owner, (records) => task
    ? undoCareTaskCompletion(records, task, eventId)
    : { ...records, careEvents: records.careEvents.filter(({ id }) => id !== eventId) });
}

/**
 * Saves the settings. A changed city or shift also moves the reminders this page made: workspace
 * tasks that are still ahead and still on the old first day. A date the gardener edited stays.
 */
export function applySeedSettings(workspace: GardenWorkspace, settings: SeedSettings, today: string): GardenWorkspace {
  const next = { ...workspace, seedSettings: settings };
  const before = workspace.seedSettings;
  if (!before || (before.cityId === settings.cityId && before.shiftWeeks === settings.shiftWeeks)) return next;
  const moved = new Map<string, string>();
  const after = new Map(seedRows(workspace, { ...settings, crops: before.crops }, today).map((row) => [row.crop.id, row]));
  for (const { crop, from, reminder } of seedRows(workspace, before, today)) {
    const target = after.get(crop.id);
    if (!target || !reminder || reminder.owner.ownerScope !== "workspace" || reminder.task.dueDate !== from || from <= today) continue;
    moved.set(reminder.task.id, target.from < today ? today : target.from);
  }
  return moved.size ? { ...next, careTasks: next.careTasks.map((task) => moved.has(task.id) ? { ...task, dueDate: moved.get(task.id)! } : task) } : next;
}
