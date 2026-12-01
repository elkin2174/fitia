"""Puntos que otorga un intento de reto (HU 17).

Solo se premia la mejora: cada repetición por encima del récord anterior vale 10 puntos (el primer
intento cuenta todas). Repetir intentos sin mejorar no suma, así no se pueden "farmear" puntos.
"""

POINTS_PER_REP_ABOVE_RECORD: int = 10


def points_for_attempt(reps: int, previous_best: int | None) -> int:
    baseline = previous_best or 0
    if reps <= baseline:
        return 0
    return POINTS_PER_REP_ABOVE_RECORD * (reps - baseline)
