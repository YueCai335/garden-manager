import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from "react";

import { createId, GARDEN_WORKSPACE_STORAGE_KEY, readGardenWorkspace, replaceLegacyDemoGarden, type GardenWorkspace } from "@/lib/gardenWorkspace";
import { claimWorkspace, importServerWorkspace, loadAccountWorkspace, loadServerWorkspace, saveServerWorkspace, ServerWorkspaceError, type ServerWorkspace } from "@/lib/gardenWorkspaceApi";
import { hasStoredSession, leaveAccountNotice, restoreAccount, type Account } from "@/lib/account";
import { clearTrialKeys, closeTrialOffer, isTrialOfferClosed, readAccountDraft, readTrialKeys, removeAccountDraft, SERVER_WORKSPACE_STORAGE_KEY, writeAccountDraft } from "@/lib/accountStorage";

export { SERVER_WORKSPACE_STORAGE_KEY };
export const WORKSPACE_RECOVERY_ARCHIVE_PREFIX = "sun-aware-garden-planner:workspace-recovery:v1:";
export type StorageSource = "browser" | "server";
export type WorkspaceSyncState = "loading" | "load-error" | "workspace-missing" | "empty" | "local" | "local-error" | "saving" | "saved" | "error" | "conflict" | "signed-out";

/** Gardens made in this browser before signing in, offered to an account that has none (ADR-0091). */
export type TrialOffer = { workspaceId?: string; workspace: GardenWorkspace };
type MissingWorkspace = { id: string; raw?: string | null; backup?: GardenWorkspace };

const newWorkspaceId = () => `local-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;
const isStatus = (error: unknown, status: number) => error instanceof ServerWorkspaceError && error.status === status;

/** The trial workspace's latest copy: the server's, or the browser's when the server has none. */
async function loadTrial(): Promise<TrialOffer | undefined> {
  const { workspaceId, raw } = readTrialKeys();
  if (workspaceId) {
    try { return { workspaceId, workspace: adoptServerWorkspace(await loadServerWorkspace(workspaceId)).workspace }; }
    catch (error) { if (!isStatus(error, 404)) throw error; }
  }
  const workspace = readGardenWorkspace(raw);
  return workspace ? { workspace } : undefined;
}

function adoptServerWorkspace(server: ServerWorkspace) {
  const { workspaceId: _workspaceId, revision, ...data } = server;
  void _workspaceId;
  const workspace = readGardenWorkspace(JSON.stringify(data));
  if (!workspace) throw new Error("Invalid server workspace");
  return { workspace, revision };
}

/** One workspace owner: local persistence, serial revision-checked writes, and explicit retries. */
export function useWorkspaceSync() {
  const [workspace, setWorkspaceState] = useState<GardenWorkspace>();
  const latestWorkspaceRef = useRef<GardenWorkspace | undefined>(undefined);
  // Evaluate each local mutation once against the latest accepted value, including
  // earlier actions in the same event. Business validation can read this snapshot.
  const setWorkspace = useCallback((update: SetStateAction<GardenWorkspace | undefined>) => {
    const next = typeof update === "function" ? update(latestWorkspaceRef.current) : update;
    latestWorkspaceRef.current = next;
    setWorkspaceState(next);
  }, []);
  const getLatestWorkspace = useCallback(() => latestWorkspaceRef.current, []);
  const [isLoaded, setIsLoaded] = useState(false);
  const [storageSource, setStorageSource] = useState<StorageSource>("browser");
  const [serverWorkspaceId, setServerWorkspaceId] = useState<string>();
  const [missingWorkspace, setMissingWorkspace] = useState<MissingWorkspace>();
  // The account is fixed for one page load: signing in or out reloads the page (ADR-0091).
  const [account, setAccount] = useState<Account | null>(null);
  const accountRef = useRef<Account | null>(null);
  const [accountLoad, setAccountLoad] = useState(false);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [trialOffer, setTrialOffer] = useState<TrialOffer>();
  const [trialOfferOpen, setTrialOfferOpen] = useState(false);
  const [trialKept, setTrialKept] = useState(false);
  const accountImportIdRef = useRef<string | undefined>(undefined);
  const [saveConflict, setSaveConflict] = useState(false);
  const [restoreError, setRestoreError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [storageError, setStorageError] = useState("");
  const [importFailed, setImportFailed] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isReloading, setIsReloading] = useState(false);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [confirmedSnapshot, setConfirmedSnapshot] = useState<string>();
  const [localSnapshot, setLocalSnapshot] = useState<string>();
  const [pendingSaveCount, setPendingSaveCount] = useState(0);
  const queuedServerWorkspaceRef = useRef<string | undefined>(undefined);
  const serverSaveQueueRef = useRef(Promise.resolve());
  const pendingSavesRef = useRef(0);
  const autoSyncInFlightRef = useRef(false);
  const restoringRef = useRef(false);
  const reloadingRef = useRef(false);
  const mountedRef = useRef(false);
  const serverRevisionRef = useRef(0);
  const conflictRevisionRef = useRef<number | undefined>(undefined);
  const conflictRef = useRef(false);
  // Invalidate queued writes and late responses when a conflict changes the baseline.
  const saveGenerationRef = useRef(0);
  const importGenerationRef = useRef(0);
  // Retrying a lost import response must reuse its original id and payload.
  const importRequestRef = useRef<{ id: string; snapshot: GardenWorkspace } | undefined>(undefined);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      saveGenerationRef.current += 1;
      importGenerationRef.current += 1;
      autoSyncInFlightRef.current = false;
    };
  }, []);

  /** Opens the account's workspace, or finds out what to offer an account that has none. */
  const restoreAccountWorkspace = useCallback(async (owner: Account, isActive: () => boolean) => {
    const draft = readAccountDraft(owner.id);
    let server: ServerWorkspace | undefined;
    try { server = await loadAccountWorkspace(); }
    catch (error) { if (!isStatus(error, 404)) throw error; }
    if (!isActive()) return;
    if (!server) {
      setStorageSource("browser");
      setServerWorkspaceId(undefined);
      accountImportIdRef.current = draft?.workspaceId;
      if (draft) { setWorkspace(draft.workspace); return; }
      const trial = await loadTrial();
      if (!isActive()) return;
      setTrialOffer(trial);
      setTrialOfferOpen(Boolean(trial) && !isTrialOfferClosed(owner.id));
      return;
    }
    const { workspace: restored, revision } = adoptServerWorkspace(server);
    const snapshot = JSON.stringify(restored);
    setStorageSource("server");
    setServerWorkspaceId(server.workspaceId);
    setTrialOffer(undefined);
    const trial = readTrialKeys();
    setTrialKept(Boolean(trial.workspaceId || trial.raw));
    serverRevisionRef.current = revision;
    queuedServerWorkspaceRef.current = snapshot;
    setConfirmedSnapshot(snapshot);
    if (!draft || JSON.stringify(draft.workspace) === snapshot) {
      removeAccountDraft(owner.id);
      setWorkspace(replaceLegacyDemoGarden(restored));
      return;
    }
    // Edits kept from an ended session. They save by themselves only over the version they were made on.
    if (draft.workspaceId !== server.workspaceId || draft.revision !== revision) {
      queuedServerWorkspaceRef.current = JSON.stringify(draft.workspace);
      conflictRevisionRef.current = revision;
      conflictRef.current = true;
      setSaveConflict(true);
    }
    setWorkspace(draft.workspace);
  }, [setWorkspace]);

  useEffect(() => {
    let active = true;
    restoringRef.current = true;
    setIsLoaded(false);
    setRestoreError("");
    setMissingWorkspace(undefined);
    setSessionEnded(false);
    void (async () => {
      const signedInHere = hasStoredSession();
      setAccountLoad(signedInHere);
      try {
        if (signedInHere) {
          try {
            const owner = await restoreAccount();
            if (!owner) leaveAccountNotice("Your sign-in has expired. Sign in to open your saved gardens.");
            if (!active) return;
            accountRef.current = owner;
            setAccount(owner);
            if (owner) {
              await restoreAccountWorkspace(owner, () => active);
              return;
            }
            setAccountLoad(false);
          } catch (error) {
            if (!active) return;
            setSessionEnded(isStatus(error, 401));
            setRestoreError("Your saved gardens could not be loaded. Check your connection and retry.");
            return;
          }
        }
        const savedServerWorkspaceId = window.localStorage.getItem(SERVER_WORKSPACE_STORAGE_KEY);
        if (savedServerWorkspaceId) {
          setStorageSource("server");
          setServerWorkspaceId(savedServerWorkspaceId);
          try {
            const { workspace: restored, revision } = adoptServerWorkspace(await loadServerWorkspace(savedServerWorkspaceId));
            if (!active) return;
            serverRevisionRef.current = revision;
            queuedServerWorkspaceRef.current = JSON.stringify(restored);
            setConfirmedSnapshot(queuedServerWorkspaceRef.current);
            // A swapped old demo differs from the confirmed copy, so it saves like any edit.
            setWorkspace(replaceLegacyDemoGarden(restored));
            setStorageError("");
          } catch (error) {
            if (!active) return;
            if (error instanceof ServerWorkspaceError && error.status === 404) {
              try {
                const raw = window.localStorage.getItem(GARDEN_WORKSPACE_STORAGE_KEY);
                const copy = readGardenWorkspace(raw);
                // The archived bytes stay intact. Only workspace data belongs to the new import.
                const backup = copy && {
                  version: copy.version, selectedGardenId: copy.selectedGardenId, gardens: copy.gardens,
                  careEvents: copy.careEvents, careTasks: copy.careTasks,
                  ...(copy.seedSettings ? { seedSettings: copy.seedSettings } : {}),
                };
                setMissingWorkspace({ id: savedServerWorkspaceId, raw, backup });
                setStorageError("");
              } catch {
                setMissingWorkspace({ id: savedServerWorkspaceId });
              }
            } else {
              setRestoreError("Your workspace could not be loaded. Check your connection and retry.");
            }
          }
          return;
        }
        const saved = window.localStorage.getItem(GARDEN_WORKSPACE_STORAGE_KEY);
        const restored = readGardenWorkspace(saved);
        setStorageSource("browser");
        setServerWorkspaceId(undefined);
        setStorageError("");
        if (restored) setWorkspace(replaceLegacyDemoGarden(restored));
        else if (saved) setRestoreError("Saved garden data could not be read. Keep this browser's data and try again.");
      } catch {
        if (active) setStorageError("This browser's storage is unavailable. Keep this page open while you work.");
      } finally {
        if (active) { restoringRef.current = false; setIsLoaded(true); }
      }
    })();
    return () => { active = false; restoringRef.current = false; };
  }, [restoreAccountWorkspace, restoreAttempt, setWorkspace]);

  const queueServerSave = useCallback((workspaceId: string, snapshot: GardenWorkspace) => {
    const generation = saveGenerationRef.current;
    pendingSavesRef.current += 1;
    setPendingSaveCount(pendingSavesRef.current);
    serverSaveQueueRef.current = serverSaveQueueRef.current.then(async () => {
      try {
        if (generation !== saveGenerationRef.current || !mountedRef.current) return;
        const saved = await saveServerWorkspace(workspaceId, snapshot, serverRevisionRef.current);
        if (generation !== saveGenerationRef.current || !mountedRef.current) return;
        serverRevisionRef.current = saved.revision;
        const confirmed = JSON.stringify(snapshot);
        setConfirmedSnapshot(confirmed);
        setSessionEnded(false);
        // An earlier success does not clear an error on a newer, unconfirmed edit.
        if (confirmed === JSON.stringify(latestWorkspaceRef.current)) {
          setSaveError("");
          if (accountRef.current) removeAccountDraft(accountRef.current.id);
        }
      } catch (error) {
        if (generation !== saveGenerationRef.current || !mountedRef.current) return;
        if (error instanceof ServerWorkspaceError && error.status === 409) {
          saveGenerationRef.current += 1;
          conflictRevisionRef.current = error.currentRevision;
          conflictRef.current = true;
          setSaveConflict(true);
          setSaveError("");
        } else if (isStatus(error, 401) && accountRef.current) {
          // Signing in again leaves this page, so the edits wait in the browser for the account.
          try {
            writeAccountDraft(accountRef.current.id, { workspaceId, revision: serverRevisionRef.current, workspace: latestWorkspaceRef.current ?? snapshot });
            setSessionEnded(true);
            setSaveError("Your latest changes are kept in this browser. Sign in again to save them to your account.");
          } catch {
            setSaveError("Your sign-in has expired and this browser could not keep your changes. Keep this page open and retry.");
          }
        } else {
          setSaveError("Keep this page open. Check your connection, then retry to save your latest changes.");
        }
      } finally {
        pendingSavesRef.current -= 1;
        if (mountedRef.current) setPendingSaveCount(pendingSavesRef.current);
      }
    });
  }, []);

  const persistLocally = useCallback((snapshot: GardenWorkspace) => {
    try {
      const serialized = JSON.stringify(snapshot);
      if (accountRef.current) {
        accountImportIdRef.current ??= newWorkspaceId();
        writeAccountDraft(accountRef.current.id, { workspaceId: accountImportIdRef.current, revision: 0, workspace: snapshot });
      } else window.localStorage.setItem(GARDEN_WORKSPACE_STORAGE_KEY, serialized);
      setLocalSnapshot(serialized);
      setStorageError("");
    } catch {
      setStorageError("Keep this page open. Check browser storage availability, then retry.");
    }
  }, []);

  const syncBrowserWorkspace = useCallback((snapshot: GardenWorkspace) => {
    if (autoSyncInFlightRef.current) return;
    autoSyncInFlightRef.current = true;
    setIsImporting(true);
    const generation = importGenerationRef.current;
    const request = importRequestRef.current ?? {
      id: accountImportIdRef.current ?? newWorkspaceId(),
      snapshot,
    };
    importRequestRef.current = request;
    void (async () => {
      try {
        const { workspace: restored, revision } = adoptServerWorkspace(await importServerWorkspace(request.id, request.snapshot));
        if (!mountedRef.current || generation !== importGenerationRef.current) return;
        // The account finds its workspace on the server; only a trial workspace needs its ID here.
        if (accountRef.current) {
          if (latestWorkspaceRef.current === request.snapshot) removeAccountDraft(accountRef.current.id);
          const trial = readTrialKeys();
          setTrialKept(Boolean(trial.workspaceId || trial.raw));
          setTrialOffer(undefined);
        } else try { window.localStorage.setItem(SERVER_WORKSPACE_STORAGE_KEY, request.id); }
        catch { setStorageError("The connection could not be remembered on this device. Keep this page open and retry."); return; }
        serverRevisionRef.current = revision;
        queuedServerWorkspaceRef.current = JSON.stringify(restored);
        setConfirmedSnapshot(queuedServerWorkspaceRef.current);
        setServerWorkspaceId(request.id);
        setStorageSource("server");
        setImportFailed(false);
        setStorageError("");
        // An import response must never erase edits made since its original request.
        if (latestWorkspaceRef.current === request.snapshot) setWorkspace(restored);
      } catch (error) {
        if (!mountedRef.current || generation !== importGenerationRef.current) return;
        if (accountRef.current && isStatus(error, 409)) {
          // Another device gave this account a workspace first: load it and compare it with this copy.
          importRequestRef.current = undefined;
          setRestoreAttempt((attempt) => attempt + 1);
          return;
        }
        setSessionEnded(Boolean(accountRef.current) && isStatus(error, 401));
        setImportFailed(true);
      } finally {
        if (generation === importGenerationRef.current) {
          autoSyncInFlightRef.current = false;
          if (mountedRef.current) setIsImporting(false);
        }
      }
    })();
  }, [setWorkspace]);

  useEffect(() => {
    if (!isLoaded || !workspace) return;
    if (storageSource === "browser") {
      persistLocally(workspace);
      syncBrowserWorkspace(workspace);
      return;
    }
    if (!serverWorkspaceId || saveConflict) return;
    const snapshot = JSON.stringify(workspace);
    if (snapshot === queuedServerWorkspaceRef.current) return;
    queuedServerWorkspaceRef.current = snapshot;
    queueServerSave(serverWorkspaceId, workspace);
  }, [isLoaded, persistLocally, queueServerSave, saveConflict, serverWorkspaceId, storageSource, syncBrowserWorkspace, workspace]);

  const clearBrowserWorkspace = () => {
    try {
      if (accountRef.current) removeAccountDraft(accountRef.current.id);
      else window.localStorage.removeItem(GARDEN_WORKSPACE_STORAGE_KEY);
    } catch { setStorageError("This device could not remove the saved workspace. Keep it open and try again."); return false; }
    importGenerationRef.current += 1;
    importRequestRef.current = undefined;
    accountImportIdRef.current = undefined;
    autoSyncInFlightRef.current = false;
    setIsImporting(false);
    setImportFailed(false);
    setStorageError("");
    setLocalSnapshot(undefined);
    setWorkspace(undefined);
    return true;
  };

  /** Saves this browser's trial gardens to the account. The browser forgets them only once the account has them. */
  const acceptTrialOffer = async () => {
    const owner = accountRef.current;
    if (!owner || !trialOffer) return;
    if (!trialOffer.workspaceId) {
      const workspaceId = accountImportIdRef.current ??= newWorkspaceId();
      try { writeAccountDraft(owner.id, { workspaceId, revision: 0, workspace: trialOffer.workspace }); }
      catch { throw new Error("This browser could not prepare the gardens. Check browser storage and try again."); }
      clearTrialKeys();
      setTrialOffer(undefined);
      setTrialOfferOpen(false);
      setWorkspace(replaceLegacyDemoGarden(trialOffer.workspace));
      return;
    }
    let server: ServerWorkspace;
    try { server = await claimWorkspace(trialOffer.workspaceId); }
    catch (error) {
      if (isStatus(error, 409)) {
        setTrialOfferOpen(false);
        setRestoreAttempt((attempt) => attempt + 1);
        return;
      }
      throw new Error(isStatus(error, 404) ? "These gardens could not be found on the server. Reload the page and try again."
        : "The gardens could not be saved to your account. They are still in this browser. Try again.");
    }
    clearTrialKeys();
    const { workspace: restored, revision } = adoptServerWorkspace(server);
    serverRevisionRef.current = revision;
    queuedServerWorkspaceRef.current = JSON.stringify(restored);
    setConfirmedSnapshot(queuedServerWorkspaceRef.current);
    setServerWorkspaceId(server.workspaceId);
    setStorageSource("server");
    setWorkspace(replaceLegacyDemoGarden(restored));
    setTrialOffer(undefined);
    setTrialOfferOpen(false);
  };
  const declineTrialOffer = () => {
    if (accountRef.current) closeTrialOffer(accountRef.current.id);
    setTrialOfferOpen(false);
  };

  const retrySync = () => {
    if (restoringRef.current || reloadingRef.current || autoSyncInFlightRef.current || pendingSavesRef.current || conflictRef.current) return;
    if (missingWorkspace || restoreError || (!latestWorkspaceRef.current && storageError)) {
      restoringRef.current = true;
      setIsLoaded(false);
      setRestoreAttempt((attempt) => attempt + 1);
      return;
    }
    const latest = latestWorkspaceRef.current;
    if (!latest) return;
    if (storageSource === "browser") {
      persistLocally(latest);
      syncBrowserWorkspace(latest);
    } else if (serverWorkspaceId) {
      // Bypass snapshot deduplication; replay the snapshot, never the business action.
      queuedServerWorkspaceRef.current = JSON.stringify(latest);
      queueServerSave(serverWorkspaceId, latest);
    }
  };

  const recoverMissingWorkspace = () => {
    if (!missingWorkspace || missingWorkspace.raw === undefined || restoringRef.current) {
      throw new Error("Check the saved workspace again before continuing.");
    }
    const { id, raw, backup } = missingWorkspace;
    const storage = window.localStorage;
    if (storage.getItem(SERVER_WORKSPACE_STORAGE_KEY) !== id || storage.getItem(GARDEN_WORKSPACE_STORAGE_KEY) !== raw) {
      throw new Error("The saved workspace changed in another tab. Cancel and retry the workspace check.");
    }
    try {
      // Archive the original values before changing which workspace this browser opens.
      const archive = JSON.stringify({ workspaceId: id, browserSnapshot: raw });
      const archiveKey = `${WORKSPACE_RECOVERY_ARCHIVE_PREFIX}${id}`;
      const previousArchive = storage.getItem(archiveKey);
      if (previousArchive !== archive) {
        storage.setItem(previousArchive === null ? archiveKey : `${archiveKey}:${createId("backup")}`, archive);
      }
      if (raw !== null && !backup) storage.removeItem(GARDEN_WORKSPACE_STORAGE_KEY);
      storage.removeItem(SERVER_WORKSPACE_STORAGE_KEY);
    } catch {
      throw new Error("This browser could not prepare a new workspace. Check browser storage, then cancel and retry the workspace check.");
    }
    setMissingWorkspace(undefined);
    setStorageSource("browser");
    setServerWorkspaceId(undefined);
    setWorkspace(backup);
  };

  const reloadFromServer = async () => {
    if (!serverWorkspaceId || !conflictRef.current || reloadingRef.current || pendingSavesRef.current) return;
    reloadingRef.current = true;
    setIsReloading(true);
    setSaveError("");
    const generation = ++saveGenerationRef.current;
    const beforeReload = latestWorkspaceRef.current;
    try {
      const { workspace: restored, revision } = adoptServerWorkspace(await loadServerWorkspace(serverWorkspaceId));
      if (!mountedRef.current || generation !== saveGenerationRef.current) return;
      // A new edit during the read was not part of the discard confirmation.
      if (latestWorkspaceRef.current !== beforeReload) {
        setSaveError("You made more changes while loading. Review them before choosing Reload latest again.");
        return;
      }
      serverRevisionRef.current = revision;
      queuedServerWorkspaceRef.current = JSON.stringify(restored);
      setConfirmedSnapshot(queuedServerWorkspaceRef.current);
      setWorkspace(restored);
      conflictRef.current = false;
      setSaveConflict(false);
      if (accountRef.current) removeAccountDraft(accountRef.current.id);
    } catch {
      if (mountedRef.current) setSaveError("The latest version could not be loaded. Your changes are still here. Try Reload latest again.");
    } finally {
      reloadingRef.current = false;
      if (mountedRef.current) setIsReloading(false);
    }
  };

  const keepLocalChanges = () => {
    const latest = latestWorkspaceRef.current;
    if (!serverWorkspaceId || !latest || !conflictRef.current || reloadingRef.current || pendingSavesRef.current) return;
    // Missing conflict revisions must never be guessed or bypass the concurrency check.
    if (conflictRevisionRef.current === undefined) {
      setSaveError("The server did not provide a version to replace. Reload the latest version before continuing.");
      return;
    }
    saveGenerationRef.current += 1;
    serverRevisionRef.current = conflictRevisionRef.current;
    conflictRef.current = false;
    setSaveConflict(false);
    queuedServerWorkspaceRef.current = JSON.stringify(latest);
    queueServerSave(serverWorkspaceId, latest);
  };

  const workspaceSnapshot = useMemo(() => workspace ? JSON.stringify(workspace) : undefined, [workspace]);
  const isSynced = storageSource === "server" && !saveConflict && !saveError && pendingSaveCount === 0 && workspaceSnapshot !== undefined && workspaceSnapshot === confirmedSnapshot;
  const isBusy = !isLoaded || pendingSaveCount > 0 || isImporting || isReloading;
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    setIsSlow(false);
    if (!isBusy) return;
    const timer = setTimeout(() => setIsSlow(true), 5000);
    return () => clearTimeout(timer);
  }, [isBusy]);
  const [isOnline, setIsOnline] = useState(true);
  useEffect(() => {
    const update = () => setIsOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);

  let syncState: WorkspaceSyncState = "saving";
  if (!isLoaded) syncState = "loading";
  else if (missingWorkspace) syncState = "workspace-missing";
  else if (sessionEnded) syncState = "signed-out";
  else if (restoreError) syncState = "load-error";
  else if (storageError) syncState = "local-error";
  else if (saveConflict) syncState = "conflict";
  else if (!workspace) syncState = "empty";
  else if (storageSource === "browser") syncState = workspaceSnapshot === localSnapshot ? "local" : "saving";
  else if (isSynced) syncState = "saved";
  else if (!pendingSaveCount && saveError) syncState = "error";
  return {
    workspace, setWorkspace, getLatestWorkspace, isSynced, isLoaded, storageSource, serverWorkspaceId,
    serverLoadFailed: Boolean(missingWorkspace || ((serverWorkspaceId || accountLoad) && restoreError)), missingWorkspace, recoverMissingWorkspace,
    saveConflict, clearBrowserWorkspace, reloadFromServer, keepLocalChanges, retrySync,
    account, trialOffer, trialOfferOpen, openTrialOffer: () => setTrialOfferOpen(true), acceptTrialOffer, declineTrialOffer, trialKept,
    syncState, syncError: restoreError || storageError || saveError, isBusy, isSlow, isOnline, importFailed, isImporting,
  };
}
