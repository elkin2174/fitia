from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import Clock, get_clock
from app.core.config import Settings, get_settings
from app.core.db import get_session
from app.core.rate_limit import RateLimiter, get_rate_limiter
from app.modules.auth.dependencies import CurrentUser, require_complete_profile
from app.modules.challenges.schemas import (
    AttemptCreate,
    AttemptResult,
    ChallengeLeaderboardResponse,
    ChallengeListResponse,
    ChallengeSummary,
)
from app.modules.challenges.service import ChallengeService

router = APIRouter(prefix="/challenges", tags=["Retos"])


def get_challenge_service(
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
    clock: Clock = Depends(get_clock),
    limiter: RateLimiter = Depends(get_rate_limiter),
) -> ChallengeService:
    return ChallengeService(session=session, settings=settings, clock=clock, limiter=limiter)


@router.get("", response_model=ChallengeListResponse)
async def list_challenges(
    user: CurrentUser = Depends(require_complete_profile),
    service: ChallengeService = Depends(get_challenge_service),
) -> ChallengeListResponse:
    """Retos disponibles con el récord y los últimos intentos del estudiante."""
    return await service.list_challenges(user.id)


@router.get("/{code}/leaderboard", response_model=ChallengeLeaderboardResponse)
async def get_challenge_leaderboard(
    code: str,
    limit: int = Query(default=100, ge=1, le=100),
    service: ChallengeService = Depends(get_challenge_service),
) -> ChallengeLeaderboardResponse:
    """Tabla pública del reto: mejor marca de cada estudiante con ranking público (solo apodos), como /ranking."""
    return await service.leaderboard(code, limit)


@router.get("/{code}", response_model=ChallengeSummary)
async def get_challenge(
    code: str,
    user: CurrentUser = Depends(require_complete_profile),
    service: ChallengeService = Depends(get_challenge_service),
) -> ChallengeSummary:
    return await service.get_challenge(user.id, code)


@router.post("/{code}/attempts", status_code=status.HTTP_201_CREATED, response_model=AttemptResult)
async def record_attempt(
    code: str,
    payload: AttemptCreate,
    user: CurrentUser = Depends(require_complete_profile),
    service: ChallengeService = Depends(get_challenge_service),
) -> AttemptResult:
    """Guarda el resultado de un intento (repeticiones contadas en el navegador) e indica si es récord."""
    return await service.record_attempt(user.id, code, payload)
