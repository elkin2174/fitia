"""Pruebas unitarias para la integración y validación del Exercises Dataset (HU 14)."""
import json
from pathlib import Path

import pytest

from app.modules.exercises.catalog import ExerciseCatalog

DATA_PATH = Path(__file__).resolve().parents[2] / "data" / "exercises.json"


def test_dataset_file_exists_and_contains_1324_exercises() -> None:
    assert DATA_PATH.exists(), f"El archivo {DATA_PATH} debe existir."
    data = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    assert len(data) == 1324, "El dataset oficial debe contener exactamente 1.324 ejercicios."


def test_dataset_ids_are_unique_and_formatted() -> None:
    data = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    ids = [e["id"] for e in data]
    assert len(ids) == len(set(ids)), "No deben existir identificadores duplicados en el dataset."
    for ex_id in ids:
        assert len(ex_id) == 4 and ex_id.isdigit(), f"El identificador '{ex_id}' debe ser de 4 dígitos."


def test_dataset_spanish_translations_available_for_all_records() -> None:
    data = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    for item in data:
        ex_id = item["id"]
        instructions = item.get("instructions", {})
        steps = item.get("instruction_steps", {})
        assert "es" in instructions and instructions["es"].strip(), f"Ejercicio {ex_id} sin instrucciones en español."
        assert "es" in steps and len(steps["es"]) >= 1, f"Ejercicio {ex_id} sin pasos en español."


def test_dataset_fields_integrity_and_attribution() -> None:
    data = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    required_keys = {
        "id", "name", "category", "body_part", "equipment", "instructions",
        "instruction_steps", "muscle_group", "secondary_muscles", "target",
        "image", "gif_url", "attribution",
    }
    for item in data:
        missing = required_keys - set(item.keys())
        assert not missing, f"Ejercicio {item.get('id')} carece de campos obligatorios: {missing}"
        assert "Gym visual" in item["attribution"], f"Atribución incorrecta en {item.get('id')}"


def test_exercise_catalog_singleton_loading() -> None:
    cat1 = ExerciseCatalog.get_instance()
    cat2 = ExerciseCatalog.get_instance()
    assert cat1 is cat2
    assert len(cat1.all_exercises()) == 1324


def test_exercise_catalog_lookups_by_id_and_name() -> None:
    cat = ExerciseCatalog.get_instance()
    ex1 = cat.get("0001")
    assert ex1 is not None
    assert ex1.id == "0001"
    assert ex1.name == "3/4 sit-up"
    assert ex1.equipment == "body weight"
    assert ex1.target == "abs"
    assert not ex1.requires_machine

    # Búsqueda por nombre
    ex_name = cat.get_by_name("3/4 sit-up")
    assert ex_name is not None
    assert ex_name.id == "0001"

    # Resolución flexible
    assert cat.resolve("0001") == ex1
    assert cat.resolve("[0001] 3/4 sit-up") == ex1
    assert cat.resolve("3/4 sit-up") == ex1
    assert cat.resolve("sentadillas") is not None
    assert cat.resolve("flexiones") is not None


def test_candidate_selection_no_machines_returns_only_bodyweight() -> None:
    cat = ExerciseCatalog.get_instance()
    candidates = cat.select_candidates(has_machine_access=False, target_count=30)
    assert len(candidates) >= 15
    for c in candidates:
        assert c.equipment == "body weight", f"Candidato {c.name} tiene equipamiento '{c.equipment}' sin máquinas."
        assert not c.requires_machine


def test_candidate_selection_with_machines_includes_varied_equipment() -> None:
    cat = ExerciseCatalog.get_instance()
    candidates = cat.select_candidates(has_machine_access=True, target_count=35)
    assert len(candidates) >= 20
    equipments = {c.equipment for c in candidates}
    assert len(equipments) > 1, "Con máquinas debe incluir variedad de equipamientos."


def test_format_candidates_for_prompt_contains_id_and_spanish_steps() -> None:
    cat = ExerciseCatalog.get_instance()
    prompt_text = cat.format_candidates_for_prompt(has_machine_access=False, target_count=20)
    lines = prompt_text.strip().splitlines()
    assert len(lines) >= 15
    for line in lines:
        assert line.startswith("- [")
        assert "Músculo:" in line
        assert "Equipo: body weight" in line
        assert "Pasos:" in line


def test_catalog_fallback_and_steps_enrichment() -> None:
    cat = ExerciseCatalog.get_instance()
    # Mapeo de ejercicio en español hacia catálogo oficial
    ex = cat.resolve("Flexiones de pecho tradicionales")
    assert ex is not None
    assert ex.id == "0662"
    assert ex.gif_url.endswith(".gif")
    assert len(ex.steps_es) >= 2

    # Fallback inteligente por palabras clave
    best = cat.find_best_match("sentadilla profunda explosiva", has_machine_access=False)
    assert best is not None
    assert best.equipment == "body weight"
    assert best.gif_url != ""
