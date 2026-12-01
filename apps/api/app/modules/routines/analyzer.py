from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from google import genai
from google.genai import errors as genai_errors
from google.genai import types

from app.core.config import Settings
from app.core.errors import AppError
from app.modules.routines.schemas import ExtractedExercise

logger = logging.getLogger("fitia.routines.analyzer")

ROUTINE_EXTRACTION_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "title": {
            "type": "string",
            "description": "Nombre sugerido para la rutina (máximo 60 caracteres, en español).",
        },
        "description": {
            "type": "string",
            "description": "Breve descripción general del enfoque y objetivos de la rutina.",
        },
        "estimated_minutes": {
            "type": "integer",
            "description": "Duración total estimada de la rutina en minutos (entre 10 y 90).",
        },
        "exercises": {
            "type": "array",
            "description": "Lista secuencial y ordenada de los ejercicios mostrados o explicados en el video.",
            "items": {
                "type": "object",
                "properties": {
                    "nombre_detectado": {
                        "type": "string",
                        "description": "Nombre común del ejercicio detectado en español o en inglés (ej. Sentadillas con salto, Flexiones de pecho, Dumbbell Row, Plancha).",
                    },
                    "series": {
                        "type": "integer",
                        "description": "Número de series indicadas o sugeridas (de 1 a 6, default 3 si no se especifica).",
                    },
                    "repeticiones": {
                        "type": "integer",
                        "description": "Número de repeticiones por serie si el ejercicio se realiza por repeticiones (ej. 10, 12, 15). Nulo si es isométrico o por tiempo.",
                        "nullable": True,
                    },
                    "tiempo_trabajo_segundos": {
                        "type": "integer",
                        "description": "Segundos de trabajo activo si el ejercicio es por tiempo (ej. 30 o 45 segundos para plancha, burpees o tabata). Nulo si es por repeticiones.",
                        "nullable": True,
                    },
                    "descanso_segundos": {
                        "type": "integer",
                        "description": "Tiempo de descanso sugerido entre series en segundos (habitualmente entre 30 y 90 segundos, default 60).",
                    },
                    "descripcion_tecnica": {
                        "type": "string",
                        "description": "Breve explicación de la técnica o postura correcta observada o explicada en el video.",
                    },
                },
                "required": [
                    "nombre_detectado",
                    "series",
                    "descanso_segundos",
                    "descripcion_tecnica",
                ],
            },
        },
    },
    "required": ["title", "description", "estimated_minutes", "exercises"],
}

SYSTEM_INSTRUCTION = """Eres un entrenador deportivo y especialista en biomecánica para la app universitaria FITIA.
Tu objetivo es analizar videos de rutinas de entrenamiento (YouTube, Instagram Reels, Facebook Videos) para extraer con total precisión los ejercicios mostrados.

Instrucciones estrictas:
1. CONTENIDO MULTIMODAL:
   - Observa detenidamente los movimientos corporales en el video.
   - Escucha las explicaciones por voz del creador o instructor.
   - Lee los subtítulos y textos sobreimpresos en pantalla que indiquen nombres de ejercicios, series o repeticiones.
2. ESTRUCTURA DE LA RUTINA:
   - Identifica el nombre de cada ejercicio en orden de aparición.
   - Si el video no especifica series o repeticiones, asigna valores seguros y coherentes (ej. 3 series de 10-12 reps, descanso 60s).
   - Para ejercicios de estabilidad o cardio continuo (como plancha o jumping jacks), asigna tiempo_trabajo_segundos (ej. 30 o 45s) y deja repeticiones en null.
3. SEGURIDAD:
   - En 'descripcion_tecnica', resume en 1 o 2 frases los puntos clave de alineación y seguridad anatómica.
4. FORMATO:
   - Debes responder estrictamente en formato JSON válido conforme al esquema especificado."""


class GeminiRoutineAnalyzer:
    def __init__(self, settings: Settings, client: Any = None) -> None:
        self._settings = settings
        self._client = client
        if self._client is None and settings.AI_PROVIDER == "gemini":
            self._client = genai.Client(api_key=settings.GEMINI_API_KEY)

    @property
    def is_live(self) -> bool:
        return self._settings.AI_PROVIDER == "gemini" and bool(self._settings.GEMINI_API_KEY)

    async def analyze_video(self, file_path: str) -> dict[str, Any]:
        """Sube el archivo a Gemini File API, espera que esté ACTIVE, ejecuta el análisis y elimina el archivo remoto."""
        if not self.is_live:
            return self._mock_analysis()

        model_name = self._settings.GEMINI_VIDEO_MODEL or self._settings.GEMINI_MODEL or "gemini-3.8-flash"
        uploaded_file = None
        try:
            logger.info("Subiendo video a Gemini File API: %s", file_path)
            uploaded_file = await self._client.aio.files.upload(file=file_path)
            logger.info("Archivo en Gemini subido con id: %s. Esperando estado ACTIVE...", uploaded_file.name)

            retries = 0
            while uploaded_file.state.name == "PROCESSING" and retries < 40:
                await asyncio.sleep(2)
                uploaded_file = await self._client.aio.files.get(name=uploaded_file.name)
                retries += 1

            if uploaded_file.state.name != "ACTIVE":
                raise AppError(
                    502,
                    "AI_VIDEO_PROCESSING_FAILED",
                    f"Gemini no pudo procesar el video (estado final: {uploaded_file.state.name}).",
                )

            logger.info("Video listo en Gemini. Ejecutando análisis multimodal con %s...", model_name)

            prompt = (
                "Analiza este video y desglosa minuciosamente la rutina de entrenamiento completa, "
                "incluyendo nombre sugerido, descripción y lista detallada de cada ejercicio con series, "
                "repeticiones o duración y descanso."
            )

            config = types.GenerateContentConfig(
                system_instruction=SYSTEM_INSTRUCTION,
                response_mime_type="application/json",
                response_json_schema=ROUTINE_EXTRACTION_SCHEMA,
                temperature=0.2,
                max_output_tokens=3000,
            )

            response = await self._client.aio.models.generate_content(
                model=model_name,
                contents=[uploaded_file, prompt],
                config=config,
            )

            raw_text = getattr(response, "text", None)
            if not raw_text:
                raise AppError(
                    502,
                    "AI_INVALID_OUTPUT",
                    "El modelo de IA devolvió una respuesta vacía al analizar el video.",
                )

            return json.loads(raw_text)

        except genai_errors.APIError as exc:
            logger.exception("Error de API Gemini analizando video")
            raise AppError(
                502,
                "AI_PROVIDER_ERROR",
                f"Error en la API de Google Gemini: {getattr(exc, 'message', str(exc))[:150]}",
            ) from exc
        finally:
            if uploaded_file is not None:
                try:
                    logger.info("Eliminando archivo remoto de Gemini File API: %s", uploaded_file.name)
                    await self._client.aio.files.delete(name=uploaded_file.name)
                except Exception as del_exc:
                    logger.warning("No se pudo eliminar el archivo de Gemini %s: %s", uploaded_file.name, del_exc)

    async def adjust_parameters_by_level(
        self,
        fitness_level: str,
        exercises: list[Any],
    ) -> list[Any]:
        """Ajusta series, repeticiones y descansos según el nivel seleccionado (Principiante, Intermedio, Avanzado)."""
        level_rules = {
            "beginner": {"sets": 3, "reps": 10, "work_sec": 30, "rest_sec": 75},
            "intermediate": {"sets": 4, "reps": 12, "work_sec": 45, "rest_sec": 60},
            "advanced": {"sets": 4, "reps": 15, "work_sec": 60, "rest_sec": 45},
        }
        rules = level_rules.get(fitness_level, level_rules["beginner"])

        adjusted: list[Any] = []
        for ex in exercises:
            is_model = hasattr(ex, "model_dump")
            data = ex.model_dump() if is_model else dict(ex)
            if data.get("work_seconds") or not data.get("reps"):
                data["work_seconds"] = rules["work_sec"]
                data["reps"] = None
            else:
                data["reps"] = rules["reps"]
                data["work_seconds"] = None

            data["sets"] = rules["sets"]
            data["rest_seconds"] = rules["rest_sec"]
            if is_model:
                adjusted.append(ExtractedExercise(**data))
            else:
                adjusted.append(data)

        return adjusted

    adjust_parameters = adjust_parameters_by_level

    def _mock_analysis(self) -> dict[str, Any]:
        """Respuesta simulada realista para tests y desarrollo sin consumo de cuota."""
        return {
            "title": "Rutina Express de Acondicionamiento Físico",
            "description": "Circuito funcional completo enfocado en fortalecimiento de torso y piernas con peso corporal.",
            "estimated_minutes": 25,
            "exercises": [
                {
                    "nombre_detectado": "Sentadillas libres",
                    "series": 3,
                    "repeticiones": 12,
                    "tiempo_trabajo_segundos": None,
                    "descanso_segundos": 60,
                    "descripcion_tecnica": "Mantén la espalda recta y las rodillas alineadas con la punta de los pies al descender.",
                },
                {
                    "nombre_detectado": "Flexiones de pecho",
                    "series": 3,
                    "repeticiones": 10,
                    "tiempo_trabajo_segundos": None,
                    "descanso_segundos": 60,
                    "descripcion_tecnica": "Codos a 45 grados respecto al torso y abdomen activo durante todo el rango.",
                },
                {
                    "nombre_detectado": "Plancha abdominal",
                    "series": 3,
                    "repeticiones": None,
                    "tiempo_trabajo_segundos": 30,
                    "descanso_segundos": 45,
                    "descripcion_tecnica": "Apoya los antebrazos contrayendo glúteos y zona media sin arquear la zona lumbar.",
                },
                {
                    "nombre_detectado": "Zancadas alternas",
                    "series": 3,
                    "repeticiones": 10,
                    "tiempo_trabajo_segundos": None,
                    "descanso_segundos": 60,
                    "descripcion_tecnica": "Paso amplio hacia adelante formando ángulo de 90 grados en ambas rodillas.",
                },
            ],
        }


# Aliases para compatibilidad de nomenclatura
GeminiVideoAnalyzer = GeminiRoutineAnalyzer
