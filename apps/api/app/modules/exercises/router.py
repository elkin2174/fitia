import os
from pathlib import Path

from fastapi import APIRouter, Depends, Query, Response
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.errors import AppError
from app.modules.auth.dependencies import CurrentUser, get_current_user
from app.modules.exercises.repository import ExerciseRepository
from app.modules.exercises.schemas import (
    ExerciseDetailOut,
    ExerciseListResponse,
)
from app.modules.exercises.service import ExerciseService

router = APIRouter(prefix="/exercises", tags=["Catálogo de ejercicios"])

MEDIA_BASE_DIR = Path(__file__).resolve().parents[3] / "media" / "exercises"


def get_exercise_service(session: AsyncSession = Depends(get_session)) -> ExerciseService:
    return ExerciseService(ExerciseRepository(session))


@router.get("", response_model=ExerciseListResponse)
async def list_exercises(
    equipment: str | None = Query(None, description="Filtrar por equipamiento requerido"),
    body_part: str | None = Query(None, description="Filtrar por parte del cuerpo"),
    target: str | None = Query(None, description="Filtrar por músculo objetivo"),
    search: str | None = Query(None, description="Búsqueda por nombre o término"),
    page: int = Query(1, ge=1, description="Número de página"),
    page_size: int = Query(20, ge=1, le=100, description="Tamaño de página"),
    service: ExerciseService = Depends(get_exercise_service),
    _user: CurrentUser = Depends(get_current_user),
) -> ExerciseListResponse:
    """Consulta paginada del catálogo de ejercicios con filtros opcionales."""
    return await service.list_exercises(
        equipment=equipment,
        body_part=body_part,
        target=target,
        search=search,
        page=page,
        page_size=page_size,
    )


@router.get("/media/{media_type}/{filename}")
async def get_exercise_media(media_type: str, filename: str) -> Response:
    """Sirve imágenes y animaciones GIF de los ejercicios de forma segura y eficiente con caché."""
    if media_type not in ("images", "videos"):
        raise AppError(404, "NOT_FOUND", "Tipo de medio no válido")

    # Prevención estricta de Path Traversal
    safe_name = os.path.basename(filename)
    if safe_name != filename or ".." in filename:
        raise AppError(400, "INVALID_PATH", "Nombre de archivo no válido")

    file_path = MEDIA_BASE_DIR / media_type / safe_name
    if not file_path.is_file():
        raise AppError(404, "NOT_FOUND", "Recurso multimedia no encontrado")

    media_type_header = "image/jpeg" if media_type == "images" else "image/gif"
    return FileResponse(
        path=str(file_path),
        media_type=media_type_header,
        headers={"Cache-Control": "private, max-age=86400"},
    )


@router.get("/{exercise_id}", response_model=ExerciseDetailOut)
async def get_exercise_detail(
    exercise_id: str,
    service: ExerciseService = Depends(get_exercise_service),
    _user: CurrentUser = Depends(get_current_user),
) -> ExerciseDetailOut:
    """Detalle completo de un ejercicio del catálogo, incluyendo instrucciones paso a paso en español."""
    return await service.get_by_id(exercise_id)
