import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GARDEN_WORKSPACE_STORAGE_KEY, createDemoGardenWorkspace, type GardenWorkspace } from "@/lib/gardenWorkspace";
import { ACCOUNT_SESSION_STORAGE_KEY } from "@/lib/account";
import { readAccountDraft, SERVER_WORKSPACE_STORAGE_KEY, writeAccountDraft } from "@/lib/accountStorage";
import { useWorkspaceSync } from "./useWorkspaceSync";

const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@supabase/auth-js", () => ({ AuthClient: class { getSession = auth.getSession; } }));

const session = { access_token: "token-1", user: { id: "ana", email: "ana@example.com" } };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const named = (name: string): GardenWorkspace => {
  const workspace = createDemoGardenWorkspace();
  return { ...workspace, gardens: workspace.gardens.map((garden, index) => index ? garden : { ...garden, name }) };
};
const server = (name: string, workspaceId = "account-ws", revision = 3) => ({ ...named(name), workspaceId, revision });
type Call = { method: string; path: string; token?: string; body?: { revision?: number; workspaceId: string; gardens: Array<{ name: string }> } };

/** Answers by "METHOD /path"; the last answer of a list repeats. */
function api(answers: Record<string, Array<() => Response>>) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    const method = init?.method ?? "GET";
    calls.push({ method, path, token: (init?.headers as Record<string, string>)?.Authorization, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const list = answers[`${method} ${path}`];
    if (!list) throw new Error(`No answer for ${method} ${path}`);
    return (list.length > 1 ? list.shift()! : list[0])();
  }));
  return calls;
}
const gardenName = (workspace?: GardenWorkspace) => workspace?.gardens[0].name;

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public");
  localStorage.setItem(ACCOUNT_SESSION_STORAGE_KEY, "{}");
  auth.getSession.mockReset().mockResolvedValue({ data: { session }, error: null });
});

describe("an account's workspace (ADR-0091)", () => {
  it("loads with the access token and never touches the trial gardens", async () => {
    localStorage.setItem(SERVER_WORKSPACE_STORAGE_KEY, "trial");
    const calls = api({ "GET /me/workspace": [() => reply(server("Account garden"))], "PUT /workspaces/account-ws": [() => reply(server("x", "account-ws", 4))] });
    const { result } = renderHook(() => useWorkspaceSync());
    await waitFor(() => expect(result.current.isSynced).toBe(true));
    act(() => result.current.setWorkspace(named("Edited")));
    await waitFor(() => expect(calls).toHaveLength(2));
    await waitFor(() => expect(result.current.isSynced).toBe(true));

    expect(calls.every((call) => call.token === "Bearer token-1")).toBe(true);
    expect(calls[1].body?.revision).toBe(3);
    expect(result.current.trialKept).toBe(true);
    expect(result.current.trialOffer).toBeUndefined();
    expect(localStorage.getItem(SERVER_WORKSPACE_STORAGE_KEY)).toBe("trial");
    expect(localStorage.getItem(GARDEN_WORKSPACE_STORAGE_KEY)).toBeNull();
  });

  it("keeps an edit when the session ends and saves it over the version it was made on", async () => {
    const calls = api({ "GET /me/workspace": [() => reply(server("Account garden"))], "PUT /workspaces/account-ws": [() => reply({}, 401), () => reply(server("Edited", "account-ws", 4))] });
    const first = renderHook(() => useWorkspaceSync());
    await waitFor(() => expect(first.result.current.isSynced).toBe(true));
    act(() => first.result.current.setWorkspace(named("Edited")));
    await waitFor(() => expect(first.result.current.syncState).toBe("signed-out"));
    expect(readAccountDraft("ana")).toMatchObject({ workspaceId: "account-ws", revision: 3 });
    first.unmount();

    const second = renderHook(() => useWorkspaceSync());
    await waitFor(() => expect(second.result.current.isSynced).toBe(true));
    expect(gardenName(second.result.current.workspace)).toBe("Edited");
    expect(calls.at(-1)?.body).toMatchObject({ revision: 3, gardens: [{ name: "Edited" }] });
    expect(readAccountDraft("ana")).toBeUndefined();
  });

  it("asks before a kept edit replaces a newer version", async () => {
    writeAccountDraft("ana", { workspaceId: "account-ws", revision: 2, workspace: named("Kept edit") });
    const calls = api({ "GET /me/workspace": [() => reply(server("Newer"))], "PUT /workspaces/account-ws": [() => reply(server("Kept edit", "account-ws", 4))] });
    const { result } = renderHook(() => useWorkspaceSync());
    await waitFor(() => expect(result.current.syncState).toBe("conflict"));
    expect(gardenName(result.current.workspace)).toBe("Kept edit");
    expect(calls).toHaveLength(1);
    act(() => result.current.keepLocalChanges());
    await waitFor(() => expect(result.current.isSynced).toBe(true));
    expect(calls[1].body?.revision).toBe(3);
  });

  it("offers the trial gardens to an empty account and forgets them only after the claim", async () => {
    localStorage.setItem(SERVER_WORKSPACE_STORAGE_KEY, "trial");
    localStorage.setItem(GARDEN_WORKSPACE_STORAGE_KEY, JSON.stringify(named("Old copy")));
    api({ "GET /me/workspace": [() => reply({}, 404)], "GET /workspaces/trial": [() => reply(server("Trial", "trial"))], "POST /workspaces/trial/claim": [() => reply({}, 500), () => reply(server("Trial", "trial"))] });
    const { result } = renderHook(() => useWorkspaceSync());
    await waitFor(() => expect(result.current.trialOfferOpen).toBe(true));
    expect(result.current.workspace).toBeUndefined();

    await act(async () => { await expect(result.current.acceptTrialOffer()).rejects.toThrow("still in this browser"); });
    expect(localStorage.getItem(SERVER_WORKSPACE_STORAGE_KEY)).toBe("trial");
    await act(() => result.current.acceptTrialOffer());
    expect(result.current.isSynced).toBe(true);
    expect(gardenName(result.current.workspace)).toBe("Trial");
    expect(localStorage.getItem(SERVER_WORKSPACE_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(GARDEN_WORKSPACE_STORAGE_KEY)).toBeNull();
  });

  it("saves gardens that never reached the server straight to the account", async () => {
    localStorage.setItem(GARDEN_WORKSPACE_STORAGE_KEY, JSON.stringify(named("Offline garden")));
    let imported: ReturnType<typeof server> | undefined;
    const answers: Record<string, Array<() => Response>> = { "GET /me/workspace": [() => reply({}, 404)] };
    const calls = api(new Proxy(answers, { get: (target, key: string) => target[key] ?? (key.endsWith("/import") ? [() => reply(imported = server("Offline garden", key.split("/")[2], 0))] : undefined) }));
    const { result } = renderHook(() => useWorkspaceSync());
    await waitFor(() => expect(result.current.trialOfferOpen).toBe(true));
    await act(() => result.current.acceptTrialOffer());
    await waitFor(() => expect(result.current.isSynced).toBe(true));
    expect(imported?.workspaceId).toMatch(/^local-/);
    expect(calls.at(-1)?.token).toBe("Bearer token-1");
    expect(localStorage.getItem(GARDEN_WORKSPACE_STORAGE_KEY)).toBeNull();
    expect(readAccountDraft("ana")).toBeUndefined();
  });

  it("keeps a declined offer available and the trial gardens in the browser", async () => {
    localStorage.setItem(SERVER_WORKSPACE_STORAGE_KEY, "trial");
    api({ "GET /me/workspace": [() => reply({}, 404)], "GET /workspaces/trial": [() => reply(server("Trial", "trial"))] });
    const first = renderHook(() => useWorkspaceSync());
    await waitFor(() => expect(first.result.current.trialOfferOpen).toBe(true));
    act(() => first.result.current.declineTrialOffer());
    first.unmount();
    const { result } = renderHook(() => useWorkspaceSync());
    await waitFor(() => expect(result.current.trialOffer).toBeDefined());
    expect(result.current.trialOfferOpen).toBe(false);
    expect(localStorage.getItem(SERVER_WORKSPACE_STORAGE_KEY)).toBe("trial");
  });

  it("opens the account's gardens when another device saved some first", async () => {
    localStorage.setItem(SERVER_WORKSPACE_STORAGE_KEY, "trial");
    api({ "GET /me/workspace": [() => reply({}, 404), () => reply(server("From the phone"))], "GET /workspaces/trial": [() => reply(server("Trial", "trial"))], "POST /workspaces/trial/claim": [() => reply({}, 409)] });
    const { result } = renderHook(() => useWorkspaceSync());
    await waitFor(() => expect(result.current.trialOfferOpen).toBe(true));
    await act(() => result.current.acceptTrialOffer());
    await waitFor(() => expect(gardenName(result.current.workspace)).toBe("From the phone"));
    expect(localStorage.getItem(SERVER_WORKSPACE_STORAGE_KEY)).toBe("trial");
  });

  it("reports an unreachable account instead of showing the trial gardens", async () => {
    localStorage.setItem(SERVER_WORKSPACE_STORAGE_KEY, "trial");
    auth.getSession.mockResolvedValue({ data: { session: null }, error: new Error("offline") });
    const calls = api({});
    const { result } = renderHook(() => useWorkspaceSync());
    await waitFor(() => expect(result.current.syncState).toBe("load-error"));
    expect(result.current.serverLoadFailed).toBe(true);
    expect(calls).toHaveLength(0);
  });
});
