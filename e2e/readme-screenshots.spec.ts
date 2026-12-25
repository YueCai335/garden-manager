import { expect, test } from "@playwright/test";
import { createSampleGardenWorkspace } from "../src/lib/gardenWorkspace";
import { planSurface } from "./areaHelpers";

/**
 * Refreshes the README screenshots in docs/screenshots from the demo garden.
 * It writes into the repository, so it runs only on request:
 *
 *   CAPTURE_README_SCREENSHOTS=1 npx playwright test e2e/readme-screenshots.spec.ts
 *
 * docs/screenshots/allocation-assistant.png is kept as a record of the archived
 * Allocation Assistant. Its entry left the app with ADR-0087, so it is no longer
 * captured here.
 */
test.skip(!process.env.CAPTURE_README_SCREENSHOTS, "Set CAPTURE_README_SCREENSHOTS=1 to refresh the README images.");
test.use({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });

test.beforeEach(async ({ page }) => {
  await page.route("**/ai/**", (route) => route.abort());
  // The Next.js development badge is not part of the product.
  await page.addInitScript(() => {
    addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "nextjs-portal { display: none !important; }";
      document.head.append(style);
    });
  });
  await page.addInitScript((value) => {
    if (!localStorage.getItem("sun-aware-garden-planner:garden-workspace:v1")) localStorage.setItem("sun-aware-garden-planner:garden-workspace:v1", JSON.stringify(value));
  }, createSampleGardenWorkspace());
});

test("Garden Plan", async ({ page }) => {
  await page.goto("/gardens/demo-garden/plan");
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
  await expect(planSurface(page)).toHaveAttribute("data-zooming", "false");
  await page.locator('[data-mode="wide"]').screenshot({ path: "docs/screenshots/garden-plan.png" });
});

test("Next Season rotation sheet", async ({ page }) => {
  await page.goto("/season?garden=demo-garden");
  const plans = page.getByRole("region", { name: "Planting plans" });
  await expect(plans.getByRole("group")).toHaveCount(3);
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
  await plans.screenshot({ path: "docs/screenshots/season-rotation.png" });
});

test("Seeds calendar", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-04-02T12:00:00"));
  await page.addInitScript(() => {
    const key = "sun-aware-garden-planner:garden-workspace:v1";
    const workspace = JSON.parse(localStorage.getItem(key)!);
    workspace.seedSettings ??= { cityId: "montreal", shiftWeeks: 0, crops: ["leek", "eggplant", "pepper", "lettuce", "tomato", "cucumber"] };
    localStorage.setItem(key, JSON.stringify(workspace));
  });
  await page.goto("/seeds");
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sow lettuce and tomato now" })).toBeVisible();
  await page.locator("main > div").last().screenshot({ path: "docs/screenshots/seeds-calendar.png" });
});
