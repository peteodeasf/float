# Action plan: Save, Add, and scheduling exposures

Peter, 2026-12-03. Builds on `action-plan-drafts.md`.
Mockup: https://claude.ai/artifact/BsREKKi4q3bpiQQxyRitNu (waiting for Peter's OK).

## What Peter asked for

1. **Save, and a separate Share.** Editing a draft has Cancel and **Save** (was Save draft and
   Save and share). **Share with family** stays on the draft card, where it already is.
2. **Add any exposure, set it up afterward.** In "Add an exposure", every rung has one button,
   **Add**. The Not ready label, Set it up and Add to draft go away. On the plan, a line that is not
   set up with High confidence shows its level and Set it up / Edit set-up, as drafts do today.
3. **One option, Schedule, in Set it up.** "They pick the day at home" and "Pick days" become one
   **Schedule** button. Tapped, it shows the days and time of day. Not tapped, the exposure is
   saved with no day. The child can still pick a day at home, as now (Peter's answer, 2026-12-03).
4. **Schedule every exposure on the plan at once.** A **Schedule exposures** button on the plan's
   Exposures group. Two layouts mocked up for Peter to choose between:
   - A: pick the exposures, then one set of days and one time of day for all of them.
   - B: a grid, one row per exposure and one column per day of the plan, with a time of day per row.
   Only days inside the plan's dates. An exposure not yet set up can't be scheduled; its row says
   "Set it up first". Scheduling replaces the days already scheduled for that exposure.

## A plan the family already sees (Peter's answer, 2026-12-03)

An exposure can now go on a shared plan before it is set up with High confidence. It is saved, but
**the family does not see it** until it is set up with High confidence. The clinician sees it with
its level and Set it up. Drafts are unchanged: Share with family still needs every exposure ready.

This changes what the parent and child apps return, so it gets `/security-review`, and the PR waits
for Peter's review.

## Backend

- Action plan save: a shared plan may hold exposures that are not ready.
- Parent and child action plan reads leave out exposure lines that are not set up with High
  confidence. Their tick routes refuse those lines.
- New clinician route to schedule exposures in one go: for each rung, the days and time of day.
  Each day becomes its own exposure, the same as Set it up with several days today. Only pending
  exposures set up on that rung are changed. Same access checks as `session-setup`.

## Clinical note (for Dr. Walker's review queue)

- An exposure can sit on a shared plan, hidden from the family, until it is set up with High
  confidence. Before, the clinician could not add it at all.
- Set it up no longer asks "pick at home or pick days"; leaving it unscheduled is the default.

## Peter's review of the mockup (2026-12-03)

- Layout **B**, the grid.
- The edit card header says **Action plan** with a Draft label, not "Edit draft".
- While the scheduling panel is open, its button is gone (as "+ Add an exposure" does), so there is
  no tinted button to read as a second action.
- The panel's button says **Save**. (Where it goes is settled in round 2: bottom right.)
- The note box says **Add a note for the patient**.
- A ready exposure shows a Ready label. One that isn't ready shows its level and a button to set it up.

## Second round (Peter, 2026-12-03): one flow for set-up and scheduling

Peter: no buttons beside the exposures on the plan. One button below them that sets up and
schedules all of them together. Going through each exposure one at a time was too confusing.

Mockup, round 2 (same link):
- The plan shows each exposure with its days, or "Not set up". No buttons on the lines. Below them:
  **+ Add an exposure**, **Set up and schedule**, and a line saying how many still need setting up.
- **Set up and schedule** opens the full-screen set-up the child sees. A row of steps across the top
  names each exposure, then Schedule. Exposures already set up are ticked and skipped; tapping one
  opens it again. Each exposure gets the same questions as today, without the "When" question.
  The button at the bottom right says **Next: <the next exposure>**.
- The last step is **Schedule**: the grid (layout B), one row per exposure, one column per day of
  the plan, a time of day per row. **Save** at the bottom right.
- Buttons go at the bottom right. That's the rule in `sessionKit.tsx` (`panelFooter`): on the
  ladder and on accommodations, Save sits at the bottom right.

Still open:
- What happens when the child's confidence is Low or Medium partway through. (A clinical question.)

## Third and fourth rounds (Peter, 2026-12-03)

- The plan: no status on each exposure. One status, next to the "Exposures" heading. The line
  counting how many still need setting up is gone.
- Set-up screen: **2b**. The exposure's name shows once, as the heading. "Exposure 2 of 3" and the
  progress bar sit with Back and Next in one bar fixed to the bottom. No line between questions,
  an even 32px gap instead. No Fear Level number beside the name. The instruction line shows on the
  first exposure only. The button says "Next exposure".
- **Both set-up screens change to 2b**: this flow, and Set it up on the ladder (`SessionSetupSheet`).
- The progress bar is the one from the education quiz (`.edu-dots`). Peter has seen this.
- Schedule grid: a checkbox per day, the action plan's own checkbox, with thin row lines.

## Fifth round (Peter, 2026-12-03)

- **Low or Medium confidence:** the clinician can carry on. A reminder shows under the question, in
  the app's warning box (the one `BehaviorPanel.tsx` uses). It recommends High, and how to get
  there, from `clinicianGuide.ts`. Nothing is blocked. (Clinical, for Dr. Walker's queue.)
- **Status by the "Exposures" heading:** "Not set up" is right while any exposure isn't set up.
- **Order in the flow:** exposures not set up come first, then the ones already set up, then Schedule.
- **No hiding.** This replaces "A plan the family already sees" above. A plan can't be shared with
  the family until every exposure is set up. Editing a shared plan: Save stays off until every
  exposure is set up. The parent and child apps don't change.
- **Scheduling happens only on the action plan.** Set it up on the ladder loses its "When will you
  do it?" question. Days outside a plan's dates can't be picked, so that question is gone.
- **Time of day is optional** in the schedule grid ("Any time").
- **Days beside an exposure are short:** "Thu, Sat". No dates, no time of day.

## Sixth round (Peter, 2026-12-03)

- Reminder wording: "Confidence is Medium. We recommend that it is High. Think about adjusting the
  exposure to make it more doable." (Low says Low.)
- Time of day defaults to **Any time**.
- **Sharing:** an exposure set up with Low or Medium confidence counts as set up. Sharing is not
  stopped; the High-confidence rule becomes a recommendation. This replaces the High-confidence
  check in `action-plan-drafts.md`. (Clinical, for Dr. Walker's queue.)
