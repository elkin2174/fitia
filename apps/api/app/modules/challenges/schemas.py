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
    # Posición propia en la tabla del reto (aunque el perfil esté oculto del ranking público).
    leaderboard_position: int | None
    is_public_ranking: bool


class ChallengeListResponse(BaseModel):
    items: list[ChallengeSummary]


class AttemptResult(BaseModel):
    attempt: AttemptOut
    best_reps: int
    previous_best_reps: int | None
    is_new_record: bool
    # Gamificación: puntos ganados por superar el récord y estado vigente del perfil.
    points_awarded: int
    total_points: int
    level: int


class LeaderboardItem(BaseModel):
    position: int
    nickname: str
    best_reps: int
    level: int


class ChallengeLeaderboardResponse(BaseModel):
    code: str
    title: str
    items: list[LeaderboardItem]
