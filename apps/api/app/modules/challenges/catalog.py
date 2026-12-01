"""Catálogo estático de retos (HU 17).

El conteo de repeticiones ocurre en el navegador (visión artificial con MediaPipe); el servidor
solo conoce los retos disponibles y guarda los intentos. Agregar un reto nuevo no requiere migración.
"""
from dataclasses import dataclass

MAX_REPS: int = 100


@dataclass(frozen=True)
class ChallengeDefinition:
    code: str
    slug: str
    title: str
    description: str
    exercise_id: str | None
    duration_seconds: int
    max_reps: int = MAX_REPS


PULL_UPS_60S = ChallengeDefinition(
    code="pull_ups_60s",
    slug="dominadas",
    title="Dominadas en 60 segundos",
    description="Haz todas las dominadas que puedas en un minuto. La cámara cuenta tus repeticiones.",
    exercise_id="0652",
    duration_seconds=60,
)

CHALLENGES: dict[str, ChallengeDefinition] = {PULL_UPS_60S.code: PULL_UPS_60S}
