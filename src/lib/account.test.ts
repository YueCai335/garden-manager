import { beforeEach, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ getSession: vi.fn(), exchangeCodeForSession: vi.fn(), signOut: vi.fn() }));
vi.mock("@supabase/auth-js", () => ({ AuthClient: class { getSession = auth.getSession; exchangeCodeForSession = auth.exchangeCodeForSession; signOut = auth.signOut; } }));
const RETURN_KEY = "sun-aware-garden-planner:sign-in-return:v1";
const load = () => import("./account");

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public");
  auth.exchangeCodeForSession.mockReset().mockResolvedValue({ error: null });
});

it("returns only to a page of this site after signing in", async () => {
  for (const [saved, expected] of [["/care?view=history", "/care?view=history"], ["//evil.test", "/gardens"], ["/\\evil.test", "/gardens"], ["https://evil.test", "/gardens"], [null, "/gardens"]] as const) {
    vi.resetModules();
    if (saved) sessionStorage.setItem(RETURN_KEY, saved);
    expect(await (await load()).finishSignIn("?code=abc")).toBe(expected);
  }
});

it("uses a sign-in code once and reports a failure but not a cancel", async () => {
  let account = await load();
  await Promise.all([account.finishSignIn("?code=abc"), account.finishSignIn("?code=abc")]);
  expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
  expect(account.takeAccountNotice()).toBeNull();

  vi.resetModules();
  account = await load();
  await account.finishSignIn("?error=access_denied");
  expect(account.takeAccountNotice()).toBeNull();

  vi.resetModules();
  auth.exchangeCodeForSession.mockResolvedValue({ error: new Error("used") });
  account = await load();
  await account.finishSignIn("?code=used");
  expect(account.takeAccountNotice()).toContain("Sign-in did not finish");
});

it("never sends an anonymous request once the account's session is gone", async () => {
  const fetch = vi.fn(async () => new Response("{}"));
  vi.stubGlobal("fetch", fetch);
  const account = await load();
  auth.getSession.mockResolvedValueOnce({ data: { session: { access_token: "t", user: { id: "ana" } } }, error: null });
  await account.restoreAccount();
  auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  await expect(account.apiFetch("https://api.test/workspaces/a")).rejects.toBeInstanceOf(account.AccountSessionError);
  expect(fetch).not.toHaveBeenCalled();
});

it("is off without both settings, even with a stored session", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
  const account = await load();
  localStorage.setItem(account.ACCOUNT_SESSION_STORAGE_KEY, "{}");
  expect(account.signInEnabled()).toBe(false);
  expect(account.hasStoredSession()).toBe(false);
});
