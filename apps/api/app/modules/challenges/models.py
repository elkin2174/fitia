import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, SmallInteger, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.modules.challenges.catalog import MAX_REPS


class ChallengeAttempt(Base):
    """Intento de un reto: solo el resultado (el video nunca sale del dispositivo)."""

    __tablename__ = "challenge_attempts"
    __table_args__ = (
        CheckConstraint(f"reps BETWEEN 0 AND {MAX_REPS}", name="ck_challenge_attempts_reps"),
        CheckConstraint("duration_seconds BETWEEN 1 AND 600", name="ck_challenge_attempts_duration"),
        Index("ix_challenge_attempts_user_code_created", "user_id", "challenge_code", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    challenge_code: Mapped[str] = mapped_column(Text, nullable=False)
    reps: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    duration_seconds: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
