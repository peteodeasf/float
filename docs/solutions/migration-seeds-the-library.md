# A migration that adds rows also adds them to the test database

Found 2026-12-11, building the tool list with icons (docs/plans/action-plan-tool-icons.md).

## What happened

Migration a7c3e9f1b2d4 makes the seven Library pages (Mottos, Nickname and the rest). The tests
build their database by running every migration (`tests/conftest.py`), so those seven pages are in
`float_test` before any test starts. Tests in `test_tools.py` that list pages and expect only their
own failed, because seven more were there.

## The fix

`test_tools.py` has an autouse fixture, `empty_library`, that deletes every page at the start of
each test. It runs inside the test's own transaction, so it is rolled back with the rest of the test
and the next test sees the seven pages again.

Other test files did not need it: they look up pages they made, not the whole list. A new test that
lists `/tools` or `/patient/tools` outside `test_tools.py` will see the seven pages too.

## Also from this change

- The migration sets icons on pages it matches by `lower(trim(name))`, so a stray space in a name
  Peter typed does not make a second page.
- The admin API leaves a page's icon alone when the request has no `icon` field. An admin tab still
  running the old app when the deploy lands would otherwise clear every icon on save.
- A plan line kept on save keeps its side (child or parent), even if the save does not send it.
  The one exception: when its page is now for the parent only, it moves to the parent's side, so a
  parent's page never shows in the child's app. The migration makes Team tag, Polite ignoring and
  Rewards parent-only, so a child-side line of one of them moves on its next save.
