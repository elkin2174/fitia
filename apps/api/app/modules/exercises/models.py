from datetime import datetime

from sqlalchemy import DateTime, Index, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class Exercise(Base):
    __tablename__ = "exercises"
    __table_args__ = (
        Index("ix_exercises_equipment", "equipment"),
        Index("ix_exercises_target", "target"),
        Index("ix_exercises_body_part", "body_part"),
    )

    id: Mapped[str] = mapped_column(String(10), primary_key=True)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    category: Mapped[str] = mapped_column(String(50), nullable=False)
    body_part: Mapped[str] = mapped_column(String(50), nullable=False)
    equipment: Mapped[str] = mapped_column(String(50), nullable=False)
    target: Mapped[str] = mapped_column(String(50), nullable=False)
    muscle_group: Mapped[str] = mapped_column(String(50), nullable=False)
    secondary_muscles: Mapped[list[str]] = mapped_column(JSONB, nullable=False)
    instructions_es: Mapped[str] = mapped_column(Text, nullable=False)
    steps_es: Mapped[list[str]] = mapped_column(JSONB, nullable=False)
    image_url: Mapped[str] = mapped_column(String(255), nullable=False)
    gif_url: Mapped[str] = mapped_column(String(255), nullable=False)
    attribution: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
