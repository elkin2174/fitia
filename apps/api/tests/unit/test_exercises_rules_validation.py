"""Pruebas de validación estricta de rutinas contra el catálogo oficial (HU 14)."""
import json

import pytest

from app.ai.errors import AIInvalidOutput
from app.ai.privacy import WeeklyPlanInput
from app.ai.use_cases.weekly_plan.use_case import WEEKLY_PLAN

INPUT_HOME = WeeklyPlanInput(
    goal="strength",
    term_weeks=8,
    fitness_level="beginner",
    session_minutes=30,
    training_days=[1, 3],
    has_machine_access=False,
)

INPUT_GYM = WeeklyPlanInput(
    goal="strength",
    term_weeks=12,
    fitness_level="intermediate",
    session_minutes=45,
    training_days=[1, 3, 5],
    has_machine_access=True,
)


def _make_plan(day_exercises: list[list[dict]]) -> dict:
    days = []
    for idx, (weekday, exercises) in enumerate([(1, day_exercises[0]), (3, day_exercises[1])], start=1):
        days.append({
            "weekday": weekday,
            "title": f"Día {weekday} - Rutina",
            "estimated_minutes": 25,
            "exercises": exercises,
        })
    return {"days": days}


def test_rechazo_ejercicio_inexistente_en_catalogo() -> None:
    bad_exercise = {
        "name": "[9999] ejercicio magico inventado",
        "sets": 3,
        "reps": 10,
        "rest_seconds": 60,
        "requires_machine": False,
        "steps": ["Paso uno de tecnica.", "Paso dos de finalizacion."],
    }
    e1 = {
        "name": "[0001] 3/4 sit-up",
        "sets": 3,
        "reps": 12,
        "rest_seconds": 45,
        "requires_machine": False,
        "steps": ["Paso uno de tecnica.", "Paso dos de finalizacion."],
    }
    e2 = {
        "name": "[0259] close-grip push-up",
        "sets": 3,
        "reps": 10,
        "rest_seconds": 60,
        "requires_machine": False,
        "steps": ["Paso uno de tecnica.", "Paso dos de finalizacion."],
    }
    e3 = {
        "name": "[3470] forward lunge (male)",
        "sets": 3,
        "reps": 12,
        "rest_seconds": 45,
        "requires_machine": False,
        "steps": ["Paso uno de tecnica.", "Paso dos de finalizacion."],
    }
    plan = _make_plan([
        [bad_exercise, e1, e2],
        [e1, e2, e3],
    ])

    with pytest.raises(AIInvalidOutput, match="el ejercicio con ID '9999' no existe en el catálogo"):
        WEEKLY_PLAN.parse(json.dumps(plan), INPUT_HOME)


def test_rechazo_ejercicio_con_maquina_sin_acceso_a_maquinas() -> None:
    # 0025 es 'barbell bench press' (requiere barra olímpica)
    bench_press = {
        "name": "[0025] barbell bench press",
        "sets": 3,
        "reps": 10,
        "rest_seconds": 60,
        "requires_machine": True,
        "steps": ["Paso uno de tecnica.", "Paso dos de finalizacion."],
    }
    situp = {
        "name": "[0001] 3/4 sit-up",
        "sets": 3,
        "reps": 12,
        "rest_seconds": 45,
        "requires_machine": False,
        "steps": ["Paso uno de tecnica.", "Paso dos de finalizacion."],
    }
    pushup = {
        "name": "[0259] close-grip push-up",
        "sets": 3,
        "reps": 10,
        "rest_seconds": 45,
        "requires_machine": False,
        "steps": ["Paso uno de tecnica.", "Paso dos de finalizacion."],
    }
    plan = _make_plan([
        [bench_press, situp, pushup],
        [situp, pushup, situp.copy()],
    ])

    with pytest.raises(AIInvalidOutput, match="requiere barbell pero no hay acceso a máquinas"):
        WEEKLY_PLAN.parse(json.dumps(plan), INPUT_HOME)


def test_aceptacion_rutina_valida_con_catalogo_para_usuario_en_casa() -> None:
    e1 = {
        "name": "[0001] 3/4 sit-up",
        "sets": 3,
        "reps": 15,
        "rest_seconds": 45,
        "requires_machine": False,
        "steps": ["Acuéstate sobre tu espalda con las rodillas flexionadas.", "Eleva el torso suavemente."],
    }
    e2 = {
        "name": "[0259] close-grip push-up",
        "sets": 3,
        "reps": 10,
        "rest_seconds": 60,
        "requires_machine": False,
        "steps": ["Coloca las manos en el suelo a la anchura del pecho.", "Baja y sube con control."],
    }
    e3 = {
        "name": "[3470] forward lunge (male)",
        "sets": 3,
        "reps": 12,
        "rest_seconds": 60,
        "requires_machine": False,
        "steps": ["Da un paso hacia adelante con una pierna.", "Baja la cadera y regresa a la posición inicial."],
    }
    e4 = {
        "name": "[0464] front plank with twist",
        "sets": 3,
        "work_seconds": 30,
        "rest_seconds": 45,
        "requires_machine": False,
        "steps": ["Apoya los antebrazos y mantén el cuerpo recto.", "Gira suavemente la cadera a cada lado."],
    }

    plan = _make_plan([[e1, e2, e3], [e2, e3, e4]])
    validated = WEEKLY_PLAN.parse(json.dumps(plan), INPUT_HOME)

    assert len(validated.days) == 2
    for day in validated.days:
        assert 3 <= len(day.exercises) <= 8
        for ex in day.exercises:
            assert ex.exercise_id is not None
            assert ex.equipment == "body weight"
            assert ex.target is not None
            assert ex.image_url is not None


def test_aceptacion_rutina_valida_con_maquinas_para_gimnasio() -> None:
    e1 = {
        "name": "[0025] barbell bench press",
        "sets": 4,
        "reps": 8,
        "rest_seconds": 90,
        "requires_machine": True,
        "steps": ["Acuéstate en el banco plano y sujeta la barra.", "Baja al pecho y empuja hacia arriba."],
    }
    e2 = {
        "name": "[0032] barbell deadlift",
        "sets": 4,
        "reps": 8,
        "rest_seconds": 120,
        "requires_machine": True,
        "steps": ["Párate frente a la barra con los pies a la anchura de hombros.", "Levanta la barra extendiendo cadera y rodillas."],
    }
    e3 = {
        "name": "[0245] cable underhand pulldown",
        "sets": 3,
        "reps": 12,
        "rest_seconds": 60,
        "requires_machine": True,
        "steps": ["Sujeta el agarre de la polea alta con agarre supino.", "Tira hacia la parte superior del pecho."],
    }

    days = [
        {"weekday": 1, "title": "Fuerza Día 1", "estimated_minutes": 35, "exercises": [e1, e2, e3]},
        {"weekday": 3, "title": "Fuerza Día 2", "estimated_minutes": 35, "exercises": [e2, e1, e3]},
        {"weekday": 5, "title": "Fuerza Día 3", "estimated_minutes": 35, "exercises": [e3, e1, e2]},
    ]
    plan = {"days": days}
    validated = WEEKLY_PLAN.parse(json.dumps(plan), INPUT_GYM)

    assert len(validated.days) == 3
    for day in validated.days:
        for ex in day.exercises:
            assert ex.exercise_id in ("0025", "0032", "0245")
            assert ex.target in ("pectorals", "glutes", "lats")


def test_rechazo_ejercicios_duplicados_mismo_dia() -> None:
    e1 = {
        "name": "[0001] 3/4 sit-up",
        "sets": 3,
        "reps": 12,
        "rest_seconds": 45,
        "requires_machine": False,
        "steps": ["Paso uno.", "Paso dos."],
    }
    e2 = {
        "name": "[0259] close-grip push-up",
        "sets": 3,
        "reps": 10,
        "rest_seconds": 45,
        "requires_machine": False,
        "steps": ["Paso uno.", "Paso dos."],
    }
    # Duplicado: e1 aparece dos veces en el mismo día
    plan = _make_plan([
        [e1, e2, e1.copy()],
        [e1, e2, {"name": "[3470] forward lunge (male)", "sets": 3, "reps": 10, "rest_seconds": 45, "requires_machine": False, "steps": ["P1", "P2"]}],
    ])

    with pytest.raises(AIInvalidOutput, match="ejercicios repetidos"):
        WEEKLY_PLAN.parse(json.dumps(plan), INPUT_HOME)


def test_validacion_presupuesto_tiempo_sesion() -> None:
    # 4 ejercicios de 4 series x 15 reps con 120s descanso superan los 30 min (1800 s)
    e1 = {
        "name": "[0001] 3/4 sit-up",
        "sets": 4,
        "reps": 15,
        "rest_seconds": 120,
        "requires_machine": False,
        "steps": ["Paso uno.", "Paso dos."],
    }
    e2 = {
        "name": "[0259] close-grip push-up",
        "sets": 4,
        "reps": 15,
        "rest_seconds": 120,
        "requires_machine": False,
        "steps": ["Paso uno.", "Paso dos."],
    }
    e3 = {
        "name": "[3470] forward lunge (male)",
        "sets": 4,
        "reps": 15,
        "rest_seconds": 120,
        "requires_machine": False,
        "steps": ["Paso uno.", "Paso dos."],
    }
    e4 = {
        "name": "[0472] push-up",
        "sets": 4,
        "reps": 15,
        "rest_seconds": 120,
        "requires_machine": False,
        "steps": ["Paso uno.", "Paso dos."],
    }
    plan = _make_plan([
        [e1, e2, e3, e4],
        [e2, e3, e4, e1],
    ])

    with pytest.raises(AIInvalidOutput, match="la sesión dura .* min y el máximo es 30"):
        WEEKLY_PLAN.parse(json.dumps(plan), INPUT_HOME)
