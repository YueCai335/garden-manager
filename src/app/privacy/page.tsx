import type { Metadata } from "next";
import Link from "next/link";
import { AppFooter } from "@/components/workspace/AppFooter";
import { repositoryUrl } from "@/components/marketing/landingFeatures";
import { workspaceHomePath } from "@/lib/workspaceRoutes";
import styles from "./Privacy.module.css";

export const metadata: Metadata = { title: "Privacy · Garden Manager", description: "What Garden Manager stores, why, and how to delete it." };

/** What the optional sign-in stores (ADR-0091). Keep it true to the code: change both together. */
export default function PrivacyPage() {
  return <div className={styles.page}>
    <header className={styles.header}><div><Link href="/">Garden Manager</Link><Link href={workspaceHomePath}>Open the app</Link></div></header>
    <main className={styles.content}>
      <h1>Privacy</h1>
      <p>Garden Manager is a portfolio project. You can use it without an account.</p>
      <h2>Without an account</h2>
      <p>Your gardens and care records are saved on the project&rsquo;s server under a random ID. Your browser keeps that ID. Anyone with the ID can open those gardens, and they are not deleted automatically, so do not enter private information.</p>
      <h2>With an account</h2>
      <p>You sign in with Google. The project receives your email address, name, and profile picture from Google. It uses the email address to show which account is open, and it never receives your Google password. Only your account can open your gardens in the app. The project&rsquo;s owner can access the database to run it.</p>
      <h2>AI notes</h2>
      <p>When you ask the AI to read a garden note, the text of that note is sent to OpenAI. Do not include private information in it.</p>
      <h2>Where the data is</h2>
      <p>Supabase stores the accounts and the gardens. Render runs the server, and Vercel serves this website.</p>
      <h2>Delete your data</h2>
      <p>Open the account menu in the app and choose Delete account. This deletes your sign-in, your gardens, and all their records at once.</p>
      <h2>Questions</h2>
      <p>Open an issue in the <a href={`${repositoryUrl}/issues`}>project&rsquo;s GitHub repository</a>. Issues are public.</p>
    </main>
    <AppFooter />
  </div>;
}
