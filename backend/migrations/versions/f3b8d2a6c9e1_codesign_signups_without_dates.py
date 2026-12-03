"""Co-design: sign-ups with no dates.

Peter, 2026-12-03: "remove the sign up deadline and change so that people can just sign up for a
session (without mentioning dates)". docs/plans/codesign-signup.md ("Open, with no dates")

Not destructive. Nothing is dropped and no row changes:
- `codesign_signups.session1_id` becomes nullable, so a sign-up can have no date.
- The high school check allows a sign-up with no dates, but still not one with only one date, and
  still requires the parent and the permission link.

The downgrade deletes every sign-up with no dates, because the old columns cannot hold them.

Revision ID: f3b8d2a6c9e1
Revises: c4f8a1d3e6b2
Create Date: 2026-12-03
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "f3b8d2a6c9e1"
down_revision: Union[str, None] = "c4f8a1d3e6b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

CHECK = "ck_codesign_signups_high_school"
OLD_CHECK = ("audience <> 'high_school' OR (session2_id IS NOT NULL AND parent_name IS NOT NULL "
             "AND parent_email IS NOT NULL AND permission_token_hash IS NOT NULL)")
NEW_CHECK = ("audience <> 'high_school' OR ((session1_id IS NULL) = (session2_id IS NULL) "
             "AND parent_name IS NOT NULL AND parent_email IS NOT NULL AND permission_token_hash IS NOT NULL)")


def upgrade() -> None:
    op.alter_column("codesign_signups", "session1_id", existing_type=sa.UUID(), nullable=True)
    op.drop_constraint(CHECK, "codesign_signups", type_="check")
    op.create_check_constraint(CHECK, "codesign_signups", NEW_CHECK)


def downgrade() -> None:
    op.execute("DELETE FROM codesign_signups WHERE session1_id IS NULL")
    op.drop_constraint(CHECK, "codesign_signups", type_="check")
    op.create_check_constraint(CHECK, "codesign_signups", OLD_CHECK)
    op.alter_column("codesign_signups", "session1_id", existing_type=sa.UUID(), nullable=False)
