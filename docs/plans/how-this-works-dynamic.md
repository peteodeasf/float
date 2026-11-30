# "How this works" that knows where the clinician is — plan

> **Agreed with Peter 2026-11-30** from the mockup:
> https://claude.ai/artifact/U7Ci67y7zUWmTek7KGNMdc. Builds on `how-this-works.md` and
> `clinician-guide.md`.

## What Peter asked for

"How this works" should detect where the clinician is and what they have already done. Then it shows
gaps, what to do next, and what to do before an action. Example: they try to build a ladder, and
Float says "You haven't done your monitoring yet."

## Today

- Each walkthrough is fixed text. "Before you start" is the same sentence for every patient.
- The Guide already reads the patient's data, but says what to do in treatment, not on this screen.
- The data both need is mostly loaded on the patient page already (`GuideInput`).

## What changes

**1. The panel opens on this patient.** The order becomes: Before you start, Steps, then the rest.
- *Before you start* is a short list, each item checked or not, with the real numbers ("2 of 3
  observations") and a button to the place to do it.
- *Steps* Float can see are checked. The first one not done is marked Next, with Show me.
- *Gaps* show on the step they belong to ("2 of 5 rungs have no Fear Level"). A separate "What's
  missing" list was dropped while making the mockup: it repeated the steps.

**2. A flag on the screen itself.** One line on the card, above its main button, when something that
should come first is not done. It has a link to do it, and "Not needed for this patient".

## Rules

- **It flags, it never blocks** (Peter, 2026-11-30). Blocks and checks live on the screens themselves.
- **A flag goes away once the later work exists.** A child who transfers in with exposures done is
  not told to monitor.
- **Never on a screen the child sees**: not in full screen, the builder, or session mode.
- **At most one flag on a screen**, the earliest thing missing.
- **"Not needed" is saved for that patient** in the Guide's saved ticks, under `skip:` keys. No new
  table or route.
- Never say something is missing until its data has loaded, or when loading failed.
- The Guide and this must agree. They share the numbers (3 observations, 3 rungs) and the Case
  Summary rule. They still read the patient's data separately.

## What each screen checks

The code is the list: `apps/web/src/lib/walkthroughProgress.ts`, one case per walkthrough, with tests.

Only the Ladder and Chat have a line on the screen. The other screens already say what comes first in
their own empty state, so a second line would repeat it. Monitoring comes first on the Ladder; inviting
the child comes first in Chat.

Small rules found while building:
- A finished step folds its explanation away. Clicking its title brings it back.
- A step that is started but not finished (arrows done on 2 of 5 rungs) is not checked, and a later
  step nobody has touched is marked Next ahead of it. Otherwise a clinician could not be pointed at
  setting up an exposure until every rung had an arrow.
- If one thing fails to load, only what depends on it goes unsaid.
- On the Action plan sub-tab the link opened the Guide. It now has its own walkthrough.

## Wording (Peter, 2026-11-30)

"1 rung. Aim for at least 3." was too vague. Every status line is a whole sentence that makes sense
without its heading: what is true, then what to do. "You have one rung on this ladder. Add at least
two more." A test checks that each line is a sentence.

## What Float cannot see

Whether the parent meeting happened, whether a downward arrow was done with the child, and whether
practice happened in session. The clinician ticks the last two in the Guide. The panel can read
those ticks, but must not claim them otherwise.

## Decided (Peter, 2026-11-30)

- **The help feature only flags.** Blocks and checks are needed in certain cases, but they belong to
  the screens themselves, not to this feature.

## For Dr. Walker's review

- What counts as "done your monitoring": form sent, or 3 observations? Built as 3, the number
  the Case Summary needs. 
- A ladder counts as built at 3 rungs, from the Session 3 notes the Guide already uses.

## How to tell it worked

- Tests per screen: nothing done, partly done, all done, later work already exists, marked not needed,
  still loading.
- Screenshots of the Ladder at each of those, against local data.
