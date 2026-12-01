import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.auth.models import User
from app.modules.challenges.models import ChallengeAttempt
from app.modules.profile.models import Profile


class ChallengeRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add_attempt(self, attempt: ChallengeAttempt) -> None:
        self._session.add(attempt)
        await self._session.flush()

    async def best_reps(self, user_id: uuid.UUID, code: str) -> int | None:
        return await self._session.scalar(
            select(func.max(ChallengeAttempt.reps)).where(
                ChallengeAttempt.user_id == user_id, ChallengeAttempt.challenge_code == code
            )
        )

    async def count(self, user_id: uuid.UUID, code: str) -> int:
        total = await self._session.scalar(
            select(func.count()).where(ChallengeAttempt.user_id == user_id, ChallengeAttempt.challenge_code == code)
        )
        return int(total or 0)

    async def recent(self, user_id: uuid.UUID, code: str, limit: int = 10) -> list[ChallengeAttempt]:
        result = await self._session.scalars(
            select(ChallengeAttempt)
            .where(ChallengeAttempt.user_id == user_id, ChallengeAttempt.challenge_code == code)
            .order_by(ChallengeAttempt.created_at.desc(), ChallengeAttempt.id)
            .limit(limit)
        )
        return list(result.all())

    def _ranked(self, code: str, public_only: bool):
        """Mejor marca de cada estudiante (> 0) con su posición.

        Desempate: gana quien llegó primero a esa marca. Se calcula siempre desde la tabla viva de intentos.
        """
        per_user = (
            select(
                ChallengeAttempt.user_id,
                ChallengeAttempt.reps,
                ChallengeAttempt.created_at,
                func.row_number()
                .over(
                    partition_by=ChallengeAttempt.user_id,
                    order_by=(ChallengeAttempt.reps.desc(), ChallengeAttempt.created_at.asc()),
                )
                .label("rn"),
            )
            .where(ChallengeAttempt.challenge_code == code, ChallengeAttempt.reps > 0)
            .subquery()
        )
        stmt = (
            select(
                per_user.c.user_id,
                per_user.c.reps.label("best_reps"),
                User.nickname,
                Profile.level,
                func.row_number()
                .over(order_by=(per_user.c.reps.desc(), per_user.c.created_at.asc(), per_user.c.user_id))
                .label("pos"),
            )
            .join(User, User.id == per_user.c.user_id)
            .join(Profile, Profile.user_id == per_user.c.user_id)
            .where(per_user.c.rn == 1)
        )
        if public_only:
            stmt = stmt.where(Profile.is_public_ranking.is_(True))
        return stmt.subquery()

    async def leaderboard(self, code: str, limit: int) -> list[tuple[int, str, int, int]]:
        ranked = self._ranked(code, public_only=True)
        rows = await self._session.execute(
            select(ranked.c.pos, ranked.c.nickname, ranked.c.best_reps, ranked.c.level)
            .order_by(ranked.c.pos.asc())
            .limit(limit)
        )
        return [(r.pos, r.nickname, r.best_reps, r.level) for r in rows.all()]

    async def position_of(self, user_id: uuid.UUID, code: str) -> int | None:
        """Posición del estudiante contando a todos (como `ranking_position` del perfil)."""
        ranked = self._ranked(code, public_only=False)
        return await self._session.scalar(select(ranked.c.pos).where(ranked.c.user_id == user_id))
