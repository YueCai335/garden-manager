# ADR-0089: Show the Season Planner on the Landing Page as a Rotation Sheet

- Status: Accepted on 2026-12-15. Implemented on 2026-12-15.
- Date: 2026-12-15
- Amends: [ADR-0073](0073-separate-the-landing-page-and-use-a-textured-deep-green-look.md)
  (phase S6b): the form of the Season Planner showcase was left open. This ADR
  decides it for the Season Planner section only.
- Related:
  - [ADR-0084](0084-show-the-garden-plan-on-the-landing-page-as-an-exploded-build.md)
    and [ADR-0088](0088-show-the-ai-note-on-the-landing-page-as-a-live-split.md):
    the two showcases above this one. This section shares their frame, step
    cards, and white stage.
  - [ADR-0082](0082-show-next-season-as-a-rotation-sheet-with-a-dark-plan-lane.md):
    the Next Season page this section demonstrates, with its rotation sheet
    and dark plan lane.
  - [ADR-0025](0025-use-three-season-crop-rotation-warnings.md): the
    three-season rotation rule.
  - [ADR-0087](0087-focus-the-portfolio-release-on-garden-operations-and-ai-notes.md):
    AI Garden Note is the sole featured AI workflow, and the deterministic Next
    Season workflow takes the primary presentation over the Allocation
    Assistant.
  - [ADR-0076](0076-color-each-plant-type-from-a-shared-muted-palette.md):
    plant colors.
- Approved mockups: [design/landing-season-section/season.html](../../design/landing-season-section/season.html)
  (desktop and tablet) and [design/landing-season-section/phone.html](../../design/landing-season-section/phone.html)
  (phone, option B)

## Context

The landing page presents the product in three sections in the order of a
growing season: Garden Plan, AI Note, and Season Planner. The first two are
animated showcases. The Season Planner section is still a placeholder with a
title, two bullet points, and a "Try it" link. It is about half the height of
the sections above it.

Its second bullet point says that an AI assistant drafts the plan. ADR-0087
froze the Allocation Assistant and gave the deterministic rotation check the
primary presentation, so the copy no longer matches the release.

On 2026-12-15 the owner compared three directions in an inline sketch: a
four-year timeline of small garden maps, a rotation sheet with a 2027 lane,
and stacked year layers in 2.5D. The owner chose the rotation sheet. It is
less striking than the other two, but it reads more clearly. The owner then
approved a full-size mockup the same day, and chose the card layout (option
B) out of two phone options.

## Decision

The Season Planner section is a **rotation sheet** showcase. It uses the same
16 px textured frame, 172 px textured strip, and white stage as the AI Note
section. Its 2027 lane gives it its own outline.

1. **Strip.** The kicker "03 Season Planner" and the headline "Plan next season
   around crop rotation" sit on the left. Three frosted step cards sit in a row
   on the right: 01 What each bed grew, 02 Repeats get flagged, 03 Plan where
   it fits. The active step brightens, as in the other two sections.
2. **Sample garden.** The stage shows the 10 × 6 m backyard from the Garden
   Plan section: Raised bed 1, Raised bed 2, Pot 1, Pot 2, and the in-ground
   bed. Its 2026 season is the planting drawn in that section. A label reads
   "Sample garden · the backyard from 01". The data is fixed landing data.

   | Area | 2024 | 2025 | 2026 | 2027 plan |
   | --- | --- | --- | --- | --- |
   | Raised bed 1 | Lettuce | Bean | Tomato | Carrot |
   | Raised bed 2 | Bean | Carrot | Lettuce | Tomato |
   | Pot 1 | Basil | Basil | Basil | Basil |
   | Pot 2 | Marigold | Marigold | Marigold | Marigold |
   | In-ground bed | Tomato | Lettuce | Carrot | Bean |

3. **Sheet.** One row per planting area, with a row number, the area name,
   and its kind. The columns are 2024, 2025, and 2026. Each cell shows the
   plant's color dot, its name, and its crop family on a second line. Basil
   and Marigold read "Herb · no family" and "Flower · no family", which shows
   why the check never flags them. The sheet has no "Rest from" column: the
   family line under each plant shows the repeat directly.
4. **2027 lane.** The plan column is a dark slab cut from the hero's leaf
   photo. It stands out of the sheet above and below, as on the Next Season
   page. Its head shows "Planting plan", the year in the display font, a
   white progress bar, and "n of 5 planned". Empty rows show a dashed
   "+ Choose a plant".
5. **Sequence.** It runs for about 11 seconds.
   - Step 01: the three seasons fill in one column at a time.
   - Step 02: a tomato lands in Raised bed 1. The check reads that row's 2024
     and 2025 cells, then finds the 2026 tomato. That cell turns amber, and an
     amber dashed wire runs to the tomato, which carries the tag "Nightshade
     again". The lane head adds "1 to check".
   - Step 03: the tomato glides to Raised bed 2 and gets a "Fits" tag. Carrot,
     Bean, Basil, and Marigold follow, and the head reaches "5 of 5 planned".
   - A summary line appears: "The rotation check is a rule, not a guess. It
     runs on your own planting history."
6. **Real rule.** The build computes each flag with the app's own rotation
   functions (`recentHistory`, `recentFamilies`, and `repeatedFamily` in
   `src/lib/seasonPlanner.ts`) on the sample data. The flag is computed, not
   written by hand, and a unit test asserts it.
7. **Playback.** It plays once when the stage scrolls into view and stops on
   the final plan. "Replay" plays it again. With `prefers-reduced-motion`, or
   without IntersectionObserver, the section shows the final plan without
   motion. "Try it" opens `/season`.
8. **Color.** Deep green, neutrals, and the plant colors. The five plants
   shared with the Garden Plan section keep their colors from that section.
   Bean takes a palette color those five do not use. The repeat flag uses
   the app's amber warning tone, as on the Next Season page. The section does
   not use the lime accent.
9. **Copy.** The section's entry in `landingFeatures.ts` changes from text and
   points to a showcase with three steps and a summary, like the other two.
   The AI assistant bullet is removed.
10. **Tablet.** At 860 px and narrower the strip stacks its headline above
    the step cards, and each step shrinks to one line, as in the AI Note
    section. The sheet keeps its three year columns and the lane, both
    narrower. Basil and Marigold read "No family". The lane head drops
    "1 to check", because the flag icon shows it.
11. **Phone.** At 520 px and narrower the sheet becomes cards, as on the Next
    Season page at phone width (ADR-0082). A dark "Planting plan 2027" tile
    with the progress bar and count sits on top. Below it, each planting area
    is one white card: the area name, its 2027 plan as a dark pill on the
    right (or a dashed "+ Choose"), and three chips for 2024, 2025, and 2026
    with the plant's color dot and name. The flag turns the card border and
    the 2026 chip amber and adds the line "Nightshade again · grew here in
    2026". A plant that passes adds "Fits · rested from nightshade" (or its
    own family). Steps 01 to 03 play as on the desktop. Nothing scrolls
    sideways at 390 px.

## Rationale

- Crop rotation is a before-and-after relation between seasons. A sheet with
  one row per area and one column per year shows it without a sentence.
- The sheet and the dark lane match the real Next Season page, so a visitor
  who clicks "Try it" recognizes what they saw.
- Reusing the backyard from the Garden Plan section ties the first and last
  sections together: the same garden, three seasons later.
- The family line under each plant makes the rule visible: the visitor sees
  "Nightshade" in 2026 and "Nightshade again" in 2027.
- Computing the flag with the app's own functions keeps the showcase honest
  and gives an interviewer a concrete, tested rule to ask about.
- The lane that stands out of the sheet keeps the shared frame while changing
  the outline, which answers the owner's concern that a repeated layout reads
  as a copy.

## Alternatives Considered

### A four-year timeline of garden maps

Four small maps of the backyard in a row, with 2027 on a dark tile, and the
text slab on the right. It is more visual, but small maps make each bed's
history hard to read. The owner preferred the sheet for clarity.

### Stacked year layers in 2.5D

Each year is a layer of the garden, and a beam reads one bed's history. It is
the most striking option, but it repeats the Garden Plan section's exploded
build and would read as a copy.

### Keep the "Rest from" column from the app

The first full-size draft had it. At landing width its family tags stacked
into three lines and overflowed the rows. The family line under each plant
shows the same fact more directly.

### A compressed sheet on the phone

The phone kept the sheet and the lane at 390 px, with a note under the sheet
explaining the flag. It looks like the desktop, but each cell has room only
for the plant name, so it loses the crop family that the rule is about. The
owner chose the cards, which keep the reason in each card and match the app's
phone layout.

### Show the Allocation Assistant drafting the plan

ADR-0087 froze the assistant and keeps live runs closed. Showing it here
would advertise a feature the release does not offer.

## Consequences

- The landing page has three animated showcases on one shared frame and step
  card style. The Season Planner module composes the frame, strip, step
  cards, and buttons from the AI Note module with CSS Modules `composes`, so a
  change there reaches both sections.
- Every landing section is now a showcase, so the plain text-and-bullets
  section and its styles leave the landing page.
- The landing sample adds Bean and two earlier seasons to the backyard. This
  data stays in the landing code and does not follow the demo workspace.
- The section adds no image download. It reuses the hero still for the lane
  texture.
- Landing tests cover the final state, reduced motion, the computed flag, and
  the "Try it" link.

## Reconsideration

Revisit if the Next Season page changes its sheet or lane enough that the
showcase no longer matches the product, if the rotation rule changes its
window or its families, or if the Allocation Assistant returns to the release.
