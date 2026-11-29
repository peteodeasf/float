# Accommodations are worked on through the action plan

> **Changed 2026-11-29** ([`accommodation-check-off.md`](accommodation-check-off.md)): the weekly check-in, its email and its flag are replaced by one answer per action plan.

**Status:** agreed with Peter 2026-11-29.

## Decisions (Peter, 2026-11-29)

- Remove parent experiments completely.
- On the Plan tab's Accommodations list, remove the status (Not started / Working on it / Stopped)
  and Plan it. Accommodations are a list with Fear Level ranges.
- For now an accommodation is not planned on its own. It is worked on by adding it to an action plan.

## What follows from that

Four things read "Working on it". Each now reads the shared action plan:

| What | Was | Now |
|---|---|---|
| Action plan editor, Add an accommodation | only Working on it | any accommodation on the list |
| Parent's weekly check-in (Progress) | Working on it | on a shared plan running this week |
| Sunday check-in email | Working on it | the same rule, in the parent's time zone |
| Clinician: "No weekly check-in last week" | Working on it, added before last week | on a shared plan that was already shared and running when last week began, and the line was already on it |

"Running this week" means started by today, and running past this week's Monday. Sharing a new plan on a
Monday ends the old plan that day, so the old one is not asked about. The Progress
tab matches check-ins to plans by the same overlap.
A draft plan never asks the parent anything.

## Data

No migration. `accommodation_behaviors.status` and the `parent_experiments` table stay, unused.

## Clinical (Dr. Walker review queue)

There is no longer a record that a parent has stopped an accommodation, and no "willing first" state
before one goes on a plan (`action-plans-and-rewards.md`).
