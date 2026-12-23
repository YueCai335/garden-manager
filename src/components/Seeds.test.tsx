import { existsSync } from "node:fs";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GardenWorkspace } from "@/test/WorkspaceHarness";
import { resetTestRouter } from "@/test/router";
import { createDemoGardenWorkspace, GARDEN_WORKSPACE_STORAGE_KEY, type GardenWorkspace as Workspace, type SeedSettings } from "@/lib/gardenWorkspace";
import { seedCrops } from "@/lib/seedCalendar";

// ADR-0090: the Seeds page on March 20, 2027 in Montréal, unless a test moves the date.
const settings: SeedSettings = { cityId: "montreal", shiftWeeks: 0, crops: ["leek", "eggplant", "pepper", "tomato"] };
const setToday = (date: string) => vi.setSystemTime(new Date(`${date}T12:00:00`));
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); setToday("2027-03-20"); });
afterEach(() => vi.useRealTimers());

function openSeeds(change: Partial<Workspace> = { seedSettings: settings }) {
  localStorage.setItem(GARDEN_WORKSPACE_STORAGE_KEY, JSON.stringify({ ...createDemoGardenWorkspace(), careEvents: [], careTasks: [], ...change }));
  resetTestRouter("/seeds");
  render(<GardenWorkspace />);
}
const saved = () => JSON.parse(localStorage.getItem(GARDEN_WORKSPACE_STORAGE_KEY)!) as Workspace;
const row = (name: string) => within(screen.getByRole("heading", { level: 3, name }).closest("li")!);

describe("Seeds", () => {
  it("has a photo file for every vegetable", () => {
    for (const { id } of seedCrops) expect(existsSync(`public/seeds/${id}.webp`), id).toBe(true);
  });

  it("asks for a city and vegetables first, then shows the calendar", async () => {
    openSeeds({});
    const user = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "What do you grow?" })).toBeInTheDocument();
    // The sample garden grows tomatoes, so that box starts ticked.
    expect(screen.getByRole("checkbox", { name: "Tomato" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Leek" })).not.toBeChecked();
    await user.click(screen.getByRole("checkbox", { name: "Leek" }));
    await user.click(screen.getByRole("button", { name: /^Show my/ }));
    expect(screen.getByLabelText("City")).toHaveAccessibleDescription("Choose city.");
    expect(saved().seedSettings).toBeUndefined();

    await user.selectOptions(screen.getByLabelText("City"), "Ottawa");
    await user.click(screen.getByRole("button", { name: /^Show my/ }));
    expect(saved().seedSettings).toMatchObject({ cityId: "ottawa", shiftWeeks: 0, crops: expect.arrayContaining(["leek", "tomato"]) });
    expect(screen.getByRole("region", { name: "Sowing calendar" })).toBeInTheDocument();
    expect(document.activeElement).toBe(document.getElementById("seeds-heading"));
  });

  it("does not save an empty choice", async () => {
    openSeeds({ seedSettings: { ...settings, crops: ["leek"] } });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Change vegetables" }));
    await user.click(screen.getByRole("checkbox", { name: "Leek" }));
    await user.click(screen.getByRole("button", { name: "Show my vegetables" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose at least one vegetable.");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(saved().seedSettings?.crops).toEqual(["leek"]);
    expect(row("Leek").getByText("Ended 3 weeks ago")).toBeInTheDocument();
  });

  it("says what is past, open, and still to come, in words and by date order", async () => {
    openSeeds();
    expect(await screen.findByRole("heading", { level: 2, name: "Sow eggplant and pepper now" })).toBeInTheDocument();
    expect(screen.getByText("Next: tomato, in 8 days")).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Leek", "Eggplant", "Pepper", "Tomato"]);
    expect(row("Leek").getByText("Ended 3 weeks ago")).toBeInTheDocument();
    expect(row("Eggplant").getByText("Sow now, 8 days left")).toBeInTheDocument();
    expect(row("Eggplant").getByText("Sow indoors Mar 14 to Mar 28")).toBeInTheDocument();
    expect(row("Tomato").getByText("Starts in 8 days")).toBeInTheDocument();
    expect(screen.getByText("Today")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Past sowings in Care" })).toHaveAttribute("href", "/care?view=history&type=sowing");
  });

  it.each([
    ["2027-03-28", "Sow these 3 now", "Sow now, last day", true],
    ["2027-05-20", "Nothing to sow today", "Ended 8 weeks ago", false],
    ["2027-12-23", "Nothing to sow today", "Starts in 12 weeks", false],
  ])("on %s shows “%s”", async (today, title, eggplant, line) => {
    setToday(today);
    openSeeds();
    expect(await screen.findByRole("heading", { level: 2, name: title })).toBeInTheDocument();
    expect(row("Eggplant").getByText(eggplant)).toBeInTheDocument();
    expect(Boolean(screen.queryByText("Today"))).toBe(line);
  });

  it("records a sowing, keeps the keyboard on the button, and undoes it", async () => {
    openSeeds();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "I sowed it: Pepper" }));
    expect(saved().careEvents).toEqual([expect.objectContaining({ type: "sowing", plantName: "Pepper", date: "2027-03-20", targetScope: "all-gardens" })]);
    expect(row("Pepper").getByText("Sown Mar 20")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Sow eggplant now" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo: Pepper sown" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(saved().careEvents).toEqual([]);
    expect(screen.getByRole("button", { name: "I sowed it: Pepper" })).toHaveFocus();
  });

  it("adds one reminder to Care and takes it away", async () => {
    openSeeds();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Remind me: Tomato" }));
    expect(saved().careTasks).toEqual([expect.objectContaining({ type: "sowing", plantName: "Tomato", dueDate: "2027-03-28" })]);
    await user.click(screen.getByRole("button", { name: /^✓ In Care: Tomato/ }));
    expect(saved().careTasks).toEqual([]);
  });

  it("moves the dates and the reminder with the city and the garden's shift", async () => {
    openSeeds();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Remind me: Tomato" }));
    await user.selectOptions(screen.getByLabelText("My garden is"), "1 week later");
    expect(row("Tomato").getByText("Sow indoors Apr 4 to Apr 18")).toBeInTheDocument();
    expect(saved().careTasks[0].dueDate).toBe("2027-04-04");
    await user.selectOptions(screen.getByLabelText("City"), "Vancouver");
    expect(row("Leek").getByText("Sow indoors Jan 28 to Feb 11")).toBeInTheDocument();
    expect(saved().seedSettings).toEqual({ ...settings, cityId: "vancouver", shiftWeeks: 1 });
  });

  it("offers no undo for a sowing from an earlier visit", async () => {
    openSeeds({ seedSettings: settings, careEvents: [{ id: "e", type: "sowing", date: "2027-03-15", note: "", targetScope: "all-gardens", plantName: "Peppers" }] });
    expect(within((await screen.findByText("Sown Mar 15")).closest("li")!).queryByRole("button")).not.toBeInTheDocument();
  });

  it("asks to create a garden first when there is no workspace", async () => {
    cleanup();
    localStorage.clear();
    resetTestRouter("/seeds");
    render(<GardenWorkspace />);
    expect(await screen.findByRole("button", { name: "Load demo garden" })).toBeInTheDocument();
  });
});
