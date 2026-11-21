from collections.abc import Sequence
from typing import Any

from app.core.errors import AppError
from app.modules.exercises.models import Exercise
from app.modules.exercises.repository import ExerciseRepository
from app.modules.exercises.schemas import (
    ExerciseCandidate,
    ExerciseDetailOut,
    ExerciseListItemOut,
    ExerciseListResponse,
)


def _to_list_item(e: Exercise) -> ExerciseListItemOut:
    return ExerciseListItemOut(
        id=e.id,
        name=e.name,
        category=e.category,
        body_part=e.body_part,
        equipment=e.equipment,
        target=e.target,
        muscle_group=e.muscle_group,
        secondary_muscles=list(e.secondary_muscles),
        image_url=e.image_url,
        gif_url=e.gif_url,
        attribution=e.attribution,
    )


def _to_detail(e: Exercise) -> ExerciseDetailOut:
    return ExerciseDetailOut(
        id=e.id,
        name=e.name,
        category=e.category,
        body_part=e.body_part,
        equipment=e.equipment,
        target=e.target,
        muscle_group=e.muscle_group,
        secondary_muscles=list(e.secondary_muscles),
        instructions_es=e.instructions_es,
        steps_es=list(e.steps_es),
        image_url=e.image_url,
        gif_url=e.gif_url,
        attribution=e.attribution,
    )


def _to_candidate(e: Exercise) -> ExerciseCandidate:
    return ExerciseCandidate(
        id=e.id,
        name=e.name,
        target=e.target,
        equipment=e.equipment,
        body_part=e.body_part,
    )


class ExerciseService:
    def __init__(self, repository: ExerciseRepository) -> None:
        self._repo = repository

    async def get_by_id(self, exercise_id: str) -> ExerciseDetailOut:
        exercise = await self._repo.get(exercise_id)
        if exercise is None:
            raise AppError(404, "NOT_FOUND", "Ejercicio no encontrado")
        return _to_detail(exercise)

    async def list_exercises(
        self,
        *,
        equipment: str | None = None,
        body_part: str | None = None,
        target: str | None = None,
        search: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> ExerciseListResponse:
        page = max(1, page)
        page_size = max(1, min(100, page_size))
        offset = (page - 1) * page_size
        items, total = await self._repo.list_filtered(
            equipment=equipment,
            body_part=body_part,
            target=target,
            search=search,
            limit=page_size,
            offset=offset,
        )
        return ExerciseListResponse(
            items=[_to_list_item(e) for e in items],
            total=total,
            page=page,
            page_size=page_size,
        )

    async def get_candidates(
        self,
        *,
        has_machine_access: bool,
        fitness_level: str = "beginner",
        goal: str = "general_health",
        limit: int = 40,
    ) -> list[ExerciseCandidate]:
        """Obtiene un conjunto de candidatos equilibrados para la IA según la disponibilidad de máquinas."""
        exercises = await self._repo.get_candidates_for_user(
            has_machine_access=has_machine_access,
            total_limit=limit,
        )
        return [_to_candidate(e) for e in exercises]
