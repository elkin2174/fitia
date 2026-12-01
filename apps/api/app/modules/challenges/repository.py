import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.challenges.models import ChallengeAttempt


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
