from collections.abc import Sequence
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.exercises.models import Exercise


class ExerciseRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self, exercise_id: str) -> Exercise | None:
        result = await self._session.execute(select(Exercise).where(Exercise.id == exercise_id))
        return result.scalar_one_or_none()

    async def get_many(self, exercise_ids: Sequence[str]) -> list[Exercise]:
        if not exercise_ids:
            return []
        result = await self._session.execute(select(Exercise).where(Exercise.id.in_(exercise_ids)))
        return list(result.scalars().all())

    async def list_filtered(
        self,
        *,
        equipment: str | None = None,
        body_part: str | None = None,
        target: str | None = None,
        search: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[Exercise], int]:
        conditions = []
        if equipment:
            conditions.append(Exercise.equipment == equipment)
        if body_part:
            conditions.append(Exercise.body_part == body_part)
        if target:
            conditions.append(Exercise.target == target)
        if search:
            pattern = f"%{search.strip().lower()}%"
            conditions.append(
                or_(
                    func.lower(Exercise.name).like(pattern),
                    func.lower(Exercise.target).like(pattern),
                    func.lower(Exercise.body_part).like(pattern),
                )
            )

        query = select(Exercise)
        count_query = select(func.count(Exercise.id))
        if conditions:
            query = query.where(*conditions)
            count_query = count_query.where(*conditions)

        total_result = await self._session.execute(count_query)
        total = total_result.scalar_one()

        items_result = await self._session.execute(
            query.order_by(Exercise.id).offset(offset).limit(limit)
        )
        return list(items_result.scalars().all()), total

    async def get_candidates_for_user(
        self,
        *,
        has_machine_access: bool,
        target_muscles: Sequence[str] | None = None,
        body_parts: Sequence[str] | None = None,
        limit_per_target: int = 4,
        total_limit: int = 35,
    ) -> list[Exercise]:
        """Selecciona un conjunto diverso y acotado de ejercicios candidatos del catálogo real.
        Garantiza que la IA solo elija ejercicios existentes y compatibles con el equipamiento."""
        query = select(Exercise)

        if not has_machine_access:
            query = query.where(Exercise.equipment == "body weight")

        if body_parts:
            query = query.where(Exercise.body_part.in_(body_parts))
        elif target_muscles:
            query = query.where(Exercise.target.in_(target_muscles))

        # Ordenar por id de forma determinista para reproducibilidad
        result = await self._session.execute(query.order_by(Exercise.target, Exercise.id).limit(total_limit))
        return list(result.scalars().all())
