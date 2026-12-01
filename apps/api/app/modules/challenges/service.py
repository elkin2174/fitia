import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import Clock
from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import RateLimiter
from app.modules.challenges.catalog import CHALLENGES, ChallengeDefinition
from app.modules.challenges.models import ChallengeAttempt
from app.modules.challenges.repository import ChallengeRepository
from app.modules.challenges.schemas import (
    AttemptCreate,
    AttemptOut,
    AttemptResult,
    ChallengeListResponse,
    ChallengeSummary,
)

RECENT_ATTEMPTS_LIMIT = 10


def _to_out(attempt: ChallengeAttempt) -> AttemptOut:
    return AttemptOut(
        id=attempt.id,
        reps=attempt.reps,
        duration_seconds=attempt.duration_seconds,
        created_at=attempt.created_at,
    )


class ChallengeService:
    def __init__(self, session: AsyncSession, settings: Settings, clock: Clock, limiter: RateLimiter) -> None:
        self._session = session
        self._repo = ChallengeRepository(session)
        self._settings = settings
        self._clock = clock
        self._limiter = limiter

    @staticmethod
    def _definition(code: str) -> ChallengeDefinition:
        definition = CHALLENGES.get(code)
        if definition is None:
            raise AppError(404, "CHALLENGE_NOT_FOUND", "Este reto no existe.")
        return definition

    async def _summary(self, user_id: uuid.UUID, definition: ChallengeDefinition) -> ChallengeSummary:
        recent = await self._repo.recent(user_id, definition.code, RECENT_ATTEMPTS_LIMIT)
        return ChallengeSummary(
            code=definition.code,
            slug=definition.slug,
            title=definition.title,
            description=definition.description,
            exercise_id=definition.exercise_id,
            duration_seconds=definition.duration_seconds,
            max_reps=definition.max_reps,
            best_reps=await self._repo.best_reps(user_id, definition.code),
            attempts_count=await self._repo.count(user_id, definition.code),
            recent_attempts=[_to_out(a) for a in recent],
        )

    async def list_challenges(self, user_id: uuid.UUID) -> ChallengeListResponse:
        return ChallengeListResponse(items=[await self._summary(user_id, d) for d in CHALLENGES.values()])

    async def get_challenge(self, user_id: uuid.UUID, code: str) -> ChallengeSummary:
        return await self._summary(user_id, self._definition(code))

    async def record_attempt(self, user_id: uuid.UUID, code: str, payload: AttemptCreate) -> AttemptResult:
        definition = self._definition(code)
        self._limiter.hit(
            key=f"user:{user_id}:challenge_attempt",
            limit=self._settings.RATE_LIMIT_CHALLENGE_ATTEMPTS_PER_USER,
            window_seconds=self._settings.RATE_LIMIT_CHALLENGE_ATTEMPTS_WINDOW_MINUTES * 60,
        )
        if payload.reps > definition.max_reps:
            raise AppError(422, "REPS_OUT_OF_RANGE", "El número de repeticiones no es válido para este reto.")

        previous_best = await self._repo.best_reps(user_id, code)
        attempt = ChallengeAttempt(
            user_id=user_id,
            challenge_code=code,
            reps=payload.reps,
            duration_seconds=payload.duration_seconds,
            created_at=self._clock.now(),
        )
        await self._repo.add_attempt(attempt)
        await self._session.commit()

        best = max(previous_best or 0, payload.reps)
        return AttemptResult(
            attempt=_to_out(attempt),
            best_reps=best,
            previous_best_reps=previous_best,
            is_new_record=payload.reps > 0 and (previous_best is None or payload.reps > previous_best),
        )
