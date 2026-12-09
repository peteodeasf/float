# Progress tab around the action plan

Step 3 of `action-plan-centred-treatment.md`. Mockup agreed with Peter 2026-11-28:
https://claude.ai/artifact/3bRyryh7o8z9KDdaQ7TmqY#artboard-Progress and `#artboard-ProgressAll`.

## Redesign, agreed 2026-12-08 (Peter chose design A)

Mockup: https://claude.ai/artifact/K6xXcKznHZiMkZZzqpfNaY#artboard-Simple. It replaces the layout
below once built. Not built yet: Peter says when.

- One action plan at a time, with Earlier / Later buttons to step between plans.
- One line of numbers at the top: exposures done of those due, tried but too hard, not done, coming
  up, and how often the feared outcome happened.
- **Exposures first, on their own.** One row per exposure on the plan, with a column for each day of
  the plan. On a done day: two small bars, Belief in Prediction before and after, with the numbers,
  and a small tick. Too hard, not done and coming up are small marks (◐ ✗ ○). A day with nothing
  scheduled is blank. "Happened" replaces the tick on a day the feared outcome happened. At the end
  of the row: times done, and times the feared outcome happened. The child's reason on a too-hard
  day sits under the exposure's name.
- **Everything else below, apart from the exposures:** one strip with the child's tools and
  strategies, the parent's items (accommodation answers), and rewards. No rewards or tools in the
  exposure rows.
- No heavy filled checkmarks; the key is shown once.

Not decided: whether Fear Level appears (left off the mockup), and where progress across plans
(the graph, metrics over time) goes, since design A shows one plan at a time.

## What the therapist wants to see (Peter, 2026-11-28)

- Did the child do each exposure, how often, on which days.
- Fear Level and Belief in Prediction, before and after, for each time.
- When not done: whether they tried and found it too hard (different from not doing it; "exposures
  attempted is a good metric"), and why.
- Whether the feared outcome happened, each time.
- The child's to-dos, the parent's accommodations and to-dos, and whether rewards were given.
- Readable quickly: marks and numbers, not sentences.

## Layout

A switch: **This plan / All plans**.

- **This plan.** The current shared plan (else the latest). One grid per exposure on it: a column
  per day it was scheduled or done in the plan's dates; rows Did it (✓ done, ◐ tried, too hard, ✗
  not done, ○ coming up), Fear Level, Belief, Feared outcome. Header: tried, done, too hard, not
  done. Then three boxes: the child's to-dos, parent (accommodations with the weekly check-in answer;
  how-to-help lines), rewards (given or not). Then the existing graph, then earlier plans, each of
  which opens in this view.
- **All plans.** The same grids across every shared plan, a plan label and divider over each plan's
  columns. Then one table of the other items with a column per plan.

The summary numbers band and the week strip go. The parent progress section below stays.

## Data

- "Not done": a scheduled day has passed and nothing was recorded. "Too hard": the child reported
  it (`status = too_hard`), which saves the time and now also the reason.
- New column `experiments.too_hard_reason` (additive migration). Until now the reason only went to
  the clinician as a chat message. Older "too hard" rows have no reason.
- The clinician's exposure list returned the latest 50; raised to 1000 so All plans is complete.
- A day belongs to the plan whose dates contain it; on the day one plan ends and the next starts, the
  newer plan.

## Not in this build

- Parents ticking how-to-help lines (parent app change; Peter prefers to discuss, a weekly
  "every time / mostly / not really" was suggested).
- Linking a reward to what earns it (needs definition).
- Clinician reminders (after this is reviewed).

## Simplified, 2026-12-09

Dr. Walker found the first version overwhelming. Agreed with Peter, reviewing live:
mockup https://claude.ai/artifact/H3G324nWke4nf4MS4X1u6Q.

- No graphs. "Progress over time" is removed; no bars in the grid.
- Each scheduled day is one round icon: done, too hard, not done, coming up. A day with
  nothing scheduled is blank. No checkmarks under scores, no Done or feared-outcome columns.
- Clicking a day shows that day only, under its row: Fear Level expected and felt (felt as the
  Fear Level badge), belief in the prediction before and after, whether the feared outcome
  happened, and what the child learned. A too-hard day shows the child's reason. Nothing is
  written under the exposure name.
- Totals: exposures done, and times the feared outcome happened.
- Parent work shows the parent's name (from the patient's parent contacts), never the login
  email, and says "Rachel held the line most of the time".
- The tools and strategies column only shows when the plan has tools.
