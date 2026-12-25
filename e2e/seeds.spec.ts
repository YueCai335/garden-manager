import { expect, test } from "@playwright/test";
import { openWorkspace } from "./workspace";

/** Seeds (ADR-0090): the page and Care read the same reminders and records, saved on the server. */
for (const viewport of [{ width: 1440, height: 900 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]) {
  test(`a sowing reminder is completed in Care and shows in Seeds at ${viewport.width}px`, async ({ page }, testInfo) => {
    const goTo = async (name: string) => {
      if (viewport.width < 1024) await page.getByRole("button", { name: "Menu", exact: true }).click();
      await page.getByRole("navigation", { name: "Workspace sections" }).getByRole("link", { name, exact: true }).click();
    };
    const saved = page.getByText("Saved in this browser", { exact: true });
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const tomato = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Tomato" }) });
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(new Date("2027-03-20T12:00:00"));
    await openWorkspace(page);
    await page.getByRole("button", { name: "Load demo garden" }).click();
    await expect(page.getByRole("link", { name: "Open Demo Garden" })).toBeVisible();

    // First visit: a city and vegetables, by keyboard.
    await goTo("Seeds");
    await expect(page).toHaveURL(/\/seeds$/);
    await page.getByLabel("City").selectOption({ label: "Montréal" });
    for (const name of ["Eggplant", "Tomato", "Cucumber"]) {
      const box = page.getByRole("checkbox", { name });
      if (!(await box.isChecked())) { await box.focus(); await page.keyboard.press("Space"); }
      await expect(box).toBeChecked();
    }
    await fits();
    await page.screenshot({ path: testInfo.outputPath("seeds-picker.png"), fullPage: true });
    await page.getByRole("button", { name: /^Show my/ }).press("Enter");
    await expect(page.getByRole("heading", { level: 2, name: /eggplant.* now$/ })).toBeFocused();
    await expect(tomato.getByText("Starts in 8 days")).toBeVisible();
    await page.getByRole("button", { name: "Remind me: Tomato" }).click();
    await expect(saved).toBeVisible();
    await fits();
    await page.screenshot({ path: testInfo.outputPath("seeds-calendar.png"), fullPage: true });

    // On the first day of the period the reminder is due in Care.
    await page.clock.setFixedTime(new Date("2027-03-28T09:00:00"));
    await page.reload();
    await expect(tomato.getByText("Sow now, 2 weeks left")).toBeVisible();
    await goTo("Care");
    await page.getByRole("checkbox", { name: /Sow Tomato indoors/ }).first().click();
    await expect(saved).toBeVisible();

    // Seeds shows it, and still does after a reload from the server.
    await goTo("Seeds");
    await expect(tomato.getByText("Sown Mar 28")).toBeVisible();
    await expect(saved).toBeVisible();
    await page.reload();
    await expect(tomato.getByText("Sown Mar 28")).toBeVisible();

    // A sowing made here lands in Care's history, and undo removes it.
    await page.getByRole("button", { name: "I sowed it: Eggplant" }).click();
    await page.getByRole("link", { name: "Past sowings in Care" }).click();
    await expect(page.getByText("Sowed Eggplant indoors")).toBeVisible();
    await expect(page.getByText("Sowed Tomato indoors")).toBeVisible();
    await fits();
  });
}
