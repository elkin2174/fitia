"""Reglas generales de gamificación: puntos y nivel del perfil (HU 17 introduce la primera fuente de puntos)."""

POINTS_PER_LEVEL: int = 100


def level_for_points(points: int) -> int:
    """Nivel 1 con 0-99 puntos, nivel 2 con 100-199, etc."""
    return 1 + max(0, points) // POINTS_PER_LEVEL
