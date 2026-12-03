# Co-design: reopening sign-ups without dates

**2026-12-03.** Worked out while reopening floatcbt.com/codesign (docs/plans/codesign-signup.md,
"Open, with no dates").

**The deadline was in two places.** The pages hid the form when `GET /codesign/sessions` said
`open: false`, and the server refused sign-ups after `SIGNUPS_CLOSE_AT` and
`COLLEGE_SIGNUPS_CLOSE_AT` in `backend/app/api/routers/codesign.py`. There was no setting or env
flag. Changing only the pages would still have got "Sign-ups have closed" from the server.

**The old pages close themselves when their route is gone.** They read `data.open` from the
sessions route. A 404 body has no `open`, so they show "Sign-ups have closed", the same as today.
So removing those routes is safe in the minutes (or days) between the backend going live and the
new pages being uploaded by hand.

**"Waiting" must not run out for a sign-up with no dates.** The 3-day hold only existed to free
seats. A sign-up with no session holds none, so `_status` keeps it "waiting" until the parent
answers, and `hold_ends_at` is null. The app shows "Waiting for permission" without a seat note.

**The permission form's version must cover the new line.** The version is a hash of the form's
text. The "no dates yet" line is put into `_TEMPLATE` so that it is part of the hash, then taken
out of what the page is sent.

**Screenshots when the shared browser is busy.** The Playwright tools failed with "Browser is
already in use" because another session had it. A small Node script with `playwright-core` from
`~/.npm/_npx/*/node_modules` works instead. Its own browser build may not be installed, so pass
`executablePath` to one under `~/Library/Caches/ms-playwright/chromium_headless_shell-*`.
A worktree needs its own `npm ci`: linking the main checkout's `node_modules` gave a web app
missing a package.
