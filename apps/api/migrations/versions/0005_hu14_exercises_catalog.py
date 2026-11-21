"""HU 14: Catálogo de ejercicios e integración con rutinas del plan semanal.

Revision ID: 0005_hu14_exercises_catalog
Revises: 0004_hu7_profile_measurements
Create Date: 2026-11-21
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005_hu14_exercises_catalog"
down_revision: str | None = "0004_hu7_profile_measurements"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TSTZ = sa.DateTime(timezone=True)


def upgrade() -> None:
    # 1. Tabla de catálogo de ejercicios del Exercises Dataset
    op.create_table(
        "exercises",
        sa.Column("id", sa.String(10), primary_key=True),
        sa.Column("name", sa.String(150), nullable=False),
        sa.Column("category", sa.String(50), nullable=False),
        sa.Column("body_part", sa.String(50), nullable=False),
        sa.Column("equipment", sa.String(50), nullable=False),
        sa.Column("target", sa.String(50), nullable=False),
        sa.Column("muscle_group", sa.String(50), nullable=False),
        sa.Column("secondary_muscles", postgresql.JSONB(), nullable=False),
        sa.Column("instructions_es", sa.Text(), nullable=False),
        sa.Column("steps_es", postgresql.JSONB(), nullable=False),
        sa.Column("image_url", sa.String(255), nullable=False),
        sa.Column("gif_url", sa.String(255), nullable=False),
        sa.Column("attribution", sa.String(255), nullable=False),
        sa.Column("created_at", TSTZ, nullable=False),
    )

    op.create_index("ix_exercises_equipment", "exercises", ["equipment"])
    op.create_index("ix_exercises_target", "exercises", ["target"])
    op.create_index("ix_exercises_body_part", "exercises", ["body_part"])

    # 2. Llave foránea opcional en plan_exercises para vincular inequívocamente con el catálogo
    op.add_column(
        "plan_exercises",
        sa.Column("exercise_id", sa.String(10), sa.ForeignKey("exercises.id", ondelete="SET NULL"), nullable=True),
    )
    op.create_index("ix_plan_exercises_exercise_id", "plan_exercises", ["exercise_id"])


def downgrade() -> None:
    op.drop_index("ix_plan_exercises_exercise_id", table_name="plan_exercises")
    op.drop_column("plan_exercises", "exercise_id")

    op.drop_index("ix_exercises_body_part", table_name="exercises")
    op.drop_index("ix_exercises_target", table_name="exercises")
    op.drop_index("ix_exercises_equipment", table_name="exercises")
    op.drop_table("exercises")
