"""Pruebas de generación y validación de rutinas para diversos perfiles y restricciones (HU 14)."""
import json

import pytest

from app.ai.adapters.fake_text import build_valid_plan
from app.ai.privacy import WeeklyPlanInput
from app.ai.use_cases.weekly_plan.use_case import WEEKLY_PLAN

PERSONAS = [
    # 1. Principiante en casa sin máquinas
    (
        "Principiante en casa",
        WeeklyPlanInput(
            goal="general_health", term_weeks=8, fitness_level="beginner",
            session_minutes=30, training_days=[1, 3, 5], has_machine_access=False,
        ),
    ),
    # 2. Intermedio con máquinas en campus
    (
        "Intermedio en gimnasio",
        WeeklyPlanInput(
            goal="strength", term_weeks=12, fitness_level="intermediate",
            session_minutes=45, training_days=[1, 2, 4, 5], has_machine_access=True,
        ),
    ),
    # 3. Avanzado orientado a fuerza y rendimiento
    (
        "Avanzado de fuerza",
        WeeklyPlanInput(
            goal="strength", term_weeks=12, fitness_level="advanced",
            session_minutes=60, training_days=[1, 2, 3, 4, 5], has_machine_access=True,
        ),
    ),
    # 4. Usuario con tiempo muy limitado (15 minutos)
    (
        "Sesión corta (15 min)",
        WeeklyPlanInput(
            goal="weight_loss", term_weeks=4, fitness_level="beginner",
            session_minutes=15, training_days=[1, 3, 5], has_machine_access=False,
        ),
    ),
    # 5. Usuario con pocos días (2 días por semana)
    (
        "Pocos días (2 días)",
        WeeklyPlanInput(
            goal="endurance", term_weeks=8, fitness_level="intermediate",
            session_minutes=30, training_days=[2, 4], has_machine_access=False,
        ),
    ),
    # 6. Objetivo pérdida de peso
    (
        "Pérdida de peso",
        WeeklyPlanInput(
            goal="weight_loss", term_weeks=8, fitness_level="intermediate",
            session_minutes=45, training_days=[1, 3, 5], has_machine_access=True,
        ),
    ),
    # 7. Objetivo resistencia
    (
        "Resistencia muscular y cardiovascular",
        WeeklyPlanInput(
            goal="endurance", term_weeks=12, fitness_level="advanced",
            session_minutes=45, training_days=[1, 2, 4], has_machine_access=False,
        ),
    ),
    # 8. Objetivo salud general con 60 minutos
    (
        "Salud general extendida",
        WeeklyPlanInput(
            goal="general_health", term_weeks=8, fitness_level="beginner",
            session_minutes=60, training_days=[1, 3], has_machine_access=True,
        ),
    ),
]


@pytest.mark.parametrize("persona_name,plan_input", PERSONAS)
def test_generacion_y_validacion_por_perfil(persona_name: str, plan_input: WeeklyPlanInput) -> None:
    # Generar plan determinista adaptado
    raw_plan = build_valid_plan(plan_input.model_dump())
    assert "days" in raw_plan

    # Validar rigurosamente con reglas del sistema y catálogo
    validated = WEEKLY_PLAN.parse(json.dumps(raw_plan), plan_input)

    # 1. Días corresponden exactamente a los días solicitados
    assert [d.weekday for d in validated.days] == sorted(plan_input.training_days)

    for day in validated.days:
        # 2. Número de ejercicios dentro de límites permitidos
        assert 3 <= len(day.exercises) <= 8

        # 3. Duración calculada cabe dentro del tiempo disponible
        assert day.estimated_minutes <= plan_input.session_minutes

        # 4. Compatibilidad estricta con equipamiento
        for ex in day.exercises:
            if not plan_input.has_machine_access:
                assert ex.requires_machine is False
                assert ex.equipment == "body weight"

            # 5. Restricciones de volumen para principiantes
            if plan_input.fitness_level == "beginner":
                assert ex.sets <= 4
                if ex.reps is not None:
                    assert ex.reps <= 20

            # 6. Parámetros de descanso e instrucciones
            assert 15 <= ex.rest_seconds <= 180
            assert 2 <= len(ex.steps) <= 4
            for step in ex.steps:
                assert len(step) <= 200

            # 7. Vinculación con identificador de catálogo oficial
            assert ex.exercise_id is not None
            assert len(ex.exercise_id) == 4
