from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import Clock, get_clock
from app.core.config import Settings, get_settings
from app.core.db import get_session
from app.core.rate_limit import RateLimiter, get_rate_limiter
from app.modules.auth.dependencies import CurrentUser, require_complete_profile
from app.modules.recap.schemas import (
    RecapImageRequest,
    RecapImageResponse,
    RecapQuoteRequest,
    RecapQuoteResponse,
    RecapResponse,
)
from app.modules.recap.service import RecapService

router = APIRouter(prefix="/recap", tags=["Resúmenes"])


def get_recap_service(
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
    clock: Clock = Depends(get_clock),
    limiter: RateLimiter = Depends(get_rate_limiter),
) -> RecapService:
    return RecapService(session=session, settings=settings, clock=clock, limiter=limiter)


@router.get("", response_model=RecapResponse)
async def get_workout_recap(
    plan_date: date | None = Query(default=None, description="Fecha opcional (YYYY-MM-DD) para resumen de un día"),
    user: CurrentUser = Depends(require_complete_profile),
    service: RecapService = Depends(get_recap_service),
) -> RecapResponse:
    """Devuelve las métricas del resumen visual compartible y una frase motivacional."""
    return await service.get_recap(user.id, plan_date=plan_date)


@router.post("/quote", response_model=RecapQuoteResponse)
async def regenerate_recap_quote(
    request: RecapQuoteRequest,
    user: CurrentUser = Depends(require_complete_profile),
    service: RecapService = Depends(get_recap_service),
) -> RecapQuoteResponse:
    """Genera una nueva frase motivacional con IA según las métricas y el tono elegido."""
    return await service.regenerate_quote(user.id, request)


@router.post("/image", response_model=RecapImageResponse)
async def generate_recap_image(
    request: RecapImageRequest,
    user: CurrentUser = Depends(require_complete_profile),
    service: RecapService = Depends(get_recap_service),
) -> RecapImageResponse:
    """Genera un fondo artístico con IA según el estilo elegido para la tarjeta compartible."""
    return await service.generate_background(user.id, request)
