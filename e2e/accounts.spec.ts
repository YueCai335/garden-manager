import { expect, test, type Browser, type Page } from "@playwright/test";
import { openWorkspace } from "./workspace";

const trialKeys = ["sun-aware-garden-planner:server-workspace-id:v1", "sun-aware-garden-planner:garden-workspace:v1"];
const saved = (page: Page) => page.getByText("All changes saved", { exact: true });
const accountButton = (page: Page, email: string) => page.locator(`summary[aria-label="Account: ${email}"]`);

async function signIn(page: Page, choice: string) {
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Keep your gardens" }).getByRole("button", { name: "Continue with Google" }).click();
  await page.getByRole("link", { name: choice }).click();
}
async function loadDemo(page: Page) {
  await openWorkspace(page);
  await page.getByRole("button", { name: "Load demo garden" }).click();
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
}
async function newBrowser(browser: Browser) {
  return (await browser.newContext({ baseURL: "http://localhost:3100" })).newPage();
}
const storedKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("sun-aware-garden-planner:")));

test("gardens saved to an account open in a second browser and stay closed to everyone else", async ({ page, browser }) => {
  await loadDemo(page);
  const trialId = await page.evaluate((key) => localStorage.getItem(key), trialKeys[0]);
  await page.goto("/care");
  await signIn(page, "ana@example.com");

  // The gardener comes back to the page they left.
  await expect(page).toHaveURL(/\/care$/);
  await page.getByRole("alertdialog", { name: /Save this garden to your account/ }).getByRole("button", { name: "Save to my account" }).click();
  await expect(saved(page)).toBeVisible();
  await expect(accountButton(page, "ana@example.com")).toBeVisible();
  expect((await storedKeys(page)).filter((key) => trialKeys.includes(key))).toEqual([]);
  // The old ID no longer opens the gardens.
  expect((await page.request.get(`http://127.0.0.1:8100/workspaces/${trialId}`)).status()).toBe(404);

  const second = await newBrowser(browser);
  await openWorkspace(second);
  await signIn(second, "ana@example.com");
  await expect(second.getByRole("link", { name: "Open Demo Garden" })).toBeVisible();

  const stranger = await newBrowser(browser);
  await stranger.addInitScript(({ key, id }) => localStorage.setItem(key, id), { key: trialKeys[0], id: trialId! });
  await openWorkspace(stranger);
  await expect(stranger.getByRole("heading", { name: "Workspace not found" })).toBeVisible();

  // Signing out leaves nothing of the account in the browser.
  await accountButton(page, "ana@example.com").click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Load demo garden" })).toBeVisible();
  expect((await storedKeys(page)).filter((key) => /account|workspace/.test(key))).toEqual([]);
  await second.context().close();
  await stranger.context().close();
});

test("an account with gardens leaves this browser's trial gardens alone", async ({ page, browser }) => {
  const first = await newBrowser(browser);
  await openWorkspace(first);
  await signIn(first, "ben@example.com");
  // Nothing was tried here, so there is nothing to ask.
  await expect(first.getByRole("button", { name: "Load demo garden" })).toBeVisible();
  await expect(first.getByRole("alertdialog")).toHaveCount(0);
  await first.getByRole("button", { name: "Load demo garden" }).click();
  await expect(saved(first)).toBeVisible();
  expect((await storedKeys(first)).filter((key) => trialKeys.includes(key))).toEqual([]);

  await loadDemo(page);
  const trialId = await page.evaluate((key) => localStorage.getItem(key), trialKeys[0]);
  await signIn(page, "ben@example.com");
  await expect(saved(page)).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await accountButton(page, "ben@example.com").click();
  await expect(page.getByText(/This browser also has gardens you made without an account/)).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), trialKeys[0])).toBe(trialId);
  await first.context().close();
});

test("an expired sign-in keeps the edit and saves it after signing in again", async ({ page }) => {
  await openWorkspace(page);
  await signIn(page, "cleo@example.com");
  await page.getByRole("button", { name: "Load demo garden" }).click();
  await expect(saved(page)).toBeVisible();
  await page.goto("/seeds");
  await page.route("**/workspaces/*", (route) => route.request().method() === "PUT"
    ? route.fulfill({ status: 401, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: "{}" }) : route.continue());
  await page.getByLabel("City").selectOption({ label: "Montréal" });
  await page.getByRole("checkbox", { name: "Tomato" }).check();
  await page.getByRole("button", { name: /^Show my/ }).click();
  await expect(page.getByText(/Your latest changes are kept in this browser/)).toBeVisible();
  await page.unroute("**/workspaces/*");
  await page.getByRole("button", { name: "Sign in again" }).click();
  await page.getByRole("link", { name: "cleo@example.com" }).click();

  await expect(page).toHaveURL(/\/seeds$/);
  await expect(saved(page)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Change vegetables" })).toBeVisible();
  expect((await storedKeys(page)).filter((key) => key.includes("account-draft"))).toEqual([]);
});

test("a cancelled or failed sign-in changes nothing", async ({ page }) => {
  await loadDemo(page);
  await signIn(page, "Cancel");
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
  await expect(page.getByText(/Sign-in did not finish/)).toHaveCount(0);
  await signIn(page, "Broken sign-in");
  await expect(page.getByText(/Sign-in did not finish/)).toBeVisible();
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
});

test("deleting the account removes its gardens, also on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loadDemo(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await signIn(page, "dan@example.com");
  await page.getByRole("button", { name: "Save to my account" }).click();
  await expect(saved(page)).toBeVisible();
  await accountButton(page, "dan@example.com").click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "Delete account" }).click();
  await page.getByRole("alertdialog", { name: "Delete your account?" }).getByRole("button", { name: "Delete account and gardens" }).click();
  await expect(page.getByText("Your account and its gardens were deleted.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Load demo garden" })).toBeVisible();
});
