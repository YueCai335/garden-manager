"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import { ACCOUNT_SESSION_STORAGE_KEY, endSession, leaveAccountNotice, signInEnabled, startSignIn, takeAccountNotice, type Account } from "@/lib/account";
import { clearAccountStorage } from "@/lib/accountStorage";
import { deleteAccount } from "@/lib/gardenWorkspaceApi";
import { workspaceHomePath } from "@/lib/workspaceRoutes";
import { useWorkspace } from "./WorkspaceProvider";
import styles from "./AppShell.module.css";

const count = (gardens: number) => gardens === 1 ? "1 garden" : `${gardens} gardens`;

/** The header's account corner (ADR-0091): Sign in, or the account's menu, with its dialogs and notices. */
export function AccountControl() {
  const { account, isLoaded, isSynced, syncState, workspace, trialOffer, trialOfferOpen, openTrialOffer, acceptTrialOffer, declineTrialOffer, trialKept, hasUnsavedDrafts, leaveWithoutWarning } = useWorkspace();
  const [dialog, setDialog] = useState<"sign-in" | "sign-out" | "delete">();
  const [notice, setNotice] = useState<string | null>(null);
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => { if (isLoaded) setNotice((current) => takeAccountNotice() ?? current); }, [isLoaded]);
  // Signing in or out in another tab changes whose gardens belong here, so this tab starts over.
  useEffect(() => {
    if (!signInEnabled()) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === ACCOUNT_SESSION_STORAGE_KEY && (event.oldValue === null) !== (event.newValue === null)) window.location.reload();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  if (!signInEnabled()) return null;

  const closeMenu = () => { if (menu.current) menu.current.open = false; };
  const open = (next: typeof dialog) => { closeMenu(); setDialog(next); };
  const leave = async (owner: Account, message?: string) => {
    const cancelLeaving = leaveWithoutWarning();
    try {
      await endSession();
      clearAccountStorage(owner.id);
    } catch {
      cancelLeaving();
      throw new Error("This browser could not sign out. Check browser storage and try again.");
    }
    if (message) leaveAccountNotice(message);
    window.location.assign(workspaceHomePath);
  };
  const unsaved = hasUnsavedDrafts || (Boolean(workspace) && !isSynced);
  const gardens = workspace?.gardens.length ?? 0;
  const offered = trialOffer?.workspace.gardens ?? [];

  return <>
    <div className={styles.account}>
      {!isLoaded ? null : account ? <details ref={menu} onKeyDown={(event) => {
        if (event.key !== "Escape" || !menu.current?.open) return;
        event.preventDefault();
        closeMenu();
        menu.current.querySelector("summary")?.focus();
      }} onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) closeMenu(); }}>
        <summary className={styles.avatar} aria-label={`Account: ${account.email}`}>{account.email.charAt(0) || "A"}</summary>
        <div className={styles.accountPanel}>
          <p>{account.email}</p>
          {trialKept && <p>This browser also has gardens you made without an account. Sign out to open them.</p>}
          {trialOffer && !workspace && <Button onClick={() => { closeMenu(); openTrialOffer(); }}>Save this browser&rsquo;s gardens</Button>}
          <Button onClick={() => { if (unsaved) open("sign-out"); else { closeMenu(); void leave(account).catch((error: Error) => setNotice(error.message)); } }}>Sign out</Button>
          <Button onClick={() => open("delete")}>Delete account</Button>
          <Link href="/privacy">Privacy</Link>
        </div>
      </details> : syncState !== "load-error" && <button type="button" className={styles.signIn} aria-haspopup="dialog" onClick={() => open("sign-in")}>Sign in</button>}
    </div>
    {notice && <section className={styles.accountNotice} aria-label="Account">
      <p role="status">{notice}</p>
      <Button onClick={() => setNotice(null)}>Dismiss</Button>
    </section>}
    {dialog === "sign-in" && <ConfirmDialog
      title="Keep your gardens"
      message="Sign in to open them on your phone and your computer."
      confirmLabel="Continue with Google" cancelLabel="Not now"
      onCancel={() => setDialog(undefined)} onConfirm={startSignIn}>
      <p className={styles.dialogNote}>Google shares your email address, name, and picture. <Link href="/privacy" target="_blank">How your data is used</Link></p>
    </ConfirmDialog>}
    {account && trialOffer && trialOfferOpen && <ConfirmDialog
      title={offered.length === 1 ? "Save this garden to your account?" : `Save these ${offered.length} gardens to your account?`}
      message={offered.map((garden) => garden.name).join(", ")}
      confirmLabel="Save to my account" cancelLabel="Start empty"
      onCancel={declineTrialOffer} onConfirm={acceptTrialOffer} />}
    {account && dialog === "sign-out" && <ConfirmDialog
      title="Sign out without saving?" tone="danger"
      message="Some changes have not been saved to your account. Signing out discards them."
      confirmLabel="Discard changes and sign out" cancelLabel="Stay signed in"
      onCancel={() => setDialog(undefined)} onConfirm={() => leave(account)} />}
    {account && dialog === "delete" && <ConfirmDialog
      title="Delete your account?" tone="danger"
      message={`This deletes your account${gardens ? `, ${count(gardens)}, and all their records` : ""}. It cannot be undone.`}
      confirmLabel={gardens ? "Delete account and gardens" : "Delete account"} cancelLabel="Keep my account"
      onCancel={() => setDialog(undefined)}
      onConfirm={async () => { await deleteAccount(); await leave(account, "Your account and its gardens were deleted."); }} />}
  </>;
}
