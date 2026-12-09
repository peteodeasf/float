# Clinician demo reset — plan

Spec, agreed with Peter: the "Demo accounts and reset" section and the "Data needed beforehand"
tables of the demo flow doc, https://claude.ai/artifact/DUx3DtpUGdDtFfdiGHK35n.

## Goal

One admin button rebuilds the two demo families before each demo, so every live step of the
20-minute clinician demo starts from the same place.

## What gets built

- `backend/app/demo/families.yaml` — all the clinical content for both families (separation
  anxiety, child 10; social anxiety, child 13): monitoring entries, situations, behaviors, rungs,
  downward arrows, accommodations, notes, transcript, the earlier action plan and its 14 days of
  progress. Plain text, one place, so Peter can correct it without touching code. Days are counted
  back from the day of the reset (`days_ago`), or as plan days 1–14.
- `backend/app/demo/reset.py` — reads the file and writes it through the models, like
  `seed_local.py`.
- `POST /admin/demo/reset` — admin only. Returns only when it finished: the families' links are on their patient pages (Peter, 2026-12-09).
- A Reset demo button in the admin dashboard, after Peter approves a mockup.

## Which practice

The demo practice is chosen on the admin dashboard's Demo card (Peter, 2026-12-09: easier than
finding the practice's id for a Railway variable). It is marked by `"demo": true` in that practice's
settings, and only one practice is marked at a time. Peter creates the practice and the demo
clinician in the admin dashboard as usual, sets his own password through the setup link, then
chooses the practice. No password is in the code.

Choosing a practice is refused when it has a patient the reset did not make (any child whose email
is not on the demo address).

The reset refuses:
- when no practice is chosen;
- any practice other than the chosen one (the reset function is given the practice and checks it);
- when the practice has a patient the reset did not make;
- when the practice has no clinician.

## What the reset does

1. Delete the practice's patients with `_delete_patient_cascade` (admin.py), then the demo parent
   accounts. Needs the patient-delete fix (branch `fix-admin-delete-patient`) for every table the
   reset fills; without it the second reset fails.
2. Per family: child and parent accounts (random unusable passwords: nobody signs in as them),
   access grant to the demo clinician, parent link and contact.
3. Monitoring form, sent, with a parent recipient link that works. 13 entries over three weeks,
   about a third Tap & Talk (a note with the parent's words, and the entry written from it).
4. The case summary, stored (`clinical_formulations.preliminary_report`), written by hand to match
   the entries, with the approved note in its session additions so opening the tab does not
   re-run the AI.
5. Suggestions from monitoring (`patient_insights`): situations and behaviors linked to the plan;
   accommodations linked to the plan except two per family, left to tap live.
6. Treatment plan: situations, two or three safety/avoidance behaviors under each, six rungs.
   Downward arrows on rungs 1 and 2 only.
7. Accommodations under each situation, child ratings on most, one parent note.
8. Session notes: one approved (two weeks ago), one draft from a recording (today) with a
   three-speaker transcript.
9. The earlier action plan: started 14 days ago, ends today, shared. Rungs 1 and 2, one or two
   accommodations, one reward. Its 14 days of exposures (done, too hard, missed), the parent's
   answers and the reward.

## Tests

- The reset runs end to end on the test database, twice in a row.
- It refuses another practice, an unset setting, and a practice with a patient it did not make.
- Every state the live demo needs is there after a reset (the doc's list).
- The admin endpoint is admin only.

## Not representable today (say so in the PR)

- Parent answers are one per accommodation per plan, not per week. "Week one Not yet, week two
  Mostly" is written as one answer per item.
- One reward has one "given" tick, so "given week one, not week two" is one given reward.
- Child ratings are numbers; there is no place for the child's words.
