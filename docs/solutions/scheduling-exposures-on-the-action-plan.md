# Scheduling exposures on the action plan

**2026-12-03.** Worked out while building Set up and schedule (`docs/plans/action-plan-scheduling.md`).

## How a schedule is saved

One exposure on a rung can have several days. Each day is its own `experiments` row.
`POST /patients/{id}/exposures/schedule` (`schedule_exposures` in
`backend/app/services/experiment_service.py`) makes a rung's pending rows (planned or committed)
match the days sent:

- The newest pending row that is set up is the model. Its answers are copied to new days.
- Existing rows are reused first. Days beyond them are new copies. Rows left over are deleted.
- No days sent leaves one planned row with no day, so the set-up answers are kept.

Deleting is safe because no table has a foreign key to `experiments`.

Setting up again from the ladder (`save_session_setup`, no days sent) now changes the answers on
every pending row of the rung. Before, it made a new row, which would have added a stray exposure
next to the scheduled ones.

## "Any time" has no time of day

"Any time" is saved as a day with `scheduled_time_bucket` null. The day is stamped at 12:00 local
time; Morning, Afternoon and Evening are 9:00, 14:00 and 19:00.

The patient app's "when" question needs both a day and a time of day. So for an "Any time"
exposure it still asks the patient for a time of day. This was left as it is; it is in the PR for
Peter.

## Local setup gotchas

- `float_dev` can be behind the latest migrations. The symptom is a 500 on any page that reads
  experiments ("column experiments.recorded_by does not exist"). Run
  `cd backend && .venv/bin/alembic upgrade head` — against `float_dev` only.
- The Playwright tools only write screenshots under `~/code/float/` (for example
  `~/code/float/.playwright-mcp/<task>/`), not the scratchpad or the worktree.
- See also `screenshots-on-the-mini.md` for ports and running your own backend.
