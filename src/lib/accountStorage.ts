import { GARDEN_WORKSPACE_STORAGE_KEY, readGardenWorkspace, type GardenWorkspace } from "@/lib/gardenWorkspace";

/**
 * What an account keeps in this browser (ADR-0091). Its gardens live on the server. A draft exists
 * only while an edit has not reached the server, and never under the trial workspace's keys, so
 * signing in cannot overwrite the gardens that were tried without an account.
 */
export const SERVER_WORKSPACE_STORAGE_KEY = "sun-aware-garden-planner:server-workspace-id:v1";
const draftKey = (accountId: string) => `sun-aware-garden-planner:account-draft:v1:${accountId}`;
const offerClosedKey = (accountId: string) => `sun-aware-garden-planner:trial-offer-closed:v1:${accountId}`;

/** An unsaved copy with the server version it was based on. */
export type AccountDraft = { workspaceId: string; revision: number; workspace: GardenWorkspace };

export function readAccountDraft(accountId: string): AccountDraft | undefined {
  try {
    const saved = JSON.parse(window.localStorage.getItem(draftKey(accountId)) ?? "null");
    const workspace = saved && readGardenWorkspace(JSON.stringify(saved.workspace));
    if (!workspace || typeof saved.workspaceId !== "string" || typeof saved.revision !== "number") return undefined;
    return { workspaceId: saved.workspaceId, revision: saved.revision, workspace };
  } catch { return undefined; }
}
export function writeAccountDraft(accountId: string, draft: AccountDraft) {
  window.localStorage.setItem(draftKey(accountId), JSON.stringify(draft));
}
export function removeAccountDraft(accountId: string) {
  try { window.localStorage.removeItem(draftKey(accountId)); } catch { /* Nothing was stored. */ }
}

export function closeTrialOffer(accountId: string) {
  try { window.localStorage.setItem(offerClosedKey(accountId), "true"); } catch { /* The offer opens again next time. */ }
}
export function isTrialOfferClosed(accountId: string) {
  try { return window.localStorage.getItem(offerClosedKey(accountId)) !== null; } catch { return false; }
}

/** Signing out leaves nothing of the account behind on a shared computer. */
export function clearAccountStorage(accountId: string) {
  removeAccountDraft(accountId);
  try { window.localStorage.removeItem(offerClosedKey(accountId)); } catch { /* Nothing was stored. */ }
}

/** The workspace made in this browser without an account. */
export function readTrialKeys() {
  return { workspaceId: window.localStorage.getItem(SERVER_WORKSPACE_STORAGE_KEY), raw: window.localStorage.getItem(GARDEN_WORKSPACE_STORAGE_KEY) };
}
export function clearTrialKeys() {
  window.localStorage.removeItem(SERVER_WORKSPACE_STORAGE_KEY);
  window.localStorage.removeItem(GARDEN_WORKSPACE_STORAGE_KEY);
}
