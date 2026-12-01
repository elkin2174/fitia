"""HU 17: intentos de retos (reto de dominadas con conteo por visión artificial).

Revision ID: 0006_hu17_challenge_attempts
Revises: 0005_hu14_exercises_catalog
Create Date: 2026-12-01
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006_hu17_challenge_attempts"
down_revision: str | None = "0005_hu14_exercises_catalog"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TSTZ = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "challenge_attempts",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("challenge_code", sa.Text(), nullable=False),
        sa.Column("reps", sa.SmallInteger(), nullable=False),
        sa.Column("duration_seconds", sa.SmallInteger(), nullable=False),
        sa.Column("created_at", TSTZ, nullable=False),
        sa.CheckConstraint("reps BETWEEN 0 AND 100", name="ck_challenge_attempts_reps"),
        sa.CheckConstraint("duration_seconds BETWEEN 1 AND 600", name="ck_challenge_attempts_duration"),
    )
    op.create_index(
        "ix_challenge_attempts_user_code_created",
        "challenge_attempts",
        ["user_id", "challenge_code", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_challenge_attempts_user_code_created", table_name="challenge_attempts")
    op.drop_table("challenge_attempts")
