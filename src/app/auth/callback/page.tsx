"use client";

import { useEffect } from "react";
import { finishSignIn } from "@/lib/account";

/** Google and Supabase return here (ADR-0091). The page opens the app with a full load, so the app starts with the account. */
export default function SignInCallback() {
  useEffect(() => { void finishSignIn(window.location.search).then((path) => window.location.replace(path)); }, []);
  return <main><p className="loading-state" role="status">Signing you in…</p></main>;
}
