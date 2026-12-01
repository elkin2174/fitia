"""HU 17 - Regla de puntos por récord y nivel del perfil."""
import pytest

from app.modules.challenges.scoring import points_for_attempt
from app.modules.profile.gamification import level_for_points


@pytest.mark.parametrize(
    ("reps", "previous_best", "expected"),
    [
        (7, None, 70),  # primer intento: cuenta todas
        (0, None, 0),  # sin repeticiones no hay puntos
        (12, 7, 50),  # mejora: solo lo que supera el récord
        (7, 7, 0),  # igualar no suma
        (5, 7, 0),  # empeorar no suma
        (3, 0, 30),  # récord previo de 0
    ],
)
def test_points_for_attempt(reps: int, previous_best: int | None, expected: int) -> None:
    assert points_for_attempt(reps, previous_best) == expected


@pytest.mark.parametrize(("points", "level"), [(0, 1), (99, 1), (100, 2), (250, 3), (1000, 11)])
def test_level_for_points(points: int, level: int) -> None:
    assert level_for_points(points) == level
