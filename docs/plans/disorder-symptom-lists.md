# Disorder symptom lists as background for the AI — plan

**Status:** approved by Peter 2026-12-04. Step 1 built.

## Goal

Peter gave a list per disorder of what monitoring data tends to show. It is saved in
`backend/app/data/disorder_symptom_lists.md`, with the backend, because the backend reads it. The
aim is better AI output overall. There is no known defect being fixed.

Peter's order, 2026-12-04:

1. **This plan.** Give the lists to the AI as background for the Case Summary, so it recognizes more
   behaviors and sorts them correctly.
2. **Next.** Practice monitoring logs per disorder, written from the lists, run through the eval, and
   a plain report of where the AI does well and badly.
3. **Later.** See whether the lists can help the ladder builder's suggestions.

Each is its own PR. This plan covers step 1 in detail and steps 2 and 3 in outline.

## Peter's clinical rules

- The AI never indicates a diagnosis.
- Saying a type of behavior *may be typical* of a disorder is probably okay. Where and how that
  would show is not decided. **Nothing in step 1 shows it anywhere.**
- The lists are one clinician's reference, not rules. The prompt says so, and they are not turned
  into "if X then Y" instructions.

## What the AI does today

The Case Summary is built by two calls, then session notes add to it:

| Call | Prompt | What it does |
|---|---|---|
| The list | `EXTRACTION_SYSTEM_PROMPT`, `patients.py` | Pulls situations, behaviors and accommodations out of the log. **This is where each behavior is sorted into avoidance, safety, escape or unclear.** |
| The report | `PRELIMINARY_REPORT_SYSTEM_PROMPT`, `patients.py` | Writes the Case Summary from that list plus the log. |
| Session notes | `SESSION_SUMMARY_SYSTEM_PROMPT`, `session_analysis_service.py` | Adds what an approved session note says. |

So the sorting Peter wants to improve happens mostly in the first call, not the report.

Two lines in the first call's prompt pull against this work:

- "Do not let any suspected diagnosis influence the classification."
- "Out of scope: OCD, rituals, and compulsions."

## Step 1 — the change

1. **One block of background text,** built from the saved lists file, added to all three prompts.
   It says:
   - These are one clinician's notes on what children with different kinds of anxiety often show.
     Use them to recognize and sort behaviors that are in the log.
   - Never add a situation, behavior or accommodation that the log does not describe, even if the
     list makes it likely.
   - Never name a disorder or suggest a diagnosis in anything you write.
   - Body symptoms (racing heart, stomachache) and thoughts are not behaviors. Do not list them as
     behaviors.
2. **The two lines above** are reworded: the lists may help sort a behavior, but never a guess about
   which disorder the child has. OCD is no longer out of scope, since Peter's list covers rituals.
3. **The prompt reads the lists file,** so editing the file updates the AI. No copy in the code.
4. **A new automatic check:** no disorder name appears in anything the AI returns. Both test tools
   run it on every case.

Nothing else changes: same screens, same sections, same output shape.

## Measuring before and after

Two existing test sets, each run on today's prompts and then on the new ones:

- **The list call:** the test tool in `AI-dev/Extraction Loop/float_harness`. 18 parent notes with
  answers a clinician confirmed. It scores how many behaviors got the right type (today 126 or 127
  out of 144).
- **The Case Summary:** the eval in `backend/evals/preliminary_report/`. 14 cases, 11 of them unseen
  by the prompt. I score each by the rubric there and show Peter the reports side by side where they
  differ.

Both sets are small. A difference of one or two behaviors is within the run-to-run wobble. I will
say that plainly, and not claim a gain from it.

## Risks

- **Clinical logic.** This changes how behaviors are sorted. Peter reviews the PR. It is added to the
  Dr. Walker review queue below.
- **The AI hints at a diagnosis.** The automatic check above, plus reading every output.
- **The AI adds behaviors the log does not show,** because the list makes them likely. The rubric's
  "nothing invented" score is the one to watch.
- **Longer prompts.** Each call grows by about 2,000 words of background. Cost per Case Summary
  refresh goes up a little. No speed problem expected.
- No data access, login or role change. No migration.

## Step 1 results, 2026-12-04

Each test set was run twice on the old prompts and twice on the new ones. Both sets are small, so
none of this is proof of a gain.

**The list call** (18 notes, 42 behaviors with clinician-confirmed types). Same result in both runs.

| | Before | After |
|---|---|---|
| Behavior types right | 34 of 42 | 33 of 42 |

- Better: the school drop-off case. Kicking the seat and yelling are now safety behaviors, which
  matches the confirmed answer. Before, they were "unclear".
- Worse: in the math homework case, "stops as soon as the parent gets up" is now escape. The
  confirmed answer counts it under sitting with the parent. In the separation case, the crying is
  now "unclear" instead of safety.
- It now leaves out "felt sick" and "didn't sleep much", as you asked. The test tool's own AI
  scorer marks those as missing details, so its score for faithful wording went down. That is the
  rule working, not a fault.

**The Case Summary** (14 cases). One before and one after report per case, scored by a separate AI
against the rubric, without knowing which was which. A clinician has not scored them.

| | Before | After |
|---|---|---|
| Body symptoms or thoughts listed as behaviors | 7 cases | 2 cases |
| Something made up (rubric) | 1 case | 0 |
| Fear Level wrong for a situation with no number given | 1 case | 2 cases |
| Acceptable as a starting draft | 13 of 14 | 14 of 14 |

- After was better in 6 cases (in 3 of them only slightly), before was better in 1, and they were
  about the same or mixed in 7.
- The made-up item before: the AI gave a situation a Fear Level of 6 when the parent gave none.
- After, two situations with no Fear Level showed 0. That is wrong, but at least it is obvious.
- **Disorder names.** Before the change, the contamination case's AI output said the behaviors were
  "consistent with OCD", in both runs. That came from the old "OCD is out of scope" line. After the
  change, no output in any run named a disorder.
- Both versions use British spellings in places. That is not new. It is in the backlog.

## Step 2 — practice logs (outline)

Separate PR, after step 1. For each disorder on the list, a few made-up monitoring logs written the
way a parent writes, with the answer key drawn from the list. They go in
`backend/evals/preliminary_report/cases/` and are run before and after. The report to Peter says
what the AI got right and wrong, case by case, and the sample size. Answer keys are drafts until
Peter checks them.

## Step 3 — ladder builder suggestions (outline)

Not planned yet. One thing to settle first: `docs/plans/patient-specific-suggestions.md` says a
suggestion may only come from this patient's own record, never from what children in general do.
The lists are about children in general. They could help word or sort a suggestion, but not
propose a new one, unless Peter changes that rule.

## Peter's answers, 2026-12-04

1. The lists go into all three prompts: the list, the report and session notes.
2. OCD is included.
3. No separate body symptoms section. Body symptoms stay out of the Case Summary, and the AI is told
   they are not behaviors.

## Dr. Walker review queue

- **The AI is given Peter's per-disorder lists as background** for sorting behaviors in the Case
  Summary. It is told never to name a disorder and never to add what the log does not show. Peter
  decided 2026-12-04 that the AI never indicates a diagnosis.
