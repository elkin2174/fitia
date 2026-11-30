import difflib
import logging
from typing import Any

from app.ai.use_cases.weekly_plan.rules import normalize
from app.modules.exercises.catalog import CatalogExercise, ExerciseCatalog
from app.modules.routines.schemas import ExtractedExerciseOut

logger = logging.getLogger("fitia.routines.matcher")


class ExerciseMatcher:
    def __init__(self, catalog: ExerciseCatalog | None = None) -> None:
        self._catalog = catalog or ExerciseCatalog.get_instance()

    def _fuzzy_match(self, query: str, threshold: float = 0.75) -> CatalogExercise | None:
        """Busca por similitud de texto normalizado contra todos los ejercicios del catálogo."""
        norm_query = normalize(query)
        best_exercise: CatalogExercise | None = None
        best_score = 0.0

        for ex in self._catalog.all_exercises():
            norm_name = normalize(ex.name)
            score = difflib.SequenceMatcher(None, norm_query, norm_name).ratio()
            if score > best_score:
                best_score = score
                best_exercise = ex

        if best_score >= threshold and best_exercise is not None:
            return best_exercise
        return None

    def match_exercise(self, raw_data: dict[str, Any]) -> ExtractedExerciseOut:
        detected_name = (raw_data.get("nombre_detectado") or "").strip()
        series = int(raw_data.get("series") or 3)
        reps = raw_data.get("repeticiones")
        if reps is not None:
            reps = int(reps)
        work_sec = raw_data.get("tiempo_trabajo_segundos")
        if work_sec is not None:
            work_sec = int(work_sec)
        rest_sec = int(raw_data.get("descanso_segundos") or 60)
        tech_desc = (raw_data.get("descripcion_tecnica") or "").strip()

        # 1. Intentar resolución canónica con catálogo (código, nombre exacto o sinónimos en español)
        catalog_ex = self._catalog.resolve(detected_name)

        # 2. Si no se resuelve de forma directa, intentar fuzzy matching de alta confianza (>= 0.75)
        if catalog_ex is None:
            catalog_ex = self._fuzzy_match(detected_name, threshold=0.75)

        if catalog_ex is not None:
            # Coincidencia de alta confianza con el catálogo oficial
            steps = list(catalog_ex.steps_es)
            if tech_desc and tech_desc not in steps:
                steps.insert(0, f"Nota del video: {tech_desc}")

            return ExtractedExerciseOut(
                name=catalog_ex.name,  # Nombre oficial del dataset
                original_name=detected_name,
                is_custom=False,
                exercise_id=catalog_ex.id,
                sets=series,
                reps=reps,
                work_seconds=work_sec,
                rest_seconds=rest_sec,
                technical_description=tech_desc,
                steps=steps[:4],
                target=catalog_ex.target,
                equipment=catalog_ex.equipment,
                secondary_muscles=list(catalog_ex.secondary_muscles),
                image_url=catalog_ex.image_url,
                gif_url=catalog_ex.gif_url,
                attribution=catalog_ex.attribution,
            )

        # Sin coincidencia clara en el dataset -> Ejercicio personalizado
        steps = [tech_desc] if tech_desc else ["Ejecuta el movimiento de forma controlada y mantén buena postura."]
        steps.append("Mantén el control y la respiración durante todo el recorrido.")

        return ExtractedExerciseOut(
            name=detected_name,
            original_name=detected_name,
            is_custom=True,
            exercise_id=None,
            sets=series,
            reps=reps,
            work_seconds=work_sec,
            rest_seconds=rest_sec,
            technical_description=tech_desc,
            steps=steps,
            target=None,
            equipment=None,
            secondary_muscles=None,
            image_url=None,
            gif_url=None,
            attribution=None,
        )

    def enrich_exercise(
        self,
        detected_name: str,
        sets: int = 3,
        reps: int | None = None,
        work_seconds: int | None = None,
        rest_seconds: int = 60,
        technical_description: str = "",
    ) -> ExtractedExerciseOut:
        return self.match_exercise(
            {
                "nombre_detectado": detected_name,
                "series": sets,
                "repeticiones": reps,
                "tiempo_trabajo_segundos": work_seconds,
                "descanso_segundos": rest_seconds,
                "descripcion_tecnica": technical_description,
            }
        )

    def enrich_exercise(
        self,
        detected_name: str,
        sets: int = 3,
        reps: int | None = None,
        work_seconds: int | None = None,
        rest_seconds: int = 60,
        technical_description: str = "",
    ) -> ExtractedExerciseOut:
        return self.match_exercise(
            {
                "nombre_detectado": detected_name,
                "series": sets,
                "repeticiones": reps,
                "tiempo_trabajo_segundos": work_seconds,
                "descanso_segundos": rest_seconds,
                "descripcion_tecnica": technical_description,
            }
        )

    def match_all(self, raw_exercises: list[dict[str, Any]]) -> list[ExtractedExerciseOut]:
        return [self.match_exercise(raw) for raw in raw_exercises]

    def enrich_exercise(
        self,
        detected_name: str,
        sets: int = 3,
        reps: int | None = 10,
        work_seconds: int | None = None,
        rest_seconds: int = 60,
        technical_description: str = "",
    ) -> ExtractedExerciseOut:
        return self.match_exercise({
            "nombre_detectado": detected_name,
            "series": sets,
            "repeticiones": reps,
            "tiempo_trabajo_segundos": work_seconds,
            "descanso_segundos": rest_seconds,
            "descripcion_tecnica": technical_description,
        })

