# Checking off accommodations on the action plan

**Status:** agreed with Peter 2026-11-29 (version A of the mockup). Builds on
`accommodations-through-action-plan.md`.
Mockup: https://claude.ai/artifact/9izPnL38rKhNjXfFDUozgv

## Decisions (Peter, 2026-11-29)

- The parent checks off each accommodation on the action plan in their app, under "For you".
- The clinician can record the same thing on the action plan, at a check-in or in session. It
  replaces the tick an accommodation has there today.
- **The record is for the period of the action plan. There is no weekly record.**
- The question on the parent's Progress screen goes away, so they are not asked twice.
- The Progress tab shows the answer and who entered it: the parent or the clinician.
- Two parents each have their own answer. The clinician's is kept beside them, never over them.
- The reminder email and the clinician's missed check-in flag both stop once the clinician has
  answered.
- Never ask a parent to say they "gave in": a parent will not want to. "Every time / Mostly / Not yet"
  for the parent and the clinician.
- No explaining labels on the screens ("Entered by you, with the parent" is out). Show a parent's
  name only beside an answer they gave.

## Follows from dropping the weeks (put to Peter 2026-11-29; he said build)

- **Reminder email:** once, from 6pm the evening before the plan's last day, to a parent who has an
  accommodation with no answer from them and none from the clinician. It replaces the Sunday email.
  Peter was first told the last day itself. Review found that email would hardly ever go: the last day
  is usually the session, where sharing the next plan takes this one out of the parent's app.
- **Missed flag:** "No answer from the parent on the last action plan", from the day after the plan
  ends, until each of its accommodations has an answer from that parent or the clinician, or the next
  plan ends. A line the parent only got on the plan's last day is not counted.
  The day is the parent's own, not UTC.
- **Closed treatment screen:** counts answers on all plans, not weeks.

## Build

- **Data:** a new table with one row per plan line and person: the line, who answered (parent or
  clinician, and the user), the answer, when. Additive migration. Clinicians share one answer per
  line. `accommodation_checkins` stays, unused.
- **Done count** on the plan: an accommodation counts once anyone has answered for it.
- **When:** the parent can answer and change it while the plan is the one in their app. The clinician
  can answer on a current or closed plan. Nobody can on a draft.
- **Progress tab:** the Parent box on each plan shows every answer and who gave it. The Weekly
  check-ins card goes.
- **Access:** a parent can write only to a shared plan of their own child, and only on accommodation
  lines. The child never sees these answers. A parent does not see the other parent's or the
  clinician's answer. `/security-review` required.

## Clinical (Dr. Walker review queue)

Parent accommodation work is recorded once per plan instead of once a week.
