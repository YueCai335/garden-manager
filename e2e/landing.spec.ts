import { expect, test, type Page } from "@playwright/test";
import { workspaceHome } from "./workspace";

const hero = (page: Page) => page.locator("#landing-content section").first().locator("[data-render]");
const footer = (page: Page) => page.getByRole("contentinfo").locator("[data-render]");

test("the landing page waits on no API request and every entry point opens the app", async ({ page }) => {
  const apiRequests: string[] = [];
  page.on("request", (request) => { if (request.url().startsWith("http://127.0.0.1:8100")) apiRequests.push(request.url()); });
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // The landing frame has its own header, not the workspace navigation.
    await expect(page.getByRole("navigation", { name: "Workspace sections" })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await page.waitForLoadState("networkidle");
  // The only API traffic is the fire-and-forget prewarm that wakes the server (ADR-0079).
  expect(apiRequests.length).toBeGreaterThan(0);
  expect(new Set(apiRequests)).toEqual(new Set(["http://127.0.0.1:8100/health"]));

  await page.getByRole("banner").getByRole("link", { name: "Open app" }).click();
  await expect(page).toHaveURL(workspaceHome);
  // The app frame: its Gardens heading shows at every width (the phone width folds the navigation into Menu).
  await expect(page.getByRole("heading", { name: "Gardens", level: 1 })).toBeVisible();

  await page.goto("/");
  await page.getByRole("link", { name: "Open the app" }).click();
  await expect(page).toHaveURL(workspaceHome);

  // Each feature section opens its own app page.
  await page.goto("/");
  const features = page.getByRole("region", { name: "Features" });
  const tries = features.getByRole("link", { name: /^Try / });
  expect(await tries.evaluateAll((links) => links.map((link) => `${link.textContent} ${link.getAttribute("href")}`))).toEqual([
    "Try it /gardens", "Try it /notes", "Try it /season",
  ]);
  await features.getByRole("link", { name: "Try it" }).first().click();
  await expect(page).toHaveURL(workspaceHome);

  await page.goto("/");
  await features.getByRole("link", { name: "Try it" }).last().click();
  await expect(page).toHaveURL(/\/season$/);

  // Inside the app, the brand link returns to the landing page, and "Open app" leads back in.
  await page.getByRole("banner").getByRole("link", { name: "Garden Manager" }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/");
  await page.getByRole("banner").getByRole("link", { name: "Open app" }).click();
  await expect(page).toHaveURL(workspaceHome);
});

test("the hero and footer render the leaf photos with WebGL and never fall back to the stills", async ({ page }) => {
  const images: string[] = [];
  page.on("request", (request) => { if (request.url().includes("/landing/")) images.push(new URL(request.url()).pathname); });
  // A short window, so the footer starts well below the 300 px look-ahead.
  await page.setViewportSize({ width: 1440, height: 640 });
  await page.goto("/");
  await expect(hero(page)).toHaveAttribute("data-render", "webgl");
  await expect(hero(page).locator("canvas")).toHaveCSS("opacity", "1");
  // The footer photo waits until the footer comes near the viewport.
  await expect(footer(page)).toHaveAttribute("data-render", "loading");
  expect(images).not.toContain("/landing/footer-veins.webp");

  await page.getByRole("contentinfo").scrollIntoViewIfNeeded();
  await expect(footer(page)).toHaveAttribute("data-render", "webgl");
  // Lime circuit nodes sit on the strongest vein points, and the one nearest the pointer glows brightest.
  const nodes = footer(page).locator("svg g");
  await expect(nodes.first()).toBeAttached();
  const box = (await footer(page).boundingBox())!;
  const first = (await nodes.first().boundingBox())!;
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await expect.poll(async () => Number(await nodes.first().evaluate((node) => (node as SVGElement).style.opacity))).toBeGreaterThan(0.9);
  expect(first.y).toBeGreaterThanOrEqual(box.y - first.height);

  expect(images).toEqual(expect.arrayContaining(["/landing/hero-ridges.webp", "/landing/footer-veins.webp"]));
  // The footer never needs its still. The hero still is fetched once as the Garden Plan
  // showcase's texture (ADR-0084), not as a fallback for the hero.
  expect(images.filter((path) => path.includes("still"))).toEqual(["/landing/hero-still.webp"]);
  await expect(hero(page).locator("div").first()).not.toHaveCSS("background-image", /hero-still/);
});

test("without WebGL2 the bands show the pre-rendered stills, not a blank band", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type === "webgl2" ? null : (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof original;
  });
  const stills = Promise.all(["hero-still", "footer-still"].map((name) => page.waitForResponse((response) => response.url().endsWith(`/landing/${name}.webp`) && response.ok())));
  await page.goto("/");
  await expect(hero(page)).toHaveAttribute("data-render", "still");
  await expect(footer(page)).toHaveAttribute("data-render", "still");
  await expect(hero(page).locator("canvas")).toBeHidden();
  await page.getByRole("contentinfo").scrollIntoViewIfNeeded();
  await stills;
});

test("with reduced motion the bands show the stills and the AI Note lines do not animate", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(hero(page)).toHaveAttribute("data-render", "still");
  await expect(footer(page)).toHaveAttribute("data-render", "still");
  await expect(hero(page).locator("canvas")).toBeHidden();
  const background = await hero(page).locator("div").first().evaluate((element) => getComputedStyle(element).backgroundImage);
  expect(background).toContain("/landing/hero-still.webp");
  const animation = await page.getByRole("figure", { name: "AI Note example" }).locator("path").first().evaluate((path) => getComputedStyle(path).animationName);
  expect(animation).toBe("none");
});

test("the Garden Plan showcase builds once in view, stops on the finished plan, and Replay plays it again", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const section = page.getByRole("article", { name: "Draw your garden to scale" });
  const stage = section.getByRole("img", { name: /sample backyard/ });
  // It waits off screen, then plays once the stage scrolls into view.
  await expect(stage).toHaveAttribute("data-state", "building");
  await stage.scrollIntoViewIfNeeded();
  await expect(stage).toHaveAttribute("data-state", "exploded", { timeout: 15_000 });
  await expect(stage).toHaveAttribute("data-state", "finished", { timeout: 15_000 });
  await expect(section.getByText("One plan, from the whole garden down to every plant.")).toBeVisible();
  // The finished plan stays in the white stage and never widens the page.
  const paper = (await stage.boundingBox())!;
  const tags = await stage.getByText(/×\d+$/).evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
  expect(tags).toHaveLength(5);
  for (const tag of tags) {
    expect(tag.left).toBeGreaterThanOrEqual(paper.x);
    expect(tag.right).toBeLessThanOrEqual(paper.x + paper.width);
  }
  await section.getByRole("button", { name: "Replay" }).click();
  await expect(stage).toHaveAttribute("data-state", "building");
  await expect(stage).toHaveAttribute("data-state", "exploded", { timeout: 15_000 });
});

test("on a phone the Garden Plan showcase shows letter pins and a legend instead of full plant names", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const section = page.getByRole("article", { name: "Draw your garden to scale" });
  const stage = section.getByRole("img", { name: /sample backyard/ });
  await stage.scrollIntoViewIfNeeded();
  await expect(stage.getByText(/×\d+$/).first()).toBeHidden();
  const pins = await stage.getByText(/^[TLBMC]$/).evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
  expect(pins).toHaveLength(5);
  // No two pins overlap.
  for (const [index, pin] of pins.entries()) for (const other of pins.slice(index + 1)) {
    expect(pin.right <= other.left || other.right <= pin.left || pin.bottom <= other.top || other.bottom <= pin.top).toBe(true);
  }
  await expect(section.locator("li", { hasText: "Carrot ×12" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("with reduced motion the Garden Plan showcase shows the finished plan at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("img", { name: /sample backyard/ })).toHaveAttribute("data-state", "finished");
});

test("the AI Note showcase splits a sample note once in view, and a sample button plays another", async ({ page }) => {
  const noteRequests: string[] = [];
  page.on("request", (request) => { if (request.url().startsWith("http://127.0.0.1:8100") && !request.url().endsWith("/health")) noteRequests.push(request.url()); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const section = page.getByRole("article", { name: "Write one note, get reviewed records" });
  const stage = section.getByRole("img", { name: /^Sample note: “Watered the tomatoes/ });
  // It waits off screen, then plays once the stage scrolls into view.
  await expect(stage).toHaveAttribute("data-state", "ready");
  await stage.scrollIntoViewIfNeeded();
  await expect(stage).toHaveAttribute("data-state", "splitting", { timeout: 15_000 });
  // The note shows in full at once; nothing types out.
  await expect(stage.getByText("sprayed soap on the aphids at the allotment")).toBeVisible();
  await expect(stage).toHaveAttribute("data-state", "saved", { timeout: 15_000 });
  await expect(stage.getByText("Saved", { exact: true })).toHaveCount(3);
  await expect(stage.getByText("Completes “Water Backyard” · due today")).toBeVisible();
  // One wire per record, ending on its card inside the white stage.
  const wires = stage.locator("[data-part=wires] path");
  await expect(wires).toHaveCount(3);
  const box = (await stage.boundingBox())!;
  for (const wire of await wires.all()) {
    const bounds = (await wire.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(box.x);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(box.x + box.width);
  }

  await section.getByRole("button", { name: "Pruned the basil…" }).click();
  const basil = section.getByRole("img", { name: /^Sample note: “Pruned the basil/ });
  await expect(basil).toHaveAttribute("data-state", "ready");
  await expect(basil).toHaveAttribute("data-state", "saved", { timeout: 15_000 });
  await expect(basil.locator("[data-part=wires] path")).toHaveCount(2);
  // The samples are pre-recorded and never reach the API.
  expect(noteRequests).toEqual([]);
});

test("on a phone the AI Note showcase stacks its records under the note without wires", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const section = page.getByRole("article", { name: "Write one note, get reviewed records" });
  const stage = section.getByRole("img", { name: /^Sample note/ });
  await stage.scrollIntoViewIfNeeded();
  await expect(stage).toHaveAttribute("data-state", "saved");
  await expect(stage.locator("[data-part=wires]")).toBeHidden();
  const note = (await stage.getByText("AI Note", { exact: true }).boundingBox())!;
  const firstRecord = (await stage.getByText("Watering", { exact: true }).boundingBox())!;
  expect(firstRecord.y).toBeGreaterThan(note.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("the Season Planner showcase flags a repeated crop family once in view, then ends on a full plan", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const section = page.getByRole("article", { name: "Plan next season around crop rotation" });
  const sheet = section.getByRole("img", { name: /^Sample rotation sheet for the backyard/ });
  // It waits off screen, then plays once the stage scrolls into view.
  await expect(sheet).toHaveAttribute("data-state", "ready");
  await sheet.scrollIntoViewIfNeeded();
  await expect(sheet).toHaveAttribute("data-state", "flagged", { timeout: 15_000 });
  // The tomato on Raised bed 1 repeats 2026's nightshade; a wire links it to that season.
  const bed1 = sheet.locator("[data-area=bed-1]");
  await expect(bed1.getByText("Nightshade again", { exact: true })).toBeVisible();
  await expect(sheet.getByText("1 of 5 planned · 1 to check")).toBeVisible();
  // The wire is level (same row), so its end dot is what shows: it sits just past the 2026 cell.
  const end = sheet.locator("[data-part=wire] circle");
  await expect(end).toBeVisible();
  const flagged = (await bed1.locator("[data-year='2026']").boundingBox())!;
  const dot = (await end.boundingBox())!;
  expect(dot.x + dot.width / 2).toBeGreaterThanOrEqual(flagged.x + flagged.width);
  expect(dot.y).toBeGreaterThan(flagged.y);
  expect(dot.y + dot.height).toBeLessThan(flagged.y + flagged.height);

  await expect(sheet).toHaveAttribute("data-state", "finished", { timeout: 15_000 });
  await expect(sheet.getByText("5 of 5 planned")).toBeVisible();
  await expect(sheet.locator("[data-area=bed-2]").getByText("Tomato", { exact: true }).last()).toBeVisible();
  await expect(sheet.getByText("Fits", { exact: true })).toHaveCount(3);
  await expect(sheet.locator("[data-part=wire]")).toHaveCount(0);
  await expect(section.getByText("The rotation check is a rule, not a guess. It runs on your own planting history.")).toBeVisible();
});

test("on a phone the Season Planner shows a plan tile and one card per planting area", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const sheet = page.getByRole("article", { name: "Plan next season around crop rotation" }).getByRole("img", { name: /^Sample rotation sheet/ });
  await sheet.scrollIntoViewIfNeeded();
  await expect(sheet).toHaveAttribute("data-state", "finished");
  // The plan tile sits above the cards, and each card stacks under the one before.
  const tile = (await sheet.getByText("5 of 5 planned").boundingBox())!;
  const first = (await sheet.locator("[data-area=bed-1]").boundingBox())!;
  const second = (await sheet.locator("[data-area=bed-2]").boundingBox())!;
  expect(first.y).toBeGreaterThan(tile.y);
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
  // On a card, "Fits" says which family the bed rested from.
  await expect(sheet.locator("[data-area=bed-2]").getByText("· rested from nightshade")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("the landing page has a social preview and in-page section links", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /\/landing\/og\.jpg$/);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /care records/);
  const og = await page.request.get("/landing/og.jpg");
  expect(og.ok()).toBe(true);

  // The header links follow the season: plan, log, then plan the next season (ADR-0087).
  const site = page.getByRole("navigation", { name: "Site" });
  await expect(site.getByRole("link")).toHaveText(["Garden Plan", "AI Note", "Season Planner"]);
  // The links on the textured bands are white at medium weight, so they stay readable.
  await expect(site.getByRole("link", { name: "Garden Plan" })).toHaveCSS("font-weight", "500");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Architecture" })).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Architecture" })).toHaveCSS("font-weight", "500");
  await expect(page.getByRole("banner").getByRole("link", { name: "GitHub" })).toHaveAttribute("href", /github\.com/);

  await site.getByRole("link", { name: "AI Note" }).click();
  await expect(page).toHaveURL(/#ai-note$/);
  await expect(page.getByRole("heading", { name: "Write one note, get reviewed records" })).toBeInViewport();

  // The header stays in the window, turns into the glass bar, never covers the section heading, and marks the section.
  await site.getByRole("link", { name: "Season Planner" }).click();
  await expect(page).toHaveURL(/#season-planner$/);
  const header = (await page.getByRole("banner").boundingBox())!;
  const heading = (await page.getByRole("heading", { name: "Plan next season around crop rotation" }).boundingBox())!;
  expect(header.y).toBeGreaterThanOrEqual(0);
  expect(heading.y).toBeGreaterThanOrEqual(header.y + header.height);
  await expect(page.getByRole("banner")).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  // The bar is graded by the hero's own shader, not a separate flat color.
  await expect(page.getByRole("banner").locator("[data-render]")).toHaveAttribute("data-render", "webgl");
  await expect(site.getByRole("link", { name: "Season Planner" })).toHaveAttribute("aria-current", "location");
  await expect(site.locator("[aria-current]")).toHaveCount(1);
  // The section in view is a solid white pill; hovering another link gives it a translucent pill.
  await expect(site.getByRole("link", { name: "Season Planner" })).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await site.getByRole("link", { name: "Garden Plan" }).hover();
  await expect(site.getByRole("link", { name: "Garden Plan" })).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const openApp = page.getByRole("banner").getByRole("link", { name: "Open app" });
  await openApp.hover();
  await expect(openApp).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const architecture = page.getByRole("contentinfo").getByRole("link", { name: "Architecture" });
  await architecture.hover();
  await expect(architecture).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
});

test("on a phone the landing header keeps the brand, GitHub, and Open app on one row", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  const items = await page.getByRole("banner").locator("a").evaluateAll((links) => links
    .filter((link) => link.getClientRects().length > 0)
    .map((link) => { const box = link.getBoundingClientRect(); return { left: box.left, right: box.right, height: box.height }; }));
  expect(items).toHaveLength(3);
  for (let index = 1; index < items.length; index += 1) expect(items[index].left).toBeGreaterThanOrEqual(items[index - 1].right);
  expect(items.at(-1)!.right).toBeLessThanOrEqual(360);
  // The brand stays on one line.
  expect(items[0].height).toBeLessThan(40);
});
