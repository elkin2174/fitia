from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import Clock, get_clock
from app.core.config import Settings, get_settings
from app.core.db import get_session
from app.core.rate_limit import RateLimiter, get_rate_limiter
from app.modules.auth.dependencies import CurrentUser, require_complete_profile
from app.modules.routines.schemas import (
    AdjustParametersRequest,
    AdjustParametersResponse,
    ExtractRoutineRequest,
    ExtractedRoutineResponse,
    SaveRoutineRequest,
    SaveRoutineResponse,
)
from app.modules.routines.service import RoutineService

router = APIRouter(prefix="/routines", tags=["Rutinas desde Videos"])


def get_routine_service(
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
    clock: Clock = Depends(get_clock),
    limiter: RateLimiter = Depends(get_rate_limiter),
) -> RoutineService:
    return RoutineService(session, settings, clock, limiter)


@router.post(
    "/extract-from-video",
    status_code=status.HTTP_200_OK,
    response_model=ExtractedRoutineResponse,
    summary="Extrae y desglosa una rutina de ejercicio a partir de un enlace de video",
)
async def extract_from_video(
    request: ExtractRoutineRequest,
    user: CurrentUser = Depends(require_complete_profile),
    service: RoutineService = Depends(get_routine_service),
) -> ExtractedRoutineResponse:
    return await service.extract_from_video(user.id, request)


@router.post(
    "/adjust-parameters",
    status_code=status.HTTP_200_OK,
    response_model=AdjustParametersResponse,
    summary="Ajusta series, repeticiones y descansos según el nivel con IA",
)
async def adjust_parameters(
    request: AdjustParametersRequest,
    user: CurrentUser = Depends(require_complete_profile),
    service: RoutineService = Depends(get_routine_service),
) -> AdjustParametersResponse:
    return await service.adjust_parameters(request)


@router.post(
    "/save",
    status_code=status.HTTP_201_CREATED,
    response_model=SaveRoutineResponse,
    summary="Guarda la rutina desglosada en el plan de entrenamiento del usuario",
)
async def save_routine(
    request: SaveRoutineRequest,
    user: CurrentUser = Depends(require_complete_profile),
    service: RoutineService = Depends(get_routine_service),
) -> SaveRoutineResponse:
    return await service.save_routine(user.id, request)
