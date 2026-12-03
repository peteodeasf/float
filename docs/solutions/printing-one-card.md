# Printing one card from a busy page

The action plan's Print / Save PDF has to print one card from the patient page, without the nav, the tabs or the other plans.

Hiding everything else with `visibility: hidden` in print CSS keeps the hidden parts' space, so the PDF gets blank pages. What works (ActionPlanCard.tsx `PrintedPlan`, index.css `.plan-print`):

1. While printing, render the printed copy with `createPortal` straight into `document.body`, as `.plan-print`.
2. Add `printing-plan` to `body`, call `window.print()`, and take both away on `afterprint`.
3. In `@media print`, `body.printing-plan > *:not(.plan-print)` is `display: none`. On screen `.plan-print` is always `display: none`.

The printed copy is its own small layout (name, dates, sections, footer), so no buttons need hiding. Background colors don't print by default, so on paper a section's band is a colored rule, not a fill (`Section`'s `print` prop).

To check it without a print dialog in Playwright: replace `window.print` with a no-op, click the menu item, then `emulateMedia({ media: 'print' })` and screenshot.
