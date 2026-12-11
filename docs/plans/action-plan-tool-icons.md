# Action plan tools: the new list, with an icon on each

Agreed with Peter 2026-12-11. Mockup: https://claude.ai/artifact/GyTMmWeH5D73FZFTLW19px
(clinician plan editor, parent app plan, child app "My plan").

## What was agreed

- The Library's tools and strategies become this list (audience in brackets):
  Mottos (child), Nickname (both), Distress thermometer (both), Take 5 (both),
  Team tag (parent), Polite ignoring (parent), Rewards (parent).
  Rewards is a Library page about rewards; the plan's own Rewards section is unchanged.
- Any other published page is unpublished, not deleted. Plan lines that use it keep their wording.
- Every page has an icon, picked by Peter in the admin app from a fixed set:
  mottos, nickname, thermometer, take5, team, ignoring, rewards. A page with none, and a line
  written in by the clinician, shows a pencil.
- The icon sits on a rounded tinted square: the child's purple on the child's side, the parent's
  teal on the parent's side (`participantColors`). The child app uses its own mint tile.
- In the plan editor, "+ Add a tool or strategy" opens a grid of tiles (icon and name). The box,
  its header, Cancel/Back, the Mottos examples step and "Write your own" stay.
- The parent side offers pages for the parent or for both. A "both" page added on the parent side
  is for the parent only (the child does not see it); on the child's side, for the child.
  A page already on one side can still be added on the other.
- In the parent app, the parent's tools are listed under "For you", not "For <child>".

## How

- `tools.icon`, nullable text. Sent on the tool page API and as `tool_icon` on plan lines.
- `action_plan_items.parent_only` is taken from the side the line was added on. The server still
  forces it on for a parent page and off for a child page, so a parent page never reaches the child.
- Data migration: creates any of the seven missing by name (published, empty body), sets their
  icons, unpublishes every other published page and prints their names in the deploy log.
- Demo reset: makes the seven pages if missing, and puts Nickname ("The Worry Monster") and
  Distress thermometer for Lily, Team tag and Polite ignoring for her mom, on the earlier plan.
- Shared `ToolIcon` component in `apps/web/src/components/ui/ToolIcon.tsx`.
