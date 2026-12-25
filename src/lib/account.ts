import type { AuthClient } from "@supabase/auth-js";

/**
 * Optional sign-in (ADR-0091). Supabase Auth runs the Google sign-in and keeps the session in this
 * browser; the API checks its access token on every workspace request. Every account change reloads
 * the page, so one page load belongs to one account, or to none.
 */
export type Account = { id: string; email: string };

const PREFIX = "sun-aware-garden-planner:";
export const ACCOUNT_SESSION_STORAGE_KEY = `${PREFIX}account-session:v1`;
const RETURN_PATH_KEY = `${PREFIX}sign-in-return:v1`;
const NOTICE_KEY = `${PREFIX}account-notice:v1`;
export const SIGN_IN_CALLBACK_PATH = "/auth/callback";

/** The API or Supabase no longer accepts this browser's session. */
export class AccountSessionError extends Error {
  constructor() {
    super("Your sign-in has expired. Sign in again.");
    this.name = "AccountSessionError";
  }
}

// Read on use: Next.js inlines both names at build time, and tests set them per case.
const authUrl = () => (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
const publishableKey = () => process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
/** Without both settings the app has no accounts and works as it did before ADR-0091. */
export const signInEnabled = () => Boolean(authUrl() && publishableKey());

let signedIn = false;
let clientPromise: Promise<InstanceType<typeof AuthClient>> | undefined;
/** Loaded only for a visitor who signs in or already has a session. */
function authClient() {
  clientPromise ??= import("@supabase/auth-js").then(({ AuthClient: Client }) => new Client({
    url: `${authUrl()}/auth/v1`,
    headers: { apikey: publishableKey() },
    storageKey: ACCOUNT_SESSION_STORAGE_KEY,
    flowType: "pkce",
    detectSessionInUrl: false,
  })).catch((error) => { clientPromise = undefined; throw error; });
  return clientPromise;
}

export function hasStoredSession() {
  if (!signInEnabled()) return false;
  try { return window.localStorage.getItem(ACCOUNT_SESSION_STORAGE_KEY) !== null; }
  catch { return false; }
}

async function currentSession() {
  const { data, error } = await (await authClient()).getSession();
  if (data.session) return data.session;
  // A refresh the server refused ends the session; a network failure does not.
  if (error && hasStoredSession()) throw new Error("Your account could not be checked. Check your connection and retry.");
  return null;
}

/** The account this browser is signed in to. Null means its stored session has ended. */
export async function restoreAccount(): Promise<Account | null> {
  const session = await currentSession();
  signedIn = session !== null;
  return session && { id: session.user.id, email: session.user.email ?? "" };
}

/** `fetch` with the account's access token. Without an account it is a plain `fetch`. */
export function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  if (!signedIn) return init ? fetch(url, init) : fetch(url);
  return (async () => {
    const session = await currentSession();
    // Never fall back to an anonymous request: an owned workspace would look missing.
    if (!session) throw new AccountSessionError();
    return fetch(url, { ...init, headers: { ...(init?.headers as Record<string, string> | undefined), Authorization: `Bearer ${session.access_token}` } });
  })();
}

function readOnce(key: string) {
  try {
    const value = window.sessionStorage.getItem(key);
    window.sessionStorage.removeItem(key);
    return value;
  } catch { return null; }
}
/** One message for the next page load. */
export function leaveAccountNotice(message: string) {
  try { window.sessionStorage.setItem(NOTICE_KEY, message); } catch { /* The message is optional. */ }
}
export const takeAccountNotice = () => readOnce(NOTICE_KEY);

/** Leaves for Google's sign-in page and comes back to the current page. */
export async function startSignIn() {
  const failed = new Error("Sign-in could not be started. Check your connection and try again.");
  try {
    window.sessionStorage.setItem(RETURN_PATH_KEY, `${window.location.pathname}${window.location.search}`);
    const { error } = await (await authClient()).signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}${SIGN_IN_CALLBACK_PATH}`, queryParams: { prompt: "select_account" } },
    });
    if (error) throw error;
  } catch { throw failed; }
}

let finishing: Promise<string> | undefined;
/** Completes the sign-in on the callback page and returns the page to open next. The code works once, so a repeated call shares the first. */
export function finishSignIn(search: string): Promise<string> {
  finishing ??= (async () => {
    const saved = readOnce(RETURN_PATH_KEY);
    const returnPath = saved && /^\/(?![/\\])/.test(saved) ? saved : "/gardens";
    const params = new URLSearchParams(search);
    const code = params.get("code");
    let signedInNow = false;
    if (code) {
      try { signedInNow = !(await (await authClient()).exchangeCodeForSession(code)).error; }
      catch { /* Reported below. */ }
    }
    // Choosing Cancel at Google is an answer, not a failure.
    if (!signedInNow && params.get("error") !== "access_denied") leaveAccountNotice("Sign-in did not finish. Your gardens in this browser are unchanged. Try again.");
    return returnPath;
  })();
  return finishing;
}

/** Ends the session in this browser only, even when the network is down. */
export async function endSession() {
  try { await (await authClient()).signOut({ scope: "local" }); }
  catch { /* The stored session is removed below either way. */ }
  finally {
    signedIn = false;
    window.localStorage.removeItem(ACCOUNT_SESSION_STORAGE_KEY);
  }
}
