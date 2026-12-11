"""Tools and strategies: an icon on each page, and the new list.

Peter, 2026-12-11: the new list of tools and strategies, each with an icon.
docs/plans/action-plan-tool-icons.md

Not destructive. Nothing is dropped and no row is deleted:
- `tools.icon` is added, nullable.
- Each of the seven pages on the list is made if no page has its name: published, with an empty
  body for Peter to write. Each of the seven gets its icon and audience, and is published.
- Every other published page is unpublished, not deleted. Plan lines that use one keep their
  wording. Their names are printed in the deploy log.

The downgrade drops the icon column. It does not take back the pages it made or publish again the
ones it unpublished: it cannot tell them from the admin's own changes.

Revision ID: a7c3e9f1b2d4
Revises: f3b8d2a6c9e1
Create Date: 2026-12-11
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import context, op

revision: str = "a7c3e9f1b2d4"
down_revision: Union[str, None] = "f3b8d2a6c9e1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Frozen here, as it was on 2026-12-11. The app's copy is app/services/tool_service.py TOOL_LIST.
# (name, kind, audience, icon), in the order they are listed.
TOOL_LIST = [
    ("Mottos", "strategy", "child", "mottos"),
    ("Nickname", "strategy", "both", "nickname"),
    ("Distress thermometer", "tool", "both", "thermometer"),
    ("Take 5", "strategy", "both", "take5"),
    ("Team tag", "strategy", "parent", "team"),
    ("Polite ignoring", "strategy", "parent", "ignoring"),
    ("Rewards", "strategy", "parent", "rewards"),
]


def upgrade() -> None:
    op.add_column("tools", sa.Column("icon", sa.String(), nullable=True))
    names = ", ".join(f"'{n.lower()}'" for n, *_ in TOOL_LIST)
    if not context.is_offline_mode():
        # For the deploy log: which pages are made and which are unpublished.
        conn = op.get_bind()
        have = set(conn.execute(sa.text("SELECT lower(trim(name)) FROM tools")).scalars())
        for n, *_ in TOOL_LIST:
            if n.lower() not in have:
                print(f"Tools: making {n!r}")
        for n in conn.execute(sa.text(
                f"SELECT name FROM tools WHERE is_published AND lower(trim(name)) NOT IN ({names}) ORDER BY name")).scalars():
            print(f"Tools: unpublishing {n!r}")
    for order, (name, kind, audience, icon) in enumerate(TOOL_LIST):
        op.execute(sa.text(
            "UPDATE tools SET icon = :icon, audience = :audience, display_order = :o, is_published = true, updated_at = now() "
            "WHERE lower(trim(name)) = lower(:n)").bindparams(n=name, audience=audience, icon=icon, o=order))
        op.execute(sa.text(
            "INSERT INTO tools (name, kind, audience, icon, display_order, is_published, blocks) "
            "SELECT :n, :kind, :audience, :icon, :o, true, '[]'::jsonb "
            "WHERE NOT EXISTS (SELECT 1 FROM tools WHERE lower(trim(name)) = lower(:n))").bindparams(
                n=name, kind=kind, audience=audience, icon=icon, o=order))
    op.execute(f"UPDATE tools SET is_published = false, updated_at = now() "
               f"WHERE is_published AND lower(trim(name)) NOT IN ({names})")


def downgrade() -> None:
    op.drop_column("tools", "icon")
