# Made-up exposures showed in the afternoon, or on the wrong day

## Symptom
Building the clinician demo reset (`backend/app/demo/reset.py`), exposures stamped at 18:00 UTC
showed as "Afternoon" on the Ladder tab. Moving them to 7 pm Central fixed that, but then the
Progress tab's graph put every finished exposure one day later than the grid above it.

## Root cause
The two screens read dates differently.
- The Ladder tab takes Morning / Afternoon / Evening from the hour in the viewer's own time zone
  (`setupWhen` in `FlatLadder.tsx`: before 12, before 17, after).
- The Progress grid takes the day in the viewer's time zone (`localDay` in `lib/planProgress.ts`),
  but the graph takes it from the UTC text (`iso.split('T')[0]` in `ProgressTab.tsx`).

7 pm Central is the evening of the same date from Pacific to Eastern, but it is 1 am UTC the next
day. So no single time is right on both screens. A real family finishing an exposure in the evening
hits the same graph bug (it is in `docs/backlog.md`).

## Fix
Scheduled times are 7 pm Central (`_EVENING`). Finished times are 5 pm Central (`_FINISHED`), which
is 11 pm UTC, the same date. Once the graph uses `localDay`, both can be 7 pm.

## How to avoid it next time
When writing made-up times for US families, pick the hour in a US time zone, not UTC, and look at
both the Ladder and Progress tabs. Any screen code that turns a time into a day should use
`localDay`, never the text before the `T`.

## Also learned here: telling demo rows from real ones
The reset deletes patients, so it refuses before deleting anything unless:
- the practice is the one an admin chose on the Demo card (`"demo": true` in its settings);
- every patient in it is on `@demo.example.com`;
- no demo address is held by a login outside the practice (emails are unique, so the build would
  fail after the deletes).

It deletes a demo parent's login with `patient_deletion.delete_parent_account`, which refuses a login
that is also a clinician, manager or patient. Walking down the foreign keys from a clinician's login
would reach all of their patients.
