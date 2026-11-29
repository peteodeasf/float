# Float — project instructions

Float is a CBT app for anxiety treatment (exposure + accommodation reduction) with three
distinct experiences: **parent**, **child**, and **clinician**. Backend is FastAPI +
Postgres (`backend/`); frontend is React + Vite (`apps/web/`), deployed on Netlify;
Railway hosts the backend and auto-migrates on deploy.

## Screen layout — required, and repeatedly gotten wrong

Peter has flagged this many times. The vertical rhythm of a screen, top to bottom:

1. **A little space between the top bar and the first element.** Never flush to the top.
2. **Even, consistent spacing between elements** — one gap value, the same between every pair.
   On the teen form screens this settled at **80px** between blocks (28–44px looked crammed
   against the empty space below; Peter chose 80). Err generous, not tight.
3. **The primary button is pinned to the bottom.**
4. **Any leftover vertical space pools in one place: the bottom, above the button.** Never a big
   gap at the top, never space split into the gaps between elements, and do not centre the group.

**Do not put a growing (`flex: 1`) spacer between content elements** — it eats the slack into the
gaps and stretches the elements apart (one pinned to the top, big gaps below). That is the exact
mistake being corrected. Use fixed gaps between elements; push the button down with a single
`margin-top: auto` (or one growing spacer *before the button only*), so the slack lands at the
bottom.

Before calling a screen done, look at a real screenshot of it and check it against these four
points — do not eyeball "balanced" from the code.

## Match the existing design — required, no exceptions

Nothing is built that does not look like the rest of the app. Peter, 2026-11-27, after the action
plan screen shipped in a different style from the patient page it opens from.

Before writing any screen code:

1. **Name the existing screen the new one sits in or next to**, and open its component and styles.
   Example: action plans live on the patient page, so they copy its cards (`PatientPage.tsx`).
2. **Copy that screen's design:** where things sit (a card on the patient page, not a separate full
   screen), card headers, section labels, buttons, inputs, colours, spacing. Use the shared
   components in `apps/web/src/components/ui/` and the tokens in `apps/web/src/styles/tokens.css`.
   Do not borrow the look of a different part of the app because it is nearby in the code.
3. **Mock it first.** Build a mockup from the real screen's code (a Design canvas artifact) and get
   Peter's OK before writing code. A mockup copies what is there today; it does not invent a layout.
4. **Before calling it done,** put a screenshot of the new screen beside the screen it sits in and
   check they look like one app. "It works" is not done.

The full-screen session look (pale green background, `sessionKit.tsx`) is only for screens shown to
a child during a session interview. It is never the default for a clinician screen.

A different look only when Peter asks for one.

## Development process — required

Follow the standard compound-engineering loop (**Ground → Plan → Review → Compound**)
defined in the global process. Grounded in this repo's artifacts:

- **Ground:** read `STRATEGY.md`, and any relevant `docs/plans/` and `docs/solutions/`,
  before planning non-trivial work.
- **Plan:** save feature/refactor plans to `docs/plans/<slug>.md` before building.
- **Review:** `/simplify` → `/code-review` after implementing; `/security-review` on any
  change to auth, data access, or role scoping (see non-negotiables).
- **Compound:** capture non-obvious learnings in `docs/solutions/<slug>.md`; keep
  project vocabulary current in `CONCEPTS.md`.
- **Ship:** once Peter has agreed to the work and `/verify` passes, commit it, push it, and make
  sure it is in an open PR, then give him the link. Do not ask "commit and push?" first. Before
  pushing to a branch that already has a PR, check the PR is still open
  (`gh pr view <n> --json state`). If it has been merged, push to a new branch and open a new PR
  straight away. Never merge. Peter, 2026-11-27, after work was pushed to an already-merged PR
  and sat outside any open PR.
- **One task per session, one PR per task.** Do not start a second backlog item in the same
  session.
- **Bugs you notice along the way go into `docs/backlog.md`,** in its format, not into the current
  PR. Do not fix them now.
- **Write down what you had to work out.** A non-obvious problem and its fix go in
  `docs/solutions/<slug>.md`, in the same PR. If a rule in this file should change, propose it in
  a separate PR; Peter approves those.
- **Screen changes need screenshots.** Run the backend and web app locally against a local database
  with demo data — never production. On Peter's laptop the `.env` points at production, so set
  `DATABASE_URL` to a local database first. Screenshot every screen you changed, at phone width for the
  child and parent apps. Check each one against "Screen layout" above. Push the images to the
  `pr-screenshots` branch under `<pr-number>/`, never to main, and show them in the PR description
  with `![name](https://github.com/peteodeasf/float/blob/pr-screenshots/<pr-number>/<file>.png?raw=true)`.
  Screen files are in CODEOWNERS, so GitHub holds the merge until Peter approves.

## Current stage: pre-launch

> **There are no real users yet.** Everything in the production database is test data — no real
> clinicians, patients, or parents. This is a *temporary* stage, and the two relaxations below
> revert when the first real user onboards (date TBD). Non-negotiable #2 is **not** relaxed.

- **Migrations don't need to preserve data.** Verify a migration is *valid* — renders offline,
  correct `down_revision`, app boots after — and **say plainly when one is destructive and what it
  drops**. Then proceed. No key-preservation proofs, no backfill-fidelity analysis, no treating
  existing rows as precious. Flag, don't assume.
- **Clinical sign-off is at Peter's discretion** (see #1).

## Non-negotiables — these gate shipping

1. **Clinical sign-off.** Changes to clinical logic — what counts as
   avoidance/safety/escape, accommodation and fear-rating rules, or plan-commit behavior —
   are clinical decisions, not wording tweaks. **While pre-launch this gate is at Peter's
   discretion:** raise the clinical question with him, take his direction, and note it in the
   Dr. Walker review queue — do not treat it as blocking a ship. It becomes a hard gate again at
   launch, and it never becomes "ship on a training metric alone."
2. **PHI & role boundaries.** Separation between parent, child, and clinician data is a
   hard boundary, and data handling must meet **HIPAA** requirements. Run
   `/security-review` on any change that touches authentication, data access, or role
   scoping — a child seeing clinician data (or a parent seeing a child's private log) is a
   serious defect, not a bug. **Not relaxed pre-launch** — the boundaries are structural, and
   retrofitting them after real data arrives is how they get missed.
3. **Production is close to your keyboard.** On Peter's laptop the local `.env` points at **production**
   Postgres, and Railway **auto-migrates on deploy**. There is little buffer between "push" and
   "live" — so a broken deploy is immediately visible, and correctness still has to be verified
   before pushing. What this does *not* currently mean is data preciousness: see
   "Current stage" above.

## Agents on the Mac mini

If `whoami` prints `agent`, you are on the Mac mini and these rules apply. Setup is in
`docs/plans/agent-machine-setup.md`.

- **Work on a branch and open a PR.** One worktree and one branch per task. Never push to main.
  GitHub blocks it, but do not try.
- **A merge to main goes live straight away.** Netlify and Railway both deploy from main, and
  Railway runs the migrations against production first. Run `/verify` before opening the PR.
- **Never touch production data.** There is no production `.env` on this machine. Do not try to
  get one: do not read Railway variables, copy a `.env` from anywhere, or ask for the production
  database URL. Here, `DATABASE_URL` (set in `~/.zshrc` and in `scripts/agent-loop.sh`) points at
  the local `float_dev` database, and tests use `float_test`. The web app has no `.env.local` here,
  so it uses the local backend on port 8000. Do not create one.
- **The read-only production database is for looking, not copying.** Use it to investigate a
  problem. Do not put what it returns into the repo, a PR, a commit, or a test fixture.
- **Some paths need Peter's approval** — see `.github/CODEOWNERS`. A PR that touches one waits for
  him. Do not work around this by splitting the change, moving the file, or editing CODEOWNERS.
- **Do not weaken or delete a test to make CI pass.** If a test is wrong, say so in the PR and
  leave it for Peter.
- **Python:** use the backend environment at `~/code/float/backend/.venv`, from any worktree.
- **Clinical and access changes wait for Peter.** If a PR changes clinical logic (what counts as
  avoidance, safety or escape behaviour, accommodation or fear-rating rules, plan-commit
  behaviour) or who can see what, request his review with
  `gh pr edit <number> --add-reviewer peteodeasf` and do not merge it. GitHub does not enforce
  this. You do.

## How to write to Peter — and this applies to agents too

Plain English, short sentences, one idea per sentence. He is making product and clinical calls, not
reading code.

**Never invent a word for something that already has a name.** Say "the parent app" or "the parent
experience", not "the parent surface". Say "the clinician app", not "the clinician surface". If a
term is not one he already uses, it costs him a decode before he can read the sentence.

Banned in practice, because each has been flagged:
- Invented nouns and noun-pairs — "surface", "meaning-chain", "consequence-chain".
- Metaphors and figures of speech — "the long pole", "stays theatre", "load-bearing". Say the
  literal thing. He has said outright: *"CI is not a robot. explain in concrete simple terms."*
- Citing a rule instead of saying what it means. Not "§164.312(b) requires audit controls" but
  "a patient can ask for a list of everyone who saw their file".
- Stacking three clauses into one sentence, even when every word is ordinary.
- Referring to something by a label he has not seen. Backlog items have names, not codes. Saying
  "P3" or "C7" makes him ask what it means — it happened twice on 2026-08-30/31.
- Quoting `STRATEGY.md` back as a slogan. Its lines are shorthand for ideas Peter already holds;
  repeating them makes him decode a phrase instead of reading a fact. Say the concrete thing.

Domain vocabulary he already uses is fine and correct: distress thermometer, downward arrow,
exposure ladder, accommodation, safety behavior.

Answer first, detail only if asked. *"It's so slow to have to read a paragraph for a simple
question."*

## Do not draw rules from small samples

**This is a repeated failure, not an occasional one.** Peter, 2026-08-31: *"hard inferences from
small data sets is a really bad habit that YOU do all the time."*

What it looks like: nine target questions become four prompt rules. Sixteen drafted suggestions
become "suggestions get better when the situation has behaviours under it". Six situations from one
disorder become "the axis depends on the situation" — and the correction to *that* was another
confident rule from the same six.

Worth noting the shape: the second version usually sounds MORE rigorous, because it comes with a
count. It is the same mistake wearing arithmetic.

**Instead:** write down what is present in the data and what is absent. Say the sample size and
that it is partial. Say explicitly what is not known. A rule needs enough cases that it could have
been wrong and was not — and when the data is a partial file from one person about one disorder, it
could not have been.

This applies to clinical judgement most of all, where a confident-sounding rule from four examples
gets built into a prompt and then into what a child reads.

## Where things live

- `backend/` — FastAPI app (`backend/app/api/routers/`, models, services, `migrations/`).
- `apps/web/` — React + Vite frontend (`src/`), the three experiences.
- `packages/` — shared code.
- `AI-dev/` — internal tooling and experiments (not shipped app code).
