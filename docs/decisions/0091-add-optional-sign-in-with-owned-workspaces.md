# ADR-0091: Add Optional Sign-In With Owned Workspaces

- Status: Accepted 2026-12-24; built, not yet opened on the hosted demo
- Date: 2026-12-24
- Related:
  - [ADR-0040](0040-use-vercel-render-and-supabase-for-the-portfolio-demo.md): the hosting this builds on.
  - [ADR-0055](0055-use-automatic-sync-with-optimistic-locking.md): automatic sync and revisions, which stay unchanged.
  - [ADR-0077](0077-show-three-real-gardens-as-the-demo.md): the sample gardens, which stay open without an account.
- Plan: [Sign-in plan](../sign-in-plan.md)

## Context

Each browser already has its own workspace. The browser creates a random ID, stores it in `localStorage`, and sends it in the API path. The API does not check who is asking. This has three limits:

- A garden made on a computer cannot be opened on a phone.
- Clearing the browser's data loses the ID, and the garden with it.
- Anyone who obtains the ID can read and change the workspace.

The public link is also a portfolio demo. A visitor must be able to try it without registering.

## Decision

### Sign-in is optional

The app works without an account, as it does today. Signing in ties one workspace to one account, so it opens on every device where the gardener signs in.

### Supabase Auth with Google

Supabase Auth runs the sign-in. The project already uses Supabase for its database. Google is the only provider in the first version. The app never receives or stores a password.

### FastAPI checks every request

- The browser sends the Supabase access token in the `Authorization` header.
- FastAPI verifies the signature with the project's public keys and checks the issuer, audience, and expiry. The accepted algorithm is fixed in code.
- `workspaces` gains a nullable, unique `owner_id`. Null means an unowned trial workspace.
- One shared dependency guards every endpoint that reads or writes a stored workspace, including import. An owned workspace answers only its owner. Everyone else receives the same 404 as for an ID that does not exist.

| Workspace | No token | Owner's token | Another account's token |
| --- | --- | --- | --- |
| Unowned | Allowed | Allowed | Allowed |
| Owned | 404 | Allowed | 404 |

An invalid or expired token returns 401 on every guarded endpoint. It is never treated as "no token".

### Nothing is merged or overwritten

- On the first sign-in, the gardener chooses to save this browser's gardens to the account or to start with an empty list.
- If the account already has gardens, those open. This browser's trial workspace stays unowned, and signing out returns to it.
- After a trial workspace is saved to an account, signing out removes its ID and its local copy from the browser.

### Supabase's Data API is closed first

Supabase can expose the tables of the `public` schema through its own Data API. Sign-in puts the project's publishable key in the browser. If the Data API is on and the tables have the default grants without row level security, that key would give access to every garden and bypass FastAPI. The Data API is turned off before the key is published. A migration also enables row level security on every application table with no policies, as a second barrier.

### Account deletion ships in the first version

The first version stores visitors' email addresses in Supabase, so it includes a way to delete the account and its workspace.

## Why This Option

- Recruiters and visitors keep the one-click demo.
- The gardener can plan on a computer and record work on a phone.
- Password storage, reset, and Google's protocol stay with a maintained service.
- Ownership stays in FastAPI, where the project's rules and tests already live.

## Alternatives Considered

### No Accounts

It costs nothing and is enough for a demo. The three limits in Context stay.

### Required Sign-In

Every workspace would have an owner, which makes the rules simpler. Visitors would have to register before seeing anything.

### A Private Link Or Code For Another Device

It is quick to build. The link works like a password that cannot be reset, and it ends up in chat and browser history.

### Email Links Or Passwords

Supabase's built-in email service only delivers to members of the project's own team, at two messages an hour. Real visitors would need a separate email service and usually a domain. This can be added later.

### Our Own Password System

It would mean owning password hashing, resets, and abuse protection. The product gains nothing from it.

### Row Level Security As The Main Check

The browser would talk to the database directly. This would bypass FastAPI, its validation, and its revision checks.

## Consequences

- The API gains one dependency for token verification, and the web app gains a Supabase auth client.
- The API needs the Supabase project URL. Account deletion also needs a Supabase secret key, stored only on Render.
- Google's sign-in page shows the `supabase.co` project address. Showing the app's own domain requires a paid Supabase plan and add-on.
- The browser keeps the session in `localStorage`, so a script injection could read it. Access tokens last one hour.
- A signed-out or deleted account's last access token remains valid until it expires.
- Without the auth settings, the sign-in button is hidden and the app works as it does today. Local development and existing tests need no account.
- Sign-in uses the free plan, which includes 50,000 monthly active users.

## Revisit When

- Two people need to edit the same garden.
- Visitors ask for a way to sign in without Google.
- The trial workspaces need an expiry rule.
