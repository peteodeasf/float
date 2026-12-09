# Deleting a patient from the admin app failed

**Date:** 2026-12-09 · **Where:** admin app, Patients list, Delete

## Symptom

Deleting a patient from the admin dashboard failed with a 500. Nothing was deleted.

## Root cause

`_delete_patient_cascade` in `backend/app/api/routers/admin.py` deleted from a hand-written list of
about fifteen tables. Many tables added since then point at the patient, their plan, their
situations or their account with no ON DELETE: the case summary, guide progress, notifications,
insights, parent links, access grants, the access log, accommodations, downward arrows keyed only on
the patient, and more. In this schema a foreign key with no ON DELETE blocks the delete. So the
first such row made the final `DELETE FROM treatment_plans` (or `patient_profiles`) fail.

Any patient who had been worked on at all had at least one of these rows.

This is the same cause as [the situation delete in August](delete-fails-silently-no-fk-cascade.md),
in a different place: a list of what to delete, written once and not updated as tables were added.

## Fix

`backend/app/services/patient_deletion.py` no longer keeps a list. At delete time it reads every
foreign key from Postgres (`pg_constraint`) and walks down from the patient's profile and their user
account:

- a foreign key with **ON DELETE SET NULL** → the row stays and the pointer is cleared (rows that
  only record who did something, such as who reviewed an access request);
- **any other** foreign key → the row is the patient's and is deleted, after whatever points at it.

It walks the real database, not the models, so a table in a migration but missing from a model is
still handled.

The walk from the account runs only if the login is used for nothing else. If the same login is
also a clinician (or has another role or patient profile), walking from it would reach the
clinician's profile and then every one of their patients. Sign-up keeps roles apart, but test data
may not. In that case only the patient profile and the patient role go, and the login stays.

A parent linked to the child loses only the link and their rows on this child's plan. Their account
and their other children are untouched.

**Not chosen: ON DELETE CASCADE in a migration.** It would have meant changing about 40 foreign keys
in one migration, deciding each one. Two open PRs with migrations on the same parent also break the
Railway deploy. The walk fixes the delete now, and a later migration that adds ON DELETE to some
foreign keys does not change what it does.

## Guard against it happening again

`test_every_table_that_leads_to_a_patient_is_cleared` in
`backend/tests/test_admin_delete_patient.py` walks the models, puts a row in every table that leads
back to a patient, deletes the patient, and compares what happened to each table against
`WHAT_HAPPENS`, a map written by hand. A new table that points at a patient fails that test until
someone writes down whether a deleted patient's rows in it go or stay. That decision is the point:
the walk would otherwise delete the new table's rows without anyone choosing that.

If the test cannot build a row for a new table (a check constraint, a required column of an unusual
type), add an entry to `_OVERRIDES` in the same file. Do not drop the table from the walk.

Two limits worth knowing:

- The test walks the SQLAlchemy models; the delete walks the database. A foreign key only in a
  migration is deleted correctly but has no test row.
- The walk is right only when the root is a patient. Walking from a parent's account would delete the
  child's accommodations, because they point at the parent. Do not reuse it for parents.
