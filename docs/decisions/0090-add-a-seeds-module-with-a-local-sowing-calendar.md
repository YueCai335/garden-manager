# ADR-0090: Add a Seeds Module with a Local Sowing Calendar

- Status: Accepted on 2026-12-23. In progress.
- Date: 2026-12-23
- Amends:
  [ADR-0087](0087-focus-the-portfolio-release-on-garden-operations-and-ai-notes.md)
  on the release scope (three product areas become four), and
  [ADR-0073](0073-separate-the-landing-page-and-use-a-textured-deep-green-look.md)
  on the header modules.
- Related:
  - [ADR-0004](0004-keep-physics-deterministic.md): dates and
    rules stay deterministic.
  - [ADR-0085](0085-split-one-garden-note-into-reviewed-records-across-gardens.md):
    the care types and their details.
  - [ADR-0080](0080-show-care-as-a-today-board-with-a-separate-history-log.md):
    the Care page that shows reminders.
- Mockup: [design/seeds-page/seeds.html](../../design/seeds-page/seeds.html)
- Plan: [docs/seeds-page-plan.md](../seeds-page-plan.md)

## Context

A gardener in a cold climate starts many vegetables indoors weeks before they
can go outside. Each vegetable has its own period, and the period moves with
the city. The owner does this every spring from memory and wants the app to
answer three questions when it opens: what can I sow now, what have I missed,
and what comes later.

Nobody can know this year's last frost in advance, so a single exact date
would be false precision. The answer has to be a period, with a named source.

The app has no location, no frost data, and no way to tell indoor sowing from
planting outdoors.

## Decision

### Product

1. **Seeds is its own module** at `/seeds`, in the header all year, in the
   order Gardens, Care, Seeds, Next Season. It belongs to the workspace, not
   to one garden, because seedlings grow at home before they go to a garden.
2. **One row per vegetable, one line for today.** Each row has a picture, a
   name, a sentence, one bar for the sowing period, and one button. A single
   vertical line marks today across every row. Before the line the bar is an
   outline, under the line it is solid green, and after the line it is gray.
3. **The gardener picks the vegetables.** The first visit suggests vegetables
   already in the gardens or in next season's plan. The gardener adds or
   removes them on a picture wall. The calendar shows only those.
4. **The gardener picks a city** from seven: Montréal, Québec City, Ottawa,
   Waterloo, Toronto, Winnipeg, and Vancouver. "My garden is" moves every date
   up to two weeks earlier or later. The app does not read the device location.

### Date rule

5. A sowing period is the plant-out date minus the weeks the seedling needs.
   - **Weeks:** Rutgers NJAES FS787, table 3. It also marks each vegetable as
     cool season or warm season.
   - **Cool season** (onion, leek, broccoli, cabbage, lettuce): plant out at
     the date by which the last frost had passed in 90% of the years.
   - **Warm season** (eggplant, pepper, tomato, cucumber, zucchini): plant out
     when the average night reaches 10 °C. University of Minnesota Extension
     says to wait for nights above 50 °F (10 °C) for eggplant.
   - **Temperatures:** daily minimums from Environment and Climate Change
     Canada (ECCC), 1997 to 2026.
6. The two dates per city are computed once by a script and committed as a
   small data file with the station IDs and the year count. The app makes no
   weather request at run time.
7. The page states that the period is a guide from past weather, not a
   forecast, and names both sources.

### Data

8. **Sowing becomes the sixth care type**, `sowing`, with the existing
   `plantName` and `plantCount` details. "Remind me" creates a workspace care
   task on the first day of the period. "I sowed it" completes that task, or
   adds a care record when there is none. Care, its history, and Seeds read
   the same records. The AI Garden Note contract keeps its own list of five
   types, so its prompt schema and its evaluation do not change.
9. The workspace stores `seedSettings`: the city, the shift in weeks, and the
   chosen vegetables. It is optional, so existing workspaces stay valid.
10. The first version has no AI. AI Garden Note does not read sowing notes yet.

## Rationale

- One line across all rows answers "past, now, or not yet" by position. Three
  earlier drafts made the owner read dates or decode colors.
- Frost alone does not explain when tender plants go out. A first rule of "90%
  last frost plus two weeks" matched Montréal, but it put Winnipeg plants out
  on June 17, while the Almanac's Winnipeg calendar says June 4 to 11. The
  10 °C rule gives June 10 and still gives May 23 for Montréal. It also
  replaces a fitted number with a published threshold.
- Reusing care records keeps one source of truth. A separate sowing log would
  repeat the reminder, completion, history, and undo that Care already has.
- Seven precomputed cities need no key, no request, and no failure state, and
  each can be checked against a published calendar.

## Evidence

The rule was compared with a published calendar for six cities: 55 pairs of a
city and a vegetable. In 46 pairs the two periods overlap or sit at most 7
days apart. The other 9 are all later than the published calendar:

| City | Vegetable | Days later |
| --- | --- | --- |
| Québec City | Cucumber, zucchini, tomato | 25, 15, 11 |
| Winnipeg | Lettuce, cucumber | 13, 13 |
| Toronto | Cucumber, zucchini | 13, 13 |
| Ottawa | Cucumber, zucchini | 9, 9 |

Seven of the nine are cucumber or zucchini, where the calendars allow more
weeks indoors than the 2 to 3 weeks in the Rutgers table. The calendars for
Montréal, Québec City, and Vancouver come from local organizations. Those for
Ottawa, Toronto, and Winnipeg come from the Old Farmer's Almanac, which is
itself calculated from frost dates. Waterloo has no comparison. The full table
is in the plan.

## Alternatives Considered

### Put the calendar in Next Season

Next Season decides which bed grows what. The owner rejected this: sowing is a
separate job that matters for a few months a year.

### Show the module only in sowing season

It keeps the header shorter, but hides past sowing records for most of the
year and hides the feature from a visitor in autumn. The owner chose all year.

### Copy a published calendar for each city

It is simple and local, but such calendars exist only for some cities, use
different vegetables, and have their own terms. A rule covers every city the
same way, and the calendars serve as its test.

### Use hardiness zones

Zones describe how cold the winter gets, not when spring frost ends or when
nights warm up, so they cannot give a sowing date by themselves.

### Show a "late but still possible" period

The owner asked what can still be sown. No source was found for how late is
too late, so the page says how many days have passed and still lets the
gardener record a late sowing.

## Consequences

- The header has four modules, and the landing page, the README, and the
  project strategy need the new scope.
- A sixth care type touches every place that lists care types: labels, icon,
  color tokens, forms, history filter, the API schema, and their tests. The
  care type column is a plain string, so it needs no migration.
- `seedSettings` needs one nullable JSON column and a migration.
- An older app version rejects a workspace that contains sowing records, so
  the API deploys before the web app.
- Airport stations can differ from a home garden. The shift control covers it.
- Ten vegetable photos need a free license and an entry in `CREDITS.md`.

## Reconsideration

Revisit the rule if a gardener's own records show it early or late by more
than two weeks for two springs, or if a local source gives a better threshold
for cucumber and zucchini. Revisit the city list when a user needs another
city. Revisit AI when there is at least one spring of sowing records to ask
about.
