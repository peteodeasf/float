# Peter's disorder lists in the AI prompts

Two things that were not obvious, found 2026-12-04 (`docs/plans/disorder-symptom-lists.md`).

## The lists file lives in the backend, not in docs/

The prompts read `backend/app/data/disorder_symptom_lists.md` when the app starts. Railway builds the
backend from `backend/` (its `railway.toml` is there), so a file under the repo's `docs/` folder does
not exist on the server. Any reference text a prompt reads has to sit under `backend/`.

## "OCD is out of scope" made the AI hint at a diagnosis

The list call's prompt used to say "Out of scope: OCD, rituals, and compulsions … note the
uncertainty". To follow it, the AI has to decide the child's notes look like OCD and say so. On the
contamination case in `backend/evals/preliminary_report/` it wrote, in both runs, that the behaviors
were "consistent with OCD scope". Telling a model a disorder is out of scope asks it to diagnose. The
line was removed, and every eval now checks the AI's output for disorder names
(`clinical_background.disorder_names_in`).

## Sorting is mostly done by the list call, not the report

The Case Summary has two AI calls. `EXTRACTION_SYSTEM_PROMPT` sorts each behavior into avoidance,
safety, escape or unclear. `PRELIMINARY_REPORT_SYSTEM_PROMPT` only writes the summary from that list.
A change meant to improve sorting has to reach the first one, and is measured by
`AI-dev/Extraction Loop/float_harness`, not only the report eval.
