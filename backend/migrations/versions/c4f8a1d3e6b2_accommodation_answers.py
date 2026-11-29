"""The parent's and the clinician's answers about an accommodation on an action plan.

docs/plans/accommodation-check-off.md

Additive: one new table. accommodation_checkins stays, no longer used.

Revision ID: c4f8a1d3e6b2
Revises: e7b3c9d1f2a4
Create Date: 2026-11-29
"""
from alembic import op
import sqlalchemy as sa

revision = 'c4f8a1d3e6b2'
down_revision = 'e7b3c9d1f2a4'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'accommodation_answers',
        sa.Column('id', sa.Uuid(), server_default=sa.text('gen_random_uuid()'), primary_key=True),
        sa.Column('action_plan_item_id', sa.Uuid(), sa.ForeignKey('action_plan_items.id', ondelete='CASCADE'), nullable=False),
        sa.Column('answered_by', sa.String(), nullable=False),
        sa.Column('user_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('answer', sa.String(), nullable=False),
        sa.Column('answered_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint("answered_by IN ('parent', 'clinician')", name='ck_accommodation_answers_by'),
        sa.CheckConstraint("answer IN ('every_time', 'mostly', 'not_yet')", name='ck_accommodation_answers_answer'),
    )
    op.create_index('uq_accommodation_answer_parent', 'accommodation_answers', ['action_plan_item_id', 'user_id'],
                    unique=True, postgresql_where=sa.text("answered_by = 'parent'"))
    op.create_index('uq_accommodation_answer_clinician', 'accommodation_answers', ['action_plan_item_id'],
                    unique=True, postgresql_where=sa.text("answered_by = 'clinician'"))


def downgrade() -> None:
    op.drop_table('accommodation_answers')
