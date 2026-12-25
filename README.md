# Garden Manager

A full-stack garden operations and seasonal-planning application. It helps a
gardener organize multiple locations, visualize planting areas, record care,
plan the next season, and ask source-grounded plant questions.

**[▶ Open the live demo](https://garden-manager-demo.vercel.app)** — no install, no account. Select **Open app**, then **Load demo garden** to explore a populated workspace.

`Next.js` `React` `TypeScript` `FastAPI` `Pydantic` `PostgreSQL` `SQLAlchemy` `Alembic` `pgvector` `OpenAI API` `Docker Compose` `GitHub Actions` `pytest` `Vitest` `Playwright`

## Screenshots

**Garden plan** — one canvas on a real metric grid. Each area type button drops a standard-size bed; areas drag and resize in place, opening an area zooms the same canvas to place plants, and every edit saves at once with Undo and Redo. A new garden walks through four guided steps: garden size, planting areas, plants, and Ready.

<img width="1000" alt="Garden Plan as a pale planting chart: three planting areas on a metric grid, a floating toolbar with area type buttons, Undo and Redo, a crop-family legend, and the planting-area list" src="docs/screenshots/garden-plan.png" />

**Next Season** — one garden at a time as a rotation sheet: each planting area's last three seasons, the crop families it rests from, and next year's plan on a dark lane, with a numbered map beside it.

<img width="1000" alt="Rotation sheet: one row per planting area with its recent crops, the families it rests from, a dark 2027 plan column, and a numbered map" src="docs/screenshots/season-rotation.png" />

**Seeds** — when to start each chosen vegetable indoors, from 30 years of local weather. One bar per vegetable and one line for today show what is over, what to sow now, and what is still to come.

<img width="1000" alt="Sowing calendar for Montréal on April 2: six vegetables with their sowing periods, a Today line across every row, and buttons to record a sowing or add a reminder" src="docs/screenshots/seeds-calendar.png" />

**Allocation Assistant (archived experiment)** — a tool-calling agent that drafted next season's plan. It read the planting history, checked a first plan (2 rotation warnings), revised it, and returned a draft with none. [ADR-0087](docs/decisions/0087-focus-the-portfolio-release-on-garden-operations-and-ai-notes.md) removed its **Plan with AI** entry from the app; this screenshot records its recorded run, and the code and evaluation stay in the repository ([docs/agent.md](docs/agent.md)).

<img width="1000" alt="Allocation Assistant with a recorded run: request, draft per area, explanation, and three agent steps" src="docs/screenshots/allocation-assistant.png" />

## What It Demonstrates

- **Garden operations:** multiple gardens, raised beds, in-ground beds,
  containers, and greenhouses on one metric plan canvas, with direct
  placement, autosave, undo, and a guided first-run setup.
- **Current records:** plants, care history, recurring care tasks across six
  care types (watering, fertilizing, planting, pruning, pest treatment, indoor
  sowing), and reviewable plant-health records.
- **Seed-starting calendar:** Seeds shows when to start each chosen vegetable
  indoors in seven Canadian cities, with one line for today, reminders in Care,
  and sowing records. A script computes the dates from 30 years of public
  weather data; the app reads a committed file and makes no weather request
  ([ADR-0090](docs/decisions/0090-add-a-seeds-module-with-a-local-sowing-calendar.md)).
- **Seasonal planning:** crop-family rotation guidance by growing area and a
  separate next-season plan with companion-planting notes.
- **Applied AI:** AI Garden Note splits one Chinese or English note about a
  day's work into reviewed care records across gardens, and plain code ticks
  off the Care tasks they complete. Plant Guide gives local RAG-backed answers
  with visible citations. The gardener reviews every AI result before it is
  saved.
- **Tool-calling agent (archived experiment, ADR-0087):** an Allocation Assistant that calls two read-only
  tools, revises its plan from rotation feedback, and returns a draft the
  gardener confirms. It has a hand-written loop, a byte-bounded cost per run,
  and a paid evaluation against an enumerating baseline. The evaluation found
  valid drafts in 10 of 10 cases, all automatic checks passed in 7 of 10, and
  some explanations were inaccurate. See [the agent write-up](docs/agent.md).
- **Optional accounts:** the app works without an account. A Google sign-in ties
  the gardens to one account, so they open on every device and only for their
  owner. FastAPI verifies each access token and checks ownership on every
  workspace endpoint, and an account can be deleted with its gardens
  ([ADR-0091](docs/decisions/0091-add-optional-sign-in-with-owned-workspaces.md)).
  The hosted demo does not offer sign-in yet.
- **Reliable persistence:** automatic PostgreSQL sync, revision-checked saves,
  and explicit conflict resolution when another tab saves first.
- **Full-stack delivery:** Next.js, FastAPI, PostgreSQL, Alembic, pgvector,
  Docker Compose, GitHub Actions, Vitest, pytest, and Playwright.

## Five-Minute Demo

The frontend updates described here are local changes and have not been deployed to the hosted demo. Locally, `/` is the landing page and `/gardens` is the app.

### Hosted demo (fastest)

Open the [live demo](https://garden-manager-demo.vercel.app), select **Open app**, then **Load demo garden**,
then walk through steps 4-6 below. Garden, Care, and Next Season are available
online; AI and photo workflows are shown as previews and run in the local app.
In **Next Season**, the rotation check flags a crop family that returns to a bed
too soon. The archived Allocation Assistant has no entry in the app (ADR-0087).
AI Garden Note stays directly available on the Gardens page; the hosted build keeps its assisted-entry restrictions.
The API sleeps on the free tier, so the first request can take about a minute.

### Local (full feature set, including AI)

1. Start the API and database with `docker compose up --build`.
2. In another terminal, run `npm install`, then start the web app with `npm run dev`.
3. Open `http://localhost:3000/gardens` and select **Load demo garden**. The landing page is at `http://localhost:3000`.
4. Select the **Demo Garden** card. Open an area to zoom the plan into it and
   place plants, drag an area to move it, and use **Undo** to reverse a change.
   **Add garden** starts the four-step guided setup on the same canvas.
5. Return to **Gardens** and open **Next Season**. Each row shows what the area grew and which families it rests from;
   choose a plant on the dark 2027 column. A plant whose crop family the bed grew in the last three seasons is flagged.
6. Open **Care** to create a task or record a completed care event. Open
   **Seeds**, choose a city and vegetables, and select **Remind me** to add a
   sowing task to Care.
7. After completing [Enable local AI features](#enable-local-ai-features), write
   a note about a day's work on the Gardens page's **AI Garden Notes** card and
   select **Split into records**. Review the records grouped by garden, then
   save them and check **Care** and its **History**.
8. Open **Plant Guide** to ask a Chinese or English question and inspect the cited source cards.

The demo uses generic data and can be loaded repeatedly. It replaces the
gardens saved in the current browser workspace.

## Architecture

```text
Next.js + React + TypeScript
        |
        | typed workspace requests
        v
FastAPI + Pydantic
        |
        v
PostgreSQL + SQLAlchemy + Alembic + pgvector
        |
        +-- deterministic crop-rotation service
        +-- local AI extraction and plant-knowledge retrieval
        +-- Allocation Assistant: hand-written tool-calling loop
            over the OpenAI API, two read-only tools, server re-check
```

The frontend renders measured growing-area layouts with React-Konva. Garden
data is created in the browser and synced to PostgreSQL automatically the first
time it changes; from then on PostgreSQL is the workspace's write source. Every
save carries a workspace revision, so a stale tab gets an HTTP 409 and a choice
to reload or overwrite instead of silently losing the other tab's work. The full data model
and trade-offs are documented in [Technical Architecture](docs/technical-architecture.md)
and the [Architecture Decision Records](docs/decisions/README.md).

## Local Setup

### Requirements

- Node.js 20 or later
- Docker Desktop
- Optional for local AI: [Ollama](https://ollama.com/)

### Start the application

```bash
docker compose up --build
```

In a separate terminal:

```bash
npm install
npm run dev
```

Open `http://localhost:3000` for the landing page and `http://localhost:3000/gardens` for the app. The API documentation is available at
`http://localhost:8000/docs`.

### Enable local AI features

The local provider uses Ollama. Download the two models once:

```bash
ollama pull qwen3:4b
ollama pull embeddinggemma
```

Keep Ollama running and restart Docker Compose after downloading the models.
Care events and plant-health observations can also be entered manually. Plant Guide answers require the configured embedding and answer models to be available.

AI Garden Note has its own provider setting, `CARE_NOTE_AI_PROVIDER` (default
`ollama`), so switching it does not change Plant Doctor
([ADR-0058](docs/decisions/0058-classify-care-notes-before-filling-a-draft.md)).

In the local app, AI Garden Note turns one note into up to 12 care records
across gardens
([ADR-0085](docs/decisions/0085-split-one-garden-note-into-reviewed-records-across-gardens.md)).
Write or dictate a few sentences on the Gardens page's **AI Garden Notes** card
or from the header's **+ Note**, then select **Split into records**:

- The model splits the note into records of five care types: watering,
  fertilizing, planting, pruning, and pest treatment, with each type's own
  details, such as the fertilizer amount or what was pruned. Unknown fields
  stay empty for you to fill.
- The review groups the records by garden under lime branches from the note.
  Hover a record, a sentence, or a garden to see what belongs together; edit or
  exclude any record.
- Plain code, not the model, matches each record to open Care tasks that are
  due today or overdue, by care type, target, and date. A matched task is
  ticked off when you save, and you can untick it first.
- Planned jobs ("will feed the tomatoes tomorrow") are not recorded. When the
  note gives the type, date, and garden, **Add as a task** creates the Care
  task. Plant questions link to Plant Doctor.
- One save writes every record, finishes the matched tasks, and adds the new
  ones. A note with more than 12 finished jobs is returned whole with a request
  to split it.

The note keeps its draft while you move around the app; keep the tab open until
saving finishes. Failed synchronization retries the same records. Manual entry
remains available. The public demo keeps its single-record note until the new
extraction passes a paid-model evaluation; current automated checks use mocks
and a local Ollama smoke run.

The Allocation Assistant uses the OpenAI API whatever `AI_PROVIDER` is set to.
Put `OPENAI_API_KEY` in the API's environment to run it live; without a key it
reports that the planner is unavailable. Cost limits and the evaluation are in
[the agent write-up](docs/agent.md).

## Verification

Frontend:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

End to end (real Chromium against the real Next.js app, FastAPI, and a fresh
migrated SQLite database on ports 3100/8100; first run needs
`npx playwright install chromium`):

```bash
npm run test:e2e
```

Backend (SQLite by default; point `TEST_DATABASE_URL` at a PostgreSQL database
to run the same suite plus the PostgreSQL-only concurrency tests):

```bash
cd backend
pytest
TEST_DATABASE_URL=postgresql+psycopg://garden@localhost:5433/garden_planner_test pytest
```

GitHub Actions runs frontend lint, type checks, tests, and build; the backend
suite twice (SQLite for speed, then a real PostgreSQL service so the
optimistic-locking `UPDATE` is verified on the production database); one
Playwright end-to-end flow (create a garden, save an edit, plan next season,
reload, and find both served back by the API); and a Docker health check on
pull requests and pushes to `main`.

## Product Boundaries

- One account owns one workspace. Shared gardens and merging two workspaces
  remain outside the current release. A workspace made without an account opens
  for anyone who has its random ID, so use generic data in it.
- The portfolio demo deploys Garden, Care, and Season Planner workflows on
  Vercel, Render, and Supabase. It uses generic data and keeps AI and photo
  features in the local app.
- The Allocation Assistant is an archived experiment
  ([ADR-0087](docs/decisions/0087-focus-the-portfolio-release-on-garden-operations-and-ai-notes.md)).
  Its code, tests, recorded run, and evaluation remain, but the app has no
  entry to it. The evaluation found misleading explanations, so live runs
  stayed closed ([ADR-0057](docs/decisions/0057-keep-live-allocation-runs-closed-after-evaluation.md)).
- Plant Guide uses a small curated source set with visible citations. It
  provides educational guidance and requests more detail when evidence is weak.
- Map-backed yard initialization and yard-wide sun analysis remain deferred
  research work. The operational garden workflow is the active product.

## Additional Documentation

- [Product Brief](docs/product-brief.md)
- [Technical Architecture](docs/technical-architecture.md)
- [Project Strategy](docs/project-strategy.md)
- [AI and RAG Design](docs/ai-rag-agent-design.md)
- [Allocation Assistant: A Small Tool-Calling Agent](docs/agent.md)
- [Portfolio Demo Deployment](docs/portfolio-demo-deployment.md)
- [Architecture Decision Records](docs/decisions/README.md)
