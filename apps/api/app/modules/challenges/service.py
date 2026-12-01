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
    ChallengeLeaderboardResponse,
    ChallengeListResponse,
    ChallengeSummary,
    LeaderboardItem,
)
from app.modules.challenges.scoring import points_for_attempt
from app.modules.profile.repository import ProfileRepository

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
        self._profiles = ProfileRepository(session)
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
        profile = await self._profiles.get(user_id)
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
            leaderboard_position=await self._repo.position_of(user_id, definition.code),
            is_public_ranking=bool(profile and profile.is_public_ranking),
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

        # Bloquear el perfil antes de leer el récord: dos envíos simultáneos no suman puntos dos veces.
        profile = await self._profiles.lock(user_id)
        if profile is None:
            raise AppError(403, "ONBOARDING_REQUIRED", "Completa tu diagnóstico para continuar.")
        previous_best = await self._repo.best_reps(user_id, code)
        attempt = ChallengeAttempt(
            user_id=user_id,
            challenge_code=code,
            reps=payload.reps,
            duration_seconds=payload.duration_seconds,
            created_at=self._clock.now(),
        )
        await self._repo.add_attempt(attempt)
        points_awarded = points_for_attempt(payload.reps, previous_best)
        if points_awarded > 0:
            total_points, level = await self._profiles.add_points(user_id, points_awarded)
        else:
            total_points, level = profile.points, profile.level
        await self._session.commit()

        best = max(previous_best or 0, payload.reps)
        return AttemptResult(
            attempt=_to_out(attempt),
            best_reps=best,
            previous_best_reps=previous_best,
            is_new_record=payload.reps > 0 and (previous_best is None or payload.reps > previous_best),
            points_awarded=points_awarded,
            total_points=total_points,
            level=level,
        )

    async def leaderboard(self, code: str, limit: int) -> ChallengeLeaderboardResponse:
        definition = self._definition(code)
        rows = await self._repo.leaderboard(code, limit)
        return ChallengeLeaderboardResponse(
            code=definition.code,
            title=definition.title,
            items=[
                LeaderboardItem(position=pos, nickname=nick, best_reps=reps, level=lvl)
                for pos, nick, reps, lvl in rows
            ],
        )
