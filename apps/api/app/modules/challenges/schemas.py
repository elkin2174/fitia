import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.modules.challenges.catalog import MAX_REPS


class AttemptCreate(BaseModel):
    reps: int = Field(..., ge=0, le=MAX_REPS)
    duration_seconds: int = Field(..., ge=1, le=600)


class AttemptOut(BaseModel):
    id: uuid.UUID
    reps: int
    duration_seconds: int
    created_at: datetime


class ChallengeSummary(BaseModel):
    code: str
    slug: str
    title: str
    description: str
    exercise_id: str | None
    duration_seconds: int
    max_reps: int
    best_reps: int | None
    attempts_count: int
    recent_attempts: list[AttemptOut]


class ChallengeListResponse(BaseModel):
    items: list[ChallengeSummary]


class AttemptResult(BaseModel):
    attempt: AttemptOut
    best_reps: int
    previous_best_reps: int | None
    is_new_record: bool
